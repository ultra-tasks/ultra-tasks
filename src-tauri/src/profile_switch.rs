//! Moving between the local and the account profile from inside the app. They use separate web
//! data, which a running window cannot change, so the app restarts into the other one.

use std::ffi::OsString;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Manager, State, WebviewWindow};

const UNAVAILABLE: &str = "The other profile is unavailable";
const PREFERS_LOCAL_FILE: &str = "prefer-local-profile";
const HANDOVER_FILE: &str = "account-handover.json";

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Profile {
    Local,
    Account,
}

/// The arguments to start again with once this process has let go of the instance lock.
#[derive(Default)]
pub(crate) struct Relaunch(Mutex<Option<&'static str>>);

impl Relaunch {
    /// Call while the app exits. Does not return if a switch is pending.
    pub(crate) fn run(app: &AppHandle) {
        let pending = app
            .state::<Self>()
            .0
            .lock()
            .ok()
            .and_then(|mut it| it.take());
        if let Some(argument) = pending {
            app.cleanup_before_exit();
            let mut env = app.env();
            env.args_os.truncate(1);
            env.args_os.push(OsString::from(argument));
            tauri::process::restart(&env);
        }
    }
}

/// Tasks the person chose to take from the local to the account profile. Only the default
/// account profile receives them, and the local profile keeps its own.
pub(crate) struct Handover(PathBuf);

impl Handover {
    pub(crate) fn new(root: &Path) -> Self {
        Self(root.join(HANDOVER_FILE))
    }

    fn save(&self, data: &str) -> io::Result<()> {
        let directory = self.0.parent().ok_or(io::ErrorKind::NotFound)?;
        // Only the current user can read a temporary file, and a rename keeps that.
        let mut file = tempfile::NamedTempFile::new_in(directory)?;
        file.write_all(data.as_bytes())?;
        file.as_file().sync_all()?;
        file.persist(&self.0)?;
        Ok(())
    }

    fn load(&self) -> io::Result<Option<String>> {
        match fs::read_to_string(&self.0) {
            Ok(data) => Ok(Some(data)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
        }
    }

    fn clear(&self) -> io::Result<()> {
        remove_if_present(&self.0)
    }
}

/// Whether a launch without arguments opens the local profile although an account one exists.
pub(crate) fn prefers_local(root: &Path) -> bool {
    root.join(PREFERS_LOCAL_FILE).exists()
}

pub(crate) fn prefer_local(root: &Path, local: bool) -> io::Result<()> {
    let marker = root.join(PREFERS_LOCAL_FILE);
    if local {
        fs::write(marker, [])
    } else {
        remove_if_present(&marker)
    }
}

fn remove_if_present(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// Restarts into the other profile. The renderer has saved its own changes first.
#[tauri::command]
pub(crate) async fn switch_profile(
    app: AppHandle,
    relaunch: State<'_, Relaunch>,
    profile: Profile,
    handover: Option<String>,
) -> Result<(), &'static str> {
    let root = app.path().app_local_data_dir().map_err(|_| UNAVAILABLE)?;
    let prepared = match profile {
        Profile::Account => prepare_account(&root, handover.as_deref()),
        Profile::Local => prefer_local(&root, true),
    };
    prepared.map_err(|_| UNAVAILABLE)?;
    *relaunch.0.lock().map_err(|_| UNAVAILABLE)? = Some(match profile {
        Profile::Account => "--account-sync",
        Profile::Local => "--local-profile",
    });
    app.exit(0);
    Ok(())
}

fn prepare_account(root: &Path, handover: Option<&str>) -> io::Result<()> {
    crate::account_store::check_account_profile(root)?;
    let file = Handover::new(root);
    match handover {
        Some(data) => file.save(data),
        // Not one left behind by an earlier attempt.
        None => file.clear(),
    }
}

/// What the local profile handed over, until `clear_account_handover`. An interrupted import
/// therefore starts again with the next launch.
#[tauri::command]
pub(crate) async fn load_account_handover(
    window: WebviewWindow,
) -> Result<Option<String>, &'static str> {
    match window.try_state::<Handover>() {
        Some(handover) => handover.load().map_err(|_| UNAVAILABLE),
        None => Ok(None),
    }
}

#[tauri::command]
pub(crate) async fn clear_account_handover(window: WebviewWindow) -> Result<(), &'static str> {
    match window.try_state::<Handover>() {
        Some(handover) => handover.clear().map_err(|_| UNAVAILABLE),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_handover_stays_until_it_is_cleared() {
        let root = tempfile::tempdir().unwrap();
        let handover = Handover::new(root.path());
        assert_eq!(handover.load().unwrap(), None);
        handover.save("first").unwrap();
        handover.save("second").unwrap();
        assert_eq!(handover.load().unwrap().as_deref(), Some("second"));
        assert_eq!(handover.load().unwrap().as_deref(), Some("second"));
        handover.clear().unwrap();
        handover.clear().unwrap();
        assert_eq!(handover.load().unwrap(), None);
    }

    #[test]
    fn a_plain_launch_remembers_the_way_back_to_the_local_profile() {
        let root = tempfile::tempdir().unwrap();
        assert!(!prefers_local(root.path()));
        prefer_local(root.path(), true).unwrap();
        prefer_local(root.path(), true).unwrap();
        assert!(prefers_local(root.path()));
        prefer_local(root.path(), false).unwrap();
        prefer_local(root.path(), false).unwrap();
        assert!(!prefers_local(root.path()));
    }
}
