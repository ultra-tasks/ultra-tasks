use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;

use security_framework::base::Error;
use security_framework::passwords::{
    delete_generic_password, get_generic_password, set_generic_password,
};

use super::vault::{read_bounded, UNAVAILABLE};

const SERVICE: &str = "app.ultratasks.tauri.account-session";
const ITEM_NOT_FOUND: i32 = -25300;
const STORE_ID_FILE: &str = "store-id";
/// Written the first time the profile's web data is opened.
pub(super) const USED_PROFILE_ENTRY: &str = STORE_ID_FILE;

/// A login keychain item. macOS ties it to this app and the person's login.
pub(super) struct SessionStore {
    profile: String,
}

impl SessionStore {
    pub(super) fn new(directory: PathBuf) -> io::Result<Self> {
        // The path keeps the sessions of separate profiles apart.
        let profile = directory
            .into_os_string()
            .into_string()
            .map_err(|_| io::Error::other(UNAVAILABLE))?;
        Ok(Self { profile })
    }

    pub(super) fn load(&self) -> io::Result<Option<Vec<u8>>> {
        found(get_generic_password(SERVICE, &self.profile))
    }

    pub(super) fn save(&self, session: &[u8]) -> io::Result<()> {
        set_generic_password(SERVICE, &self.profile, session)
            .map_err(|_| io::Error::other(UNAVAILABLE))
    }

    pub(super) fn clear(&self) -> io::Result<()> {
        found(delete_generic_password(SERVICE, &self.profile)).map(|_| ())
    }
}

fn found<T>(result: Result<T, Error>) -> io::Result<Option<T>> {
    match result {
        Ok(value) => Ok(Some(value)),
        Err(error) if error.code() == ITEM_NOT_FOUND => Ok(None),
        Err(_) => Err(io::Error::other(UNAVAILABLE)),
    }
}

/// WKWebView keeps site data by identifier instead of by directory, so the profile
/// directory remembers a random one. Older systems would silently share the default
/// profile's data instead, see `check_support`.
pub(super) fn data_store_id(webview_dir: &Path) -> io::Result<[u8; 16]> {
    let file = webview_dir.join(STORE_ID_FILE);
    if let Some(id) = read_bounded(&file, 16)? {
        return id
            .try_into()
            .map_err(|_| io::Error::other("Unrecognized account profile data"));
    }
    let mut id = [0u8; 16];
    getrandom::fill(&mut id).map_err(|_| io::Error::other(UNAVAILABLE))?;
    let mut temporary = tempfile::NamedTempFile::new_in(webview_dir)?;
    io::Write::write_all(&mut temporary, &id)?;
    temporary.as_file().sync_all()?;
    temporary.persist_noclobber(file)?;
    Ok(id)
}

pub(super) fn check_support() -> io::Result<()> {
    let is_supported = Command::new("/usr/bin/sw_vers")
        .arg("-productVersion")
        .output()
        .ok()
        .and_then(|output| String::from_utf8(output.stdout).ok())
        .and_then(|version| version.split('.').next()?.trim().parse::<u32>().ok())
        .is_some_and(|major| major >= 14);
    if is_supported {
        Ok(())
    } else {
        Err(io::Error::other("Account sync requires macOS 14 or later"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_profile_keeps_its_own_web_data() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        let id = data_store_id(a.path()).unwrap();
        assert_eq!(data_store_id(a.path()).unwrap(), id);
        assert_ne!(data_store_id(b.path()).unwrap(), id);
    }
}
