use std::io::Write;
use std::path::Path;

use rfd::AsyncFileDialog;
use tauri::async_runtime;
use tauri::{AppHandle, Url, UserAttentionType, WebviewWindow};

/// The packaged renderer's origin: a virtual host over HTTP on WebView2 and a real
/// custom scheme on WebKit.
#[cfg(windows)]
pub(crate) const PACKAGED_ORIGIN: &str = "http://tauri.localhost";
#[cfg(target_os = "macos")]
pub(crate) const PACKAGED_ORIGIN: &str = "tauri://localhost";

pub(crate) fn is_renderer_url(url: &Url, dev_url: Option<&Url>) -> bool {
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    if let Some(dev_url) = dev_url {
        return url.origin() == dev_url.origin();
    }

    // Production uses virtual custom protocols over HTTP on WebView2 and a
    // real custom scheme on WebKit. Match the whole local origin in each case.
    let (scheme, host) = if cfg!(target_os = "windows") {
        ("http", "tauri.localhost")
    } else {
        ("tauri", "localhost")
    };
    url.scheme() == scheme && url.host_str() == Some(host) && url.port().is_none()
}

fn allowed_external_url(input: &str) -> Option<Url> {
    if input.chars().any(char::is_control) {
        return None;
    }
    let url = Url::parse(input).ok()?;
    let allowed = match url.scheme() {
        "http" | "https" => {
            url.host_str().is_some() && url.username().is_empty() && url.password().is_none()
        }
        "mailto" => url.cannot_be_a_base() && !url.path().is_empty(),
        _ => false,
    };
    allowed.then_some(url)
}

pub(crate) fn open_url(input: &str) -> Result<(), String> {
    let url = allowed_external_url(input).ok_or_else(|| "Unsupported external link".to_owned())?;
    tauri_plugin_opener::open_url(url.as_str(), None::<&str>)
        .map_err(|_| "Could not open the external link".to_owned())
}

#[tauri::command]
pub(crate) fn open_external(url: String) -> Result<(), String> {
    open_url(&url)
}

#[tauri::command]
pub(crate) fn request_attention(window: WebviewWindow) -> Result<(), String> {
    window
        .request_user_attention(Some(UserAttentionType::Informational))
        .map_err(|_| "Could not request window attention".to_owned())
}

#[tauri::command]
pub(crate) async fn show_notification(
    app: AppHandle,
    title: String,
    body: String,
) -> Result<(), String> {
    async_runtime::spawn_blocking(move || {
        let config = app.config();
        let mut notification = notify_rust::Notification::new();
        notification
            .appname(
                config
                    .product_name
                    .as_deref()
                    .unwrap_or("Ultra Tasks Tauri"),
            )
            .summary(&title)
            .body(&body);
        #[cfg(windows)]
        if !tauri::is_dev() {
            notification.app_id(&config.identifier);
        }
        #[cfg(target_os = "macos")]
        if !tauri::is_dev() {
            let _ = notify_rust::set_application(&config.identifier);
        }
        notification.show().map(|_| ())
    })
    .await
    .map_err(|_| "Could not show the desktop notification".to_owned())?
    .map_err(|_| "Could not show the desktop notification".to_owned())
}

fn valid_suggested_filename(filename: &str) -> bool {
    !filename.is_empty()
        && !filename.ends_with(['.', ' '])
        && !filename.chars().any(|character| {
            character.is_control()
                || matches!(
                    character,
                    '/' | '\\' | ':' | '<' | '>' | '"' | '|' | '?' | '*'
                )
        })
}

