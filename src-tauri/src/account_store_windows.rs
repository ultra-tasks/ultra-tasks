use std::fs;
use std::io::{self, Write};
use std::os::windows::ffi::OsStrExt;
use std::path::PathBuf;
use std::ptr::{null, null_mut};

use windows_sys::Win32::Foundation::LocalFree;
use windows_sys::Win32::Security::Cryptography::{
    CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
};

use super::vault::{read_bounded, UNAVAILABLE};

const SESSION_FILE: &str = "account-session.v1.dpapi";
/// WebView2 creates it in the data directory when the profile's window first opens.
pub(super) const USED_PROFILE_ENTRY: &str = "EBWebView";
const MAX_SEALED_BYTES: usize = 64 * 1024;

/// Every supported version can keep the profiles apart.
pub(super) fn check_support() -> io::Result<()> {
    Ok(())
}

/// A DPAPI-sealed file that only the current Windows user can open.
pub(super) struct SessionStore {
    directory: PathBuf,
    entropy: Vec<u8>,
}

impl SessionStore {
    pub(super) fn new(directory: PathBuf) -> io::Result<Self> {
        let mut entropy = b"Ultra Tasks Tauri account vault v1\0".to_vec();
        // The Windows user is the security boundary. Binding the blob to its path
        // additionally stops an accidental copy from restoring it into a second profile.
        entropy.extend(
            directory
                .as_os_str()
                .encode_wide()
                .flat_map(u16::to_le_bytes),
        );
        let challenge = b"Ultra Tasks Tauri account vault check";
        let sealed = dpapi(challenge, &entropy, true)?;
        if dpapi(&sealed, &entropy, false)? != challenge {
            return Err(io::Error::other(UNAVAILABLE));
        }
        Ok(Self { directory, entropy })
    }

    pub(super) fn load(&self) -> io::Result<Option<Vec<u8>>> {
        read_bounded(&self.directory.join(SESSION_FILE), MAX_SEALED_BYTES)?
            .map(|sealed| dpapi(&sealed, &self.entropy, false))
            .transpose()
    }

    pub(super) fn save(&self, session: &[u8]) -> io::Result<()> {
        let sealed = dpapi(session, &self.entropy, true)?;
        let mut temporary = tempfile::NamedTempFile::new_in(&self.directory)?;
        temporary.write_all(&sealed)?;
        temporary.as_file().sync_all()?;
        temporary.persist(self.directory.join(SESSION_FILE))?;
        Ok(())
    }

    pub(super) fn clear(&self) -> io::Result<()> {
        match fs::remove_file(self.directory.join(SESSION_FILE)) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        }
    }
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
    use crate::account_store::vault::{account_directories, tests::session};

    fn store() -> (tempfile::TempDir, SessionStore) {
        let root = tempfile::tempdir().unwrap();
        let directory = account_directories(root.path(), true).unwrap().1;
        (root, SessionStore::new(directory).unwrap())
    }

    #[test]
    fn encrypts_the_session_file() {
        let (_root, store) = store();
        let session = session('R');
        store.save(session.as_bytes()).unwrap();
        let sealed = fs::read(store.directory.join(SESSION_FILE)).unwrap();
        assert!(!sealed
            .windows(session.len())
            .any(|part| part == session.as_bytes()));
    }

    #[test]
    fn refuses_an_unreadable_or_copied_vault_without_overwriting_it() {
        let (_a, a) = store();
        let (_b, b) = store();
        a.save(session('S').as_bytes()).unwrap();
        let encrypted = fs::read(a.directory.join(SESSION_FILE)).unwrap();
        fs::write(b.directory.join(SESSION_FILE), &encrypted).unwrap();
        assert!(b.load().is_err());
        assert_eq!(fs::read(b.directory.join(SESSION_FILE)).unwrap(), encrypted);
    }
}
