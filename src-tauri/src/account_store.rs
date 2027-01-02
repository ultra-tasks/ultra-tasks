use std::ffi::OsString;
use std::path::{Path, PathBuf};

#[cfg(target_os = "macos")]
#[path = "account_store_macos.rs"]
mod platform;
#[cfg(windows)]
#[path = "account_store_windows.rs"]
mod platform;
#[cfg(any(windows, target_os = "macos"))]
#[path = "account_vault.rs"]
mod vault;

#[cfg(any(windows, target_os = "macos"))]
use tauri::Manager;

const DENIED: &str = "Protected account storage access denied";

/// Which profile this launch was asked for. Without a request, the app reopens the account
/// profile once there is one: a click in the Dock or Start menu carries no arguments, and the
/// local profile has no way to sign in.
#[derive(Debug)]
pub(crate) enum AccountLaunch {
    Unspecified,
    Local,
    Account { profile_dir: Option<PathBuf> },
}

pub(crate) struct AccountWindow {
    pub(crate) assistant_settings: PathBuf,
    #[cfg(windows)]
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
                Self::open_account(profile_dir.as_deref(), app).map(Some)
            }
            Self::Unspecified if has_account_profile(app)? => {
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

        #[cfg(any(windows, target_os = "macos"))]
        {
            // WebView2 would otherwise let this override the isolated account profile.
            #[cfg(windows)]
            if std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_some_and(|path| !path.is_empty()) {
                return Err(
                    "Use --account-profile-dir instead of WEBVIEW2_USER_DATA_FOLDER".into(),
                );
            }
            let root = match profile_dir {
                Some(root) => root.to_path_buf(),
                None => app.path().app_local_data_dir()?,
            };
            let (data_dir, vault_dir) = vault::account_directories(&root, profile_dir.is_some())?;
            #[cfg(target_os = "macos")]
            let data_store_id = platform::data_store_id(&data_dir)?;
            let vault = vault::AccountVault::new(vault_dir)?;
            let script = vault.initialization_script();
            app.manage(vault);
            Ok(AccountWindow {
                // The default root also holds the offline profile's settings.
                assistant_settings: root.join("account-assistant-access.json"),
                #[cfg(windows)]
                data_dir,
                #[cfg(target_os = "macos")]
                data_store_id,
                script,
            })
        }

        #[cfg(not(any(windows, target_os = "macos")))]
        {
            let _ = (profile_dir, app);
            Err("Account sync requires the packaged Windows or macOS app".into())
        }
    }
}

fn has_account_profile(app: &tauri::App) -> tauri::Result<bool> {
    #[cfg(any(windows, target_os = "macos"))]
    {
        // A development build cannot open it, and WebView2 refuses it under this override.
        if cfg!(dev)
            || (cfg!(windows)
                && std::env::var_os("WEBVIEW2_USER_DATA_FOLDER")
                    .is_some_and(|path| !path.is_empty()))
        {
            return Ok(false);
        }
        Ok(vault::has_account_profile(
            &app.path().app_local_data_dir()?,
        ))
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = app;
        Ok(false)
    }
}

#[tauri::command]
pub(crate) async fn protected_account_session(
    app: tauri::AppHandle,
    webview: tauri::WebviewWindow,
    capability: Option<String>,
    method: String,
    value: Option<String>,
) -> Result<Option<String>, &'static str> {
    #[cfg(any(windows, target_os = "macos"))]
    {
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
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = (app, webview, capability, method, value);
        Err(DENIED)
    }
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
