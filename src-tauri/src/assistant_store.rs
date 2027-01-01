//! Device-local connections for assistant (MCP) access: who may connect, and the
//! SHA-256 verifier of each key. Keys are shown once and never stored.

use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

const KEY_PREFIX: &str = "sp_mcp_connection_";
const ID_LENGTH: usize = 24;
const MAX_FILE_BYTES: u64 = 4 * 1024 * 1024;

/// What the user granted. The renderer owns the meaning of these values and
/// validates them, so the two desktop hosts cannot drift apart.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Grant {
    pub(crate) name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) client: Option<String>,
    pub(crate) scopes: Vec<String>,
    /// `null` grants all projects.
    pub(crate) project_ids: Option<Vec<String>>,
}

#[derive(Debug, Deserialize, Serialize)]
pub(crate) struct Connection {
    pub(crate) id: String,
    verifier: String,
    #[serde(flatten)]
    pub(crate) grant: Grant,
}

/// Every change replaces the connection's `Arc`, so a request can tell whether
/// the grant it started with is still the current one.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    is_enabled: bool,
    connections: Vec<Arc<Connection>>,
}

pub(crate) struct Store {
    path: PathBuf,
    settings: Settings,
}

impl Store {
    /// Unreadable or malformed settings leave access off.
    pub(crate) fn load(path: PathBuf) -> Self {
        let settings = match read_private(&path) {
            Ok(Some(json)) => serde_json::from_slice(&json).unwrap_or_else(|_| {
                eprintln!("Ignoring malformed assistant access settings");
                Settings::default()
            }),
            Ok(None) => Settings::default(),
            Err(_) => {
                eprintln!("Could not read the assistant access settings");
                Settings::default()
            }
        };
        Self { path, settings }
    }

    pub(crate) fn is_enabled(&self) -> bool {
        self.settings.is_enabled
    }

    pub(crate) fn connections(&self) -> &[Arc<Connection>] {
        &self.settings.connections
    }

    /// The connection id selects a verifier. Only the full key authenticates.
    pub(crate) fn authenticate(&self, key: &str) -> Option<Arc<Connection>> {
        if !self.settings.is_enabled {
            return None;
        }
        let id = key.strip_prefix(KEY_PREFIX)?.get(..ID_LENGTH)?;
        let connection = self.find(id)?;
        same_verifier(&connection.verifier, &hash(key)).then(|| connection.clone())
    }

    pub(crate) fn is_current(&self, connection: &Arc<Connection>) -> bool {
        self.settings.is_enabled
            && self
                .settings
                .connections
                .iter()
                .any(|current| Arc::ptr_eq(current, connection))
    }

    pub(crate) fn set_enabled(&mut self, is_enabled: bool) -> io::Result<()> {
        let mut next = self.settings.clone();
        next.is_enabled = is_enabled;
        self.save(next)
    }

    /// Returns the new connection's id and its key.
    pub(crate) fn create(&mut self, grant: Grant) -> io::Result<(String, String)> {
        let id = to_hex(&random::<{ ID_LENGTH / 2 }>()?);
        let (key, verifier) = new_key(&id)?;
        let mut next = self.settings.clone();
        next.connections.push(Arc::new(Connection {
            id: id.clone(),
            verifier,
            grant,
        }));
        self.save(next)?;
        Ok((id, key))
    }

    pub(crate) fn update(&mut self, id: &str, grant: Grant) -> io::Result<()> {
        let verifier = self.get(id)?.verifier.clone();
        self.replace(id, verifier, grant)
    }

    pub(crate) fn rotate(&mut self, id: &str) -> io::Result<String> {
        let grant = self.get(id)?.grant.clone();
        let (key, verifier) = new_key(id)?;
        self.replace(id, verifier, grant)?;
        Ok(key)
    }

    pub(crate) fn revoke(&mut self, id: &str) -> io::Result<()> {
        self.get(id)?;
        let mut next = self.settings.clone();
        next.connections.retain(|connection| connection.id != id);
        self.save(next)
    }