fn write_text_atomically(path: &Path, data: &str) -> std::io::Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| std::io::Error::other("the selected path has no parent directory"))?;
    let mut file = tempfile::NamedTempFile::new_in(parent)?;
    file.write_all(data.as_bytes())?;
    file.as_file().sync_all()?;
    file.persist(path)?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn save_text_file(
    window: WebviewWindow,
    filename: String,
    data: String,
) -> Result<bool, String> {
    if !valid_suggested_filename(&filename) {
        return Err("The suggested file name is invalid".to_owned());
    }

    // The WebView may suggest a name. Only the native save dialog selects
    // the destination and confirms replacement of an existing file.
    let (sender, mut receiver) = async_runtime::channel(1);
    let parent = window.clone();
    window
        .run_on_main_thread(move || {
            let dialog = AsyncFileDialog::new()
                .set_parent(&parent)
                .set_file_name(filename)
                .save_file();
            async_runtime::spawn(async move {
                let _ = sender.send(dialog.await).await;
            });
        })
        .map_err(|_| "Could not open the save dialog".to_owned())?;
    let Some(destination) = receiver
        .recv()
        .await
        .ok_or_else(|| "The save dialog was interrupted".to_owned())?
    else {
        return Ok(false);
    };
    async_runtime::spawn_blocking(move || {
        write_text_atomically(destination.path(), &data)
            .map_err(|_| "Could not write the selected file".to_owned())?;
        Ok(true)
    })
    .await
    .map_err(|_| "Could not finish saving the file".to_owned())?
}

#[cfg(test)]
mod tests {
    use super::{
        allowed_external_url, is_renderer_url, valid_suggested_filename, write_text_atomically,
    };
    use tauri::Url;

    #[test]
    fn development_renderer_requires_an_exact_origin() {
        let dev_url = Url::parse("http://127.0.0.1:1420").unwrap();
        for input in ["http://127.0.0.1:1420", "http://127.0.0.1:1420/#/today"] {
            assert!(is_renderer_url(&Url::parse(input).unwrap(), Some(&dev_url)));
        }
        for input in [
            "http://127.0.0.1:1421",
            "http://127.0.0.1.example.com:1420",
            "http://localhost:1420",
            "http://user@127.0.0.1:1420",
            "https://127.0.0.1:1420",
        ] {
            assert!(!is_renderer_url(
                &Url::parse(input).unwrap(),
                Some(&dev_url)
            ));
        }
    }

    #[test]
    fn packaged_renderer_uses_the_platform_origin() {
        let local = if cfg!(target_os = "windows") {
            "http://tauri.localhost/#/today"
        } else {
            "tauri://localhost/#/today"
        };
        assert!(is_renderer_url(&Url::parse(local).unwrap(), None));
        for input in [
            "http://127.0.0.1:1420",
            "http://tauri.localhost.example.com",
            "tauri://localhost.example.com",
        ] {
            assert!(!is_renderer_url(&Url::parse(input).unwrap(), None));
        }
    }

    #[test]
    fn external_links_only_open_web_urls_and_email_addresses() {
        for input in [
            "https://example.com/reference?id=1",
            "http://intranet:8080",
            "mailto:teammate@example.com?subject=Hello%20there",
        ] {
            assert!(allowed_external_url(input).is_some(), "{input}");
        }
        for input in [
            "//example.com/path",
            "file:///tmp/file",
            "javascript:void(0)",
            "data:text/html,hello",
            "ms-settings:privacy",
            "https://user:password@example.com",
            "https://exam\nple.com",
            "mailto:",
        ] {
            assert!(allowed_external_url(input).is_none(), "{input}");
        }
    }

    #[test]
    fn a_suggested_filename_never_points_to_a_path() {
        for name in ["Ultra Tasks 2026-11-20.json", "résumé.md", "worklog.csv"] {
            assert!(valid_suggested_filename(name), "{name}");
        }
        for name in [
            "", ".", "..", "a.txt.", "a.txt ", "a/b", "a\\b", "C:a.txt", "a\n.txt",
        ] {
            assert!(!valid_suggested_filename(name), "{name}");
        }
    }

    #[test]
    fn export_replaces_the_destination_with_complete_utf8() {
        let directory = tempfile::tempdir().unwrap();
        let target = directory.path().join("backup.json");
        std::fs::write(&target, "previous backup").unwrap();
        let backup = r#"{"name":"Tâches"}"#;
        write_text_atomically(&target, backup).unwrap();
        assert_eq!(std::fs::read_to_string(&target).unwrap(), backup);
        assert_eq!(std::fs::read_dir(directory.path()).unwrap().count(), 1);
    }
}
