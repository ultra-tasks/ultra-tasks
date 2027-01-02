//! Automatic backups: dated JSON files in a folder of their own. Each profile has its own folder.
//! The renderer names a file, never a path, and only reaches files that look like a backup.

use std::fs;
use std::io::{self, Write};
use std::path::PathBuf;
use std::time::UNIX_EPOCH;

use tauri::{State, WebviewWindow};

const FAILED: &str = "The backup folder is unavailable";
/// `YYYY-MM-DD_HHmmss.json`, as Electron names them.
const NAME_PATTERN: &[u8] = b"0000-00-00_000000.json";
const DAY_LENGTH: usize = "YYYY-MM-DD".len();

pub(crate) struct BackupFiles(PathBuf);

#[derive(Debug, PartialEq, serde::Serialize)]
pub(crate) struct BackupFile {
    name: String,
    /// Milliseconds since 1970.
    created: u64,
}

impl BackupFiles {
    pub(crate) fn new(folder: PathBuf) -> Self {
        Self(folder)
    }

    /// Newest first. Equal times are ordered by name, like the clean-up in the renderer.
    fn list(&self) -> io::Result<Vec<BackupFile>> {
        let entries = match fs::read_dir(&self.0) {
            Ok(entries) => entries,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(error) => return Err(error),
        };
        let mut files: Vec<_> = entries
            .filter_map(|entry| {
                let entry = entry.ok()?;
                let name = entry.file_name().into_string().ok()?;
                let metadata = entry.metadata().ok()?;
                if !is_backup_name(&name) || !metadata.is_file() {
                    return None;
                }
                let modified = metadata.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
                let created = u64::try_from(modified.as_millis()).ok()?;
                Some(BackupFile { name, created })
            })
            .collect();
        files.sort_by(|a, b| (b.created, &b.name).cmp(&(a.created, &a.name)));
        Ok(files)
    }

    fn load(&self, name: &str) -> io::Result<String> {
        fs::read_to_string(self.path(name)?)
    }

    /// Writes nothing if the newest backup is from the same day and already holds this data:
    /// copies of an unchanged backup would push older ones out.
    fn save(&self, name: &str, data: &str) -> io::Result<()> {
        let path = self.path(name)?;
        fs::create_dir_all(&self.0)?;
        if let Some(newest) = self.list()?.first() {
            if newest.name[..DAY_LENGTH] == name[..DAY_LENGTH]
                && self.load(&newest.name).is_ok_and(|saved| saved == data)
            {
                return Ok(());
            }
        }
        // Only the current user can read a temporary file, and a rename keeps that.
        let mut file = tempfile::NamedTempFile::new_in(&self.0)?;
        file.write_all(data.as_bytes())?;
        file.as_file().sync_all()?;
        file.persist(path)?;
        Ok(())
    }

    /// Tries every file before it reports a failure.
    fn remove(&self, names: &[String]) -> io::Result<()> {
        let mut result = Ok(());
        for name in names {
            match self.path(name).and_then(fs::remove_file) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => result = Err(error),
                _ => (),
            }
        }
        result
    }

    fn path(&self, name: &str) -> io::Result<PathBuf> {
        if is_backup_name(name) {
            Ok(self.0.join(name))
        } else {
            Err(io::ErrorKind::InvalidInput.into())
        }
    }
}

fn is_backup_name(name: &str) -> bool {
    name.len() == NAME_PATTERN.len()
        && name.bytes().zip(NAME_PATTERN).all(|(byte, &expected)| {
            if expected == b'0' {
                byte.is_ascii_digit()
            } else {
                byte == expected
            }
        })
}

#[tauri::command]
pub(crate) fn backup_folder(files: State<'_, BackupFiles>) -> String {
    files.0.to_string_lossy().into_owned()
}

#[tauri::command]
pub(crate) async fn open_backup_folder(window: WebviewWindow) -> Result<(), &'static str> {
    use tauri::Manager;
    let folder = &window.state::<BackupFiles>().0;
    fs::create_dir_all(folder).map_err(|_| FAILED)?;
    tauri_plugin_opener::open_path(folder, None::<&str>).map_err(|_| FAILED)
}

#[tauri::command]
pub(crate) async fn list_backups(
    files: State<'_, BackupFiles>,
) -> Result<Vec<BackupFile>, &'static str> {
    files.list().map_err(|_| FAILED)
}

#[tauri::command]
pub(crate) async fn load_backup(
    files: State<'_, BackupFiles>,
    name: String,
) -> Result<String, &'static str> {
    files.load(&name).map_err(|_| FAILED)
}

#[tauri::command]
pub(crate) async fn save_backup(
    files: State<'_, BackupFiles>,
    name: String,
    data: String,
) -> Result<(), &'static str> {
    files.save(&name, &data).map_err(|_| FAILED)
}

#[tauri::command]
pub(crate) async fn remove_backups(
    files: State<'_, BackupFiles>,
    names: Vec<String>,
) -> Result<(), &'static str> {
    files.remove(&names).map_err(|_| FAILED)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, SystemTime};

    const MORNING: &str = "2027-01-02_080000.json";
    const NOON: &str = "2027-01-02_120000.json";
    const NEXT_DAY: &str = "2027-01-03_080000.json";

    fn backups() -> (tempfile::TempDir, BackupFiles) {
        let root = tempfile::tempdir().unwrap();
        let files = BackupFiles::new(root.path().join("backups"));
        (root, files)
    }

    fn names(files: &BackupFiles) -> Vec<String> {
        files.list().unwrap().into_iter().map(|f| f.name).collect()
    }

    fn set_age(files: &BackupFiles, name: &str, hours: u64) {
        let file = fs::File::options()
            .write(true)
            .open(files.0.join(name))
            .unwrap();
        file.set_modified(SystemTime::now() - Duration::from_secs(hours * 3600))
            .unwrap();
    }

    #[test]
    fn an_unchanged_backup_is_written_once_a_day() {
        let (_root, files) = backups();
        assert!(names(&files).is_empty());
        files.save(MORNING, "a").unwrap();
        files.save(NOON, "a").unwrap();
        assert_eq!(names(&files), [MORNING]);

        set_age(&files, MORNING, 2);
        files.save(NOON, "b").unwrap();
        set_age(&files, NOON, 1);
        files.save(NEXT_DAY, "b").unwrap();
        assert_eq!(names(&files), [NEXT_DAY, NOON, MORNING]);
        assert_eq!(files.load(NOON).unwrap(), "b");
    }

    #[test]
    fn only_backups_in_the_folder_can_be_reached() {
        let (root, files) = backups();
        files.save(MORNING, "a").unwrap();
        fs::write(root.path().join(NOON), "outside").unwrap();
        fs::write(files.0.join("notes.json"), "mine").unwrap();
        assert_eq!(names(&files), [MORNING]);
        for name in [
            "../2027-01-02_120000.json",
            "notes.json",
            "2027-01-02_12000é.json",
            "",
        ] {
            assert!(files.load(name).is_err());
            assert!(files.save(name, "x").is_err());
            assert!(files.remove(&[name.to_owned()]).is_err());
        }
        assert!(files.0.join("notes.json").exists());
    }

    #[test]
    fn removing_goes_on_after_a_failure() {
        let (_root, files) = backups();
        files.save(MORNING, "a").unwrap();
        let wanted = ["bad", NOON, MORNING].map(str::to_owned);
        assert!(files.remove(&wanted).is_err());
        assert!(names(&files).is_empty());
    }
}