    fn find(&self, id: &str) -> Option<&Arc<Connection>> {
        self.settings
            .connections
            .iter()
            .find(|connection| connection.id == id)
    }

    fn get(&self, id: &str) -> io::Result<&Arc<Connection>> {
        self.find(id)
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "Unknown connection"))
    }

    fn replace(&mut self, id: &str, verifier: String, grant: Grant) -> io::Result<()> {
        let mut next = self.settings.clone();
        for connection in &mut next.connections {
            if connection.id == id {
                *connection = Arc::new(Connection {
                    id: id.to_owned(),
                    verifier: verifier.clone(),
                    grant: grant.clone(),
                });
            }
        }
        self.save(next)
    }

    /// Durable before live: a failed write can neither activate a key that is
    /// lost at the next launch nor bring a revoked one back.
    fn save(&mut self, next: Settings) -> io::Result<()> {
        write_private(&self.path, &serde_json::to_vec(&next)?)?;
        self.settings = next;
        Ok(())
    }
}

fn new_key(id: &str) -> io::Result<(String, String)> {
    let key = format!(
        "{KEY_PREFIX}{id}_{}",
        URL_SAFE_NO_PAD.encode(random::<32>()?)
    );
    let verifier = hash(&key);
    Ok((key, verifier))
}

fn random<const N: usize>() -> io::Result<[u8; N]> {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).map_err(|_| io::Error::other("No secure random source"))?;
    Ok(bytes)
}

fn hash(key: &str) -> String {
    to_hex(&Sha256::digest(key.as_bytes()))
}

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn same_verifier(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0, |diff, (a, b)| diff | (a ^ b))
            == 0
}

fn read_private(path: &Path) -> io::Result<Option<Vec<u8>>> {
    let file = match std::fs::File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    require_private(&file)?;
    let mut json = Vec::new();
    file.take(MAX_FILE_BYTES).read_to_end(&mut json)?;
    Ok(Some(json))
}

fn write_private(path: &Path, json: &[u8]) -> io::Result<()> {
    use std::io::Write;

    let parent = path
        .parent()
        .ok_or_else(|| io::Error::other("The settings path has no parent directory"))?;
    std::fs::create_dir_all(parent)?;
    // NamedTempFile creates the file exclusively, as 0600, under a random name.
    let mut file = tempfile::NamedTempFile::new_in(parent)?;
    require_private(file.as_file())?;
    file.write_all(json)?;
    file.as_file().sync_all()?;
    file.persist(path)?;
    // The rename itself only survives a power loss once the directory is synced.
    #[cfg(unix)]
    if let Ok(directory) = std::fs::File::open(parent) {
        let _ = directory.sync_all();
    }
    Ok(())
}

/// Windows access follows the profile directory's ACL instead of a file mode.
#[cfg(not(unix))]
fn require_private(_file: &std::fs::File) -> io::Result<()> {
    Ok(())
}

