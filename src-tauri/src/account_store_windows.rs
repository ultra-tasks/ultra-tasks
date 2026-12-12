use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::ptr::{null, null_mut};
use std::sync::Mutex;

use serde::Deserialize;
use tauri::Url;
use windows_sys::Win32::Foundation::LocalFree;
use windows_sys::Win32::Security::Cryptography::{
    CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
};

const SESSION_FILE: &str = "account-session.v1.dpapi";
const PROFILE_MARKER: &str = ".ultra-tasks-tauri-account-profile";
const PROFILE_VERSION: &[u8] = b"ultra-tasks-tauri-account-profile-v1\n";
const MAX_SESSION_BYTES: usize = 4096;
const MAX_SEALED_BYTES: usize = 64 * 1024;
pub(super) const UNAVAILABLE: &str = "Protected account storage is unavailable";
const INVALID: &str = "Invalid protected account storage request";

pub(super) struct AccountVault {
    directory: PathBuf,
    entropy: Vec<u8>,
    capability: String,
    io: Mutex<()>,
}

impl AccountVault {
    pub(super) fn new(directory: PathBuf) -> io::Result<Self> {
        let mut challenge = [0u8; 32];
        getrandom::fill(&mut challenge).map_err(|_| io::Error::other(UNAVAILABLE))?;
        let capability = challenge.iter().map(|byte| format!("{byte:02x}")).collect();
        let mut entropy = b"Ultra Tasks Tauri account vault v1\0".to_vec();
        // The Windows user is the security boundary. Binding the blob to its path
        // additionally stops an accidental copy from restoring it into a second profile.
        entropy.extend(
            directory
                .as_os_str()
                .encode_wide()
                .flat_map(u16::to_le_bytes),
        );
        let sealed = dpapi(&challenge, &entropy, true)?;
        let recovered = dpapi(&sealed, &entropy, false)?;
        if challenge != recovered.as_slice() {
            return Err(io::Error::other(UNAVAILABLE));
        }
        Ok(Self {
            directory,
            entropy,
            capability,
            io: Mutex::new(()),
        })
    }

    pub(super) fn initialization_script(&self) -> String {
        include_str!("account_store_bridge.js").replace("__VAULT_CAPABILITY__", &self.capability)
    }

    pub(super) fn accepts(&self, given: &str) -> bool {
        let expected = self.capability.as_bytes();
        given.len() == expected.len()
            && expected
                .iter()
                .zip(given.as_bytes())
                .fold(0, |difference, (expected, given)| {
                    difference | (expected ^ given)
                })
                == 0
    }

    pub(super) fn perform(
        &self,
        method: &str,
        value: Option<&str>,
    ) -> Result<Option<String>, &'static str> {
        let _guard = self.io.lock().map_err(|_| UNAVAILABLE)?;
        let file = self.directory.join(SESSION_FILE);
        match (method, value) {
            ("load", None) => {
                let Some(sealed) =
                    read_bounded(&file, MAX_SEALED_BYTES).map_err(|_| UNAVAILABLE)?
                else {
                    return Ok(None);
                };
                let raw = dpapi(&sealed, &self.entropy, false).map_err(|_| UNAVAILABLE)?;
                let session = String::from_utf8(raw).map_err(|_| UNAVAILABLE)?;
                if !valid_session(&session) {
                    return Err(UNAVAILABLE);
                }
                Ok(Some(session))
            }
            ("save", Some(session)) if valid_session(session) => {
                let sealed =
                    dpapi(session.as_bytes(), &self.entropy, true).map_err(|_| UNAVAILABLE)?;
                let mut temporary =
                    tempfile::NamedTempFile::new_in(&self.directory).map_err(|_| UNAVAILABLE)?;
                temporary.write_all(&sealed).map_err(|_| UNAVAILABLE)?;
                temporary.as_file().sync_all().map_err(|_| UNAVAILABLE)?;
                temporary.persist(&file).map_err(|_| UNAVAILABLE)?;
                Ok(None)
            }
            ("clear", None) => match fs::remove_file(file) {
                Ok(()) => Ok(None),
                Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
                Err(_) => Err(UNAVAILABLE),
            },
            _ => Err(INVALID),
        }
    }
}

