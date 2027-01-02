use std::collections::HashMap;
use std::io;
use std::path::PathBuf;

use secret_service::blocking::{Collection, SecretService};
use secret_service::{EncryptionType, Error};

use super::vault::UNAVAILABLE;

const SCHEMA: &str = "app.ultratasks.tauri.account-session";
const LABEL: &str = "Ultra Tasks Tauri account";
/// WebKitGTK creates it in the data directory when the profile's window first opens.
pub(super) const USED_PROFILE_ENTRY: &str = "storage";

/// Every supported version can keep the profiles apart.
pub(super) fn check_support() -> io::Result<()> {
    Ok(())
}

/// An item in the desktop's keyring (GNOME Keyring, KWallet or another Secret Service).
/// Without one, nothing is remembered: the session is never written to a plain file.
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
        self.in_keyring(|keyring| {
            let Some(collection) = found(keyring.get_default_collection())? else {
                return Ok(None);
            };
            // Searching works while locked, so only a remembered session asks to unlock.
            let items = collection.search_items(self.attributes())?;
            let Some(item) = items.first() else {
                return Ok(None);
            };
            if item.is_locked()? {
                item.unlock()?;
            }
            item.get_secret().map(Some)
        })
    }

    pub(super) fn save(&self, session: &[u8]) -> io::Result<()> {
        self.in_keyring(|keyring| {
            let collection: Collection = match found(keyring.get_default_collection())? {
                Some(collection) => collection,
                None => keyring.create_collection("Login", "default")?,
            };
            if collection.is_locked()? {
                collection.unlock()?;
            }
            collection
                .create_item(LABEL, self.attributes(), session, true, "application/json")
                .map(|_| ())
        })
    }

    pub(super) fn clear(&self) -> io::Result<()> {
        self.in_keyring(|keyring| {
            let Some(collection) = found(keyring.get_default_collection())? else {
                return Ok(());
            };
            for item in collection.search_items(self.attributes())? {
                if item.is_locked()? {
                    item.unlock()?;
                }
                item.delete()?;
            }
            Ok(())
        })
    }

    fn attributes(&self) -> HashMap<&str, &str> {
        HashMap::from([("xdg:schema", SCHEMA), ("profile", self.profile.as_str())])
    }

    fn in_keyring<T>(
        &self,
        action: impl FnOnce(&SecretService) -> Result<T, Error>,
    ) -> io::Result<T> {
        SecretService::connect(EncryptionType::Dh)
            .and_then(|keyring| action(&keyring))
            .map_err(|_| io::Error::other(UNAVAILABLE))
    }
}

fn found<T>(result: Result<T, Error>) -> Result<Option<T>, Error> {
    match result {
        Ok(value) => Ok(Some(value)),
        Err(Error::NoResult) => Ok(None),
        Err(error) => Err(error),
    }
}
