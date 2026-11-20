use std::ffi::OsString;
use std::path::PathBuf;

#[cfg(windows)]
#[path = "account_store_windows.rs"]
mod windows;

#[cfg(windows)]
use tauri::Manager;

const DENIED: &str = "Protected account storage access denied";

pub(crate) struct AccountLaunch {
    profile_dir: Option<PathBuf>,
}

pub(crate) struct AccountWindow {
    pub(crate) data_dir: PathBuf,
    pub(crate) script: String,
}

impl AccountLaunch {
    pub(crate) fn parse(
        mut args: impl Iterator<Item = OsString>,
    ) -> Result<Option<Self>, &'static str> {
        let mut enabled = false;
        let mut profile_dir = None;
        while let Some(arg) = args.next() {
            if arg == "--account-sync" {
                enabled = true;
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
        Ok(enabled.then_some(Self { profile_dir }))
    }

    pub(crate) fn configure(
        &self,
        app: &tauri::App,
    ) -> Result<AccountWindow, Box<dyn std::error::Error>> {
        if cfg!(dev) || !cfg!(windows) {
            return Err("Account sync requires the packaged Windows app".into());
        }

        #[cfg(windows)]
        {
            // WebView2 would otherwise let this override the isolated account profile.
            if std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_some_and(|path| !path.is_empty()) {
                return Err(
                    "Use --account-profile-dir instead of WEBVIEW2_USER_DATA_FOLDER".into(),
                );
            }
            let root = match &self.profile_dir {
                Some(root) => root.clone(),
                None => app.path().app_local_data_dir()?,
            };
            let (data_dir, vault_dir) =
                windows::account_directories(&root, self.profile_dir.is_some())?;
            let vault = windows::AccountVault::new(vault_dir)?;
            let script = vault.initialization_script();
            app.manage(vault);
            Ok(AccountWindow { data_dir, script })
        }

        #[cfg(not(windows))]
        {
            let _ = (&self.profile_dir, app);
            Err("Account sync requires the packaged Windows app".into())
        }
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
    #[cfg(windows)]
    {
        if webview.label() != crate::desktop::MAIN_WINDOW
            || !webview
                .url()
                .is_ok_and(|url| crate::native_services::is_renderer_url(&url, None))
        {
            return Err(DENIED);
        }
        let vault = app.try_state::<windows::AccountVault>().ok_or(DENIED)?;
        if !capability.is_some_and(|given| vault.accepts(&given)) {
            return Err(DENIED);
        }
        tauri::async_runtime::spawn_blocking(move || {
            app.state::<windows::AccountVault>()
                .perform(&method, value.as_deref())
        })
        .await
        .map_err(|_| windows::UNAVAILABLE)?
    }
    #[cfg(not(windows))]
    {
        let _ = (app, webview, capability, method, value);
        Err(DENIED)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn account_mode_requires_explicit_opt_in() {
        assert!(AccountLaunch::parse(std::iter::empty()).unwrap().is_none());
        assert!(
            AccountLaunch::parse(["--account-sync"].into_iter().map(OsString::from))
                .unwrap()
                .is_some()
        );
        assert!(AccountLaunch::parse(
            ["--account-sync", "--account-profile-dir", "relative"]
                .into_iter()
                .map(OsString::from)
        )
        .is_err());
        assert!(
            AccountLaunch::parse(["--account-profile-dir"].into_iter().map(OsString::from))
                .is_err()
        );
    }
}