pub(super) fn account_directories(root: &Path, custom: bool) -> io::Result<(PathBuf, PathBuf)> {
    fs::create_dir_all(root)?;
    let canonical_root = fs::canonicalize(root)?;
    if custom {
        initialize_custom_profile(&canonical_root)?;
    }
    let (webview_name, vault_name) = if custom {
        ("webview", "vault")
    } else {
        ("account-webview", "account-vault")
    };
    let webview = root.join(webview_name);
    let vault = canonical_root.join(vault_name);
    for (path, name) in [(&webview, webview_name), (&vault, vault_name)] {
        fs::create_dir_all(path)?;
        if fs::canonicalize(path)? != canonical_root.join(name) {
            return Err(io::Error::other(
                "Account profile directories must not redirect elsewhere",
            ));
        }
    }
    Ok((webview, vault))
}

fn initialize_custom_profile(root: &Path) -> io::Result<()> {
    let marker = root.join(PROFILE_MARKER);
    if let Some(version) = read_bounded(&marker, PROFILE_VERSION.len())? {
        if version == PROFILE_VERSION && fs::canonicalize(&marker)? == marker {
            return Ok(());
        }
        return Err(io::Error::other("Unrecognized account profile marker"));
    }
    if fs::read_dir(root)?.next().is_some() {
        return Err(io::Error::other(
            "Choose an empty account profile directory",
        ));
    }
    let mut temporary = tempfile::NamedTempFile::new_in(root)?;
    temporary.write_all(PROFILE_VERSION)?;
    temporary.as_file().sync_all()?;
    temporary.persist_noclobber(marker)?;
    Ok(())
}

fn read_bounded(path: &Path, limit: usize) -> io::Result<Option<Vec<u8>>> {
    let file = match File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    let mut contents = Vec::new();
    file.take((limit + 1) as u64).read_to_end(&mut contents)?;
    if contents.len() > limit {
        return Err(io::Error::other(UNAVAILABLE));
    }
    Ok(Some(contents))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Session<'a> {
    v: u8,
    server_url: &'a str,
    account_id: &'a str,
    server_id: &'a str,
    master_key: &'a str,
    refresh_token: &'a str,
}

fn valid_session(value: &str) -> bool {
    if value.len() > MAX_SESSION_BYTES {
        return false;
    }
    let Ok(session) = serde_json::from_str::<Session<'_>>(value) else {
        return false;
    };
    session.v == 1
        && valid_server_url(session.server_url)
        && uuid(session.account_id)
        && uuid(session.server_id)
        && session.master_key.len() == 43
        && base64url(session.master_key)
        && (32..=128).contains(&session.refresh_token.len())
        && base64url(session.refresh_token)
}

fn valid_server_url(value: &str) -> bool {
    if value.len() > 256 {
        return false;
    }
    Url::parse(value).is_ok_and(|url| {
        let approved_scheme = url.scheme() == "https"
            || (url.scheme() == "http"
                && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")));
        approved_scheme
            && url.host_str().is_some()
            && url.username().is_empty()
            && url.password().is_none()
            && url.query().is_none()
            && url.fragment().is_none()
    })
}

fn base64url(value: &str) -> bool {
    value
        .bytes()
        .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
}

fn uuid(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(i, byte)| match i {
            8 | 13 | 18 | 23 => byte == b'-',
            _ => byte.is_ascii_hexdigit(),
        })
}