#[cfg(unix)]
fn require_private(file: &std::fs::File) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;

    let is_private =
        || -> io::Result<bool> { Ok(file.metadata()?.permissions().mode() & 0o077 == 0) };
    if is_private()? {
        return Ok(());
    }
    file.set_permissions(std::fs::Permissions::from_mode(0o600))?;
    // Some filesystems report success without changing the mode.
    if is_private()? {
        return Ok(());
    }
    Err(io::Error::new(
        io::ErrorKind::PermissionDenied,
        "Other accounts on this computer could read the settings",
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn grant(name: &str) -> Grant {
        Grant {
            name: name.to_owned(),
            client: None,
            scopes: vec!["tasks:read".to_owned()],
            project_ids: Some(vec!["INBOX_PROJECT".to_owned()]),
        }
    }

    fn store(directory: &tempfile::TempDir) -> Store {
        let mut store = Store::load(directory.path().join("profile/assistant-access.json"));
        store.set_enabled(true).unwrap();
        store
    }

    #[test]
    fn access_starts_off_and_a_key_works_only_while_it_is_on() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = Store::load(directory.path().join("assistant-access.json"));
        assert!(!store.is_enabled());
        let (_, key) = store.create(grant("Codex")).unwrap();
        assert!(store.authenticate(&key).is_none());
        store.set_enabled(true).unwrap();
        assert!(store.authenticate(&key).is_some());
        store.set_enabled(false).unwrap();
        assert!(store.authenticate(&key).is_none());
    }

    #[test]
    fn only_the_complete_key_authenticates() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = store(&directory);
        let (id, key) = store.create(grant("Codex")).unwrap();
        let (_, other) = store.create(grant("Claude")).unwrap();
        assert_eq!(store.authenticate(&key).unwrap().id, id);
        let swapped = format!("{KEY_PREFIX}{id}{}", &other[KEY_PREFIX.len() + ID_LENGTH..]);
        for wrong in [
            "",
            KEY_PREFIX,
            &id,
            &key[..key.len() - 1],
            &format!("{key}x"),
            &format!("{KEY_PREFIX}ééééééééééééé"),
            &swapped,
        ] {
            assert!(store.authenticate(wrong).is_none(), "{wrong}");
        }
    }

    #[test]
    fn changes_survive_a_restart_without_storing_the_key() {
        let directory = tempfile::tempdir().unwrap();
        let mut first = store(&directory);
        let (id, key) = first.create(grant("Codex")).unwrap();
        let json = std::fs::read_to_string(&first.path).unwrap();
        assert!(!json.contains(&key));
        assert!(!json.contains(&key[KEY_PREFIX.len() + ID_LENGTH..]));

        let mut second = Store::load(first.path.clone());
        assert_eq!(second.authenticate(&key).unwrap().grant, grant("Codex"));
        second.revoke(&id).unwrap();
        assert!(Store::load(first.path).connections().is_empty());
    }

    #[test]
    fn a_changed_replaced_or_revoked_grant_is_no_longer_current() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = store(&directory);
        let (id, key) = store.create(grant("Codex")).unwrap();

        let started = store.authenticate(&key).unwrap();
        assert!(store.is_current(&started));
        store.update(&id, grant("Renamed")).unwrap();
        assert!(!store.is_current(&started));

        let started = store.authenticate(&key).unwrap();
        let replacement = store.rotate(&id).unwrap();
        assert!(!store.is_current(&started));
        assert!(store.authenticate(&key).is_none());

        let started = store.authenticate(&replacement).unwrap();
        store.revoke(&id).unwrap();
        assert!(!store.is_current(&started));
        assert!(store.rotate(&id).is_err());
    }

    #[test]
    fn a_failed_save_keeps_the_previous_access() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = store(&directory);
        let (id, key) = store.create(grant("Codex")).unwrap();
        // A directory in place of the file makes the final rename fail.
        std::fs::remove_file(&store.path).unwrap();
        std::fs::create_dir_all(store.path.join("occupied")).unwrap();
        assert!(store.rotate(&id).is_err());
        assert!(store.authenticate(&key).is_some());
    }

    #[test]
    fn malformed_settings_leave_access_off() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("assistant-access.json");
        std::fs::write(&path, r#"{"isEnabled":true,"connections":"#).unwrap();
        assert!(!Store::load(path).is_enabled());
    }

    #[cfg(unix)]
    #[test]
    fn the_settings_file_is_private() {
        use std::os::unix::fs::PermissionsExt;

        let directory = tempfile::tempdir().unwrap();
        let store = store(&directory);
        let mode = || std::fs::metadata(&store.path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(), 0o600);
        std::fs::set_permissions(&store.path, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert!(Store::load(store.path.clone()).is_enabled());
        assert_eq!(mode(), 0o600);
    }
}
