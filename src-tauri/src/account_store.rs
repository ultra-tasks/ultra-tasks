use std::ffi::OsString;
use std::path::{Path, PathBuf};

#[cfg(target_os = "linux")]
#[path = "account_store_linux.rs"]
mod platform;
#[cfg(target_os = "macos")]
#[path = "account_store_macos.rs"]
mod platform;
#[cfg(windows)]
#[path = "account_store_windows.rs"]
mod platform;
#[path = "account_vault.rs"]
mod vault;

use tauri::Manager;

use crate::profile_switch;

const DENIED: &str = "Protected account storage access denied";

/// Which profile this launch was asked for. Without a request, the app reopens the account
/// profile once there is one, unless the person last switched back to the local one: a click in
/// the Dock or Start menu carries no arguments.
#[derive(Debug)]
pub(crate) enum AccountLaunch {
    Unspecified,
    Local,
    Account { profile_dir: Option<PathBuf> },
}

pub(crate) struct AccountWindow {
    pub(crate) assistant_settings: PathBuf,
    pub(crate) backups: PathBuf,
    #[cfg(not(target_os = "macos"))]
    pub(crate) data_dir: PathBuf,
    #[cfg(target_os = "macos")]
    pub(crate) data_store_id: [u8; 16],
    pub(crate) script: String,
}

impl AccountLaunch {
    pub(crate) fn parse(mut args: impl Iterator<Item = OsString>) -> Result<Self, &'static str> {
        let mut enabled = false;
        let mut local = false;
        let mut profile_dir = None;
        while let Some(arg) = args.next() {
            if arg == "--account-sync" {
                enabled = true;
            } else if arg == "--local-profile" {
                local = true;
            } else if arg == "--account-profile-dir" {
                let path = args
                    .next()
                    .map(PathBuf::from)
                    .filter(|path| path.is_absolute())
                    .ok_or("--account-profile-dir requires an absolute directory")?;
                if profile_dir.replace(path).is_some() {
                    return Err("--account-profile-dir may only be supplied once");
                }
            }
        }
        if !enabled && profile_dir.is_some() {
            return Err("--account-profile-dir requires --account-sync");
        }
        match (enabled, local) {
            (true, true) => Err("--local-profile and --account-sync exclude each other"),
            (true, false) => Ok(Self::Account { profile_dir }),
            (false, true) => Ok(Self::Local),
            (false, false) => Ok(Self::Unspecified),
        }
    }

    /// The account profile to open, or `None` for the local one.
    pub(crate) fn configure(
        &self,
        app: &tauri::App,
    ) -> Result<Option<AccountWindow>, Box<dyn std::error::Error>> {
        match self {
            Self::Local => Ok(None),
            Self::Account { profile_dir } => {
                if profile_dir.is_none() {
                    profile_switch::prefer_local(&app.path().app_local_data_dir()?, false)?;
                }
                Self::open_account(profile_dir.as_deref(), app).map(Some)
            }
            Self::Unspecified if opens_account_profile(app)? => {
                Self::open_account(None, app).map(Some)
            }
            Self::Unspecified => Ok(None),
        }
    }

    fn open_account(
        profile_dir: Option<&Path>,
        app: &tauri::App,
    ) -> Result<AccountWindow, Box<dyn std::error::Error>> {
        if cfg!(dev) {
            return Err("Account sync requires the packaged app".into());
        }

        // WebView2 would otherwise let this override the isolated account profile.
        if has_webview2_override() {
            return Err("Use --account-profile-dir instead of WEBVIEW2_USER_DATA_FOLDER".into());
        }
        let root = match profile_dir {
            Some(root) => root.to_path_buf(),
            None => app.path().app_local_data_dir()?,
        };
        platform::check_support()?;
        let (data_dir, vault_dir) = vault::account_directories(&root, profile_dir.is_some())?;
        #[cfg(target_os = "macos")]
        let data_store_id = platform::data_store_id(&data_dir)?;
        let vault = vault::AccountVault::new(vault_dir)?;
        let script = vault.initialization_script();
        app.manage(vault);
        if profile_dir.is_none() {
            app.manage(profile_switch::Handover::new(&root));
        }
        Ok(AccountWindow {
            // The default root also holds the offline profile's settings.
            assistant_settings: root.join("account-assistant-access.json"),
            backups: root.join("account-backups"),
            #[cfg(not(target_os = "macos"))]
            data_dir,
            #[cfg(target_os = "macos")]
            data_store_id,
            script,
        })
    }
}

/// Fails where the account profile cannot be opened, before the app closes to open it.
pub(crate) fn check_account_profile(root: &Path) -> std::io::Result<()> {
    if cfg!(dev) || has_webview2_override() {
        return Err(std::io::Error::other(vault::UNAVAILABLE));
    }
    platform::check_support()?;
    let (_, vault_dir) = vault::account_directories(root, false)?;
    vault::AccountVault::new(vault_dir).map(|_| ())
}

fn has_webview2_override() -> bool {
    webview2_override().is_some()
}

/// Where WebView2 keeps the local profile's web data instead of the default folder.
pub(crate) fn webview2_override() -> Option<PathBuf> {
    std::env::var_os("WEBVIEW2_USER_DATA_FOLDER")
        .filter(|path| cfg!(windows) && !path.is_empty())
        .map(PathBuf::from)
}

fn opens_account_profile(app: &tauri::App) -> tauri::Result<bool> {
    // A development build cannot open it, and WebView2 refuses it under this override.
    if cfg!(dev) || has_webview2_override() {
        return Ok(false);
    }
    let root = app.path().app_local_data_dir()?;
    Ok(vault::has_account_profile(&root) && !profile_switch::prefers_local(&root))
}

#[tauri::command]
pub(crate) async fn protected_account_session(
    app: tauri::AppHandle,
    webview: tauri::WebviewWindow,
    capability: Option<String>,
    method: String,
    value: Option<String>,
) -> Result<Option<String>, &'static str> {
    if webview.label() != crate::desktop::MAIN_WINDOW
        || !webview
            .url()
            .is_ok_and(|url| crate::native_services::is_renderer_url(&url, None))
    {
        return Err(DENIED);
    }
    let vault = app.try_state::<vault::AccountVault>().ok_or(DENIED)?;
    if !capability.is_some_and(|given| vault.accepts(&given)) {
        return Err(DENIED);
    }
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<vault::AccountVault>()
            .perform(&method, value.as_deref())
    })
    .await
    .map_err(|_| vault::UNAVAILABLE)?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(args: &[&str]) -> Result<AccountLaunch, &'static str> {
        AccountLaunch::parse(args.iter().map(OsString::from))
    }

    #[test]
    fn a_launch_opens_the_profile_it_names() {
        assert!(matches!(parse(&[]), Ok(AccountLaunch::Unspecified)));
        assert!(matches!(
            parse(&["--local-profile"]),
            Ok(AccountLaunch::Local)
        ));
        assert!(matches!(
            parse(&["--account-sync"]),
            Ok(AccountLaunch::Account { profile_dir: None })
        ));
        assert!(parse(&["--account-sync", "--local-profile"]).is_err());
        assert!(parse(&["--account-sync", "--account-profile-dir", "relative"]).is_err());
        assert!(parse(&["--account-profile-dir"]).is_err());
    }
}