fn dpapi(value: &[u8], entropy: &[u8], protect: bool) -> io::Result<Vec<u8>> {
    let blob = |bytes: &[u8]| CRYPT_INTEGER_BLOB {
        cbData: bytes.len().try_into().expect("DPAPI uses bounded inputs"),
        pbData: bytes.as_ptr().cast_mut(),
    };
    let input = blob(value);
    let entropy = blob(entropy);
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: null_mut(),
    };
    // The input buffers live for the call. DPAPI owns its returned allocation until LocalFree.
    let success = unsafe {
        if protect {
            CryptProtectData(
                &input,
                null(),
                &entropy,
                null_mut(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                null_mut(),
                &entropy,
                null_mut(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        }
    };
    if success == 0 || output.pbData.is_null() {
        return Err(io::Error::other(UNAVAILABLE));
    }
    // DPAPI reports the length of its allocation. Clear the API-owned plaintext before release.
    let bytes = unsafe {
        let returned = std::slice::from_raw_parts_mut(output.pbData, output.cbData as usize);
        let bytes = returned.to_vec();
        if !protect {
            for byte in returned {
                std::ptr::write_volatile(byte, 0);
            }
        }
        LocalFree(output.pbData.cast());
        bytes
    };
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session(token: char) -> String {
        serde_json::json!({
            "v": 1,
            "accountId": "584ca47a-5e1c-4e30-bdb6-aba8051ecba1",
            "serverId": "e55df681-b6d9-4a89-97c4-68761bcfa93e",
            "serverUrl": "http://127.0.0.1:3030",
            "masterKey": "M".repeat(43),
            "refreshToken": token.to_string().repeat(48),
        })
        .to_string()
    }

    #[test]
    fn refuses_to_take_over_a_non_account_profile() {
        let root = tempfile::tempdir().unwrap();
        fs::write(root.path().join("existing-data"), b"do not replace").unwrap();
        assert!(account_directories(root.path(), true).is_err());
        assert_eq!(
            fs::read(root.path().join("existing-data")).unwrap(),
            b"do not replace"
        );
    }

    #[test]
    fn encrypts_rotates_and_clears_the_current_windows_users_session() {
        let root = tempfile::tempdir().unwrap();
        let (_webview, directory) = account_directories(root.path(), true).unwrap();
        let vault = AccountVault::new(directory.clone()).unwrap();
        assert!(vault.accepts(&vault.capability));
        assert!(!vault.accepts(&"0".repeat(64)));
        assert_eq!(vault.perform("load", None).unwrap(), None);
        let original = session('R');
        vault.perform("save", Some(&original)).unwrap();
        let sealed = fs::read(directory.join(SESSION_FILE)).unwrap();
        assert!(!sealed
            .windows(original.len())
            .any(|part| part == original.as_bytes()));
        assert!(vault.perform("save", Some("invalid")).is_err());
        assert_eq!(vault.perform("load", None).unwrap(), Some(original));
        let rotated = session('T');
        vault.perform("save", Some(&rotated)).unwrap();
        let reopened = account_directories(root.path(), true).unwrap().1;
        let reopened = AccountVault::new(reopened).unwrap();
        assert!(!reopened.accepts(&vault.capability));
        assert_eq!(reopened.perform("load", None).unwrap(), Some(rotated));
        reopened.perform("clear", None).unwrap();
        assert_eq!(reopened.perform("load", None).unwrap(), None);
    }

    #[test]
    fn refuses_an_unreadable_or_copied_vault_without_overwriting_it() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        let a = AccountVault::new(account_directories(a.path(), true).unwrap().1).unwrap();
        let b = AccountVault::new(account_directories(b.path(), true).unwrap().1).unwrap();
        a.perform("save", Some(&session('S'))).unwrap();
        let encrypted = fs::read(a.directory.join(SESSION_FILE)).unwrap();
        fs::write(b.directory.join(SESSION_FILE), &encrypted).unwrap();
        assert_eq!(b.perform("load", None), Err(UNAVAILABLE));
        assert_eq!(fs::read(b.directory.join(SESSION_FILE)).unwrap(), encrypted);
    }
}
