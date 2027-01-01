fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "complete_close",
            "desktop_ready",
            "open_external",
            "protected_account_session",
            "request_attention",
            "save_text_file",
            "set_window_theme",
            "show_notification",
            "show_or_focus",
        ]),
    ))
    .expect("could not prepare the Tauri desktop build");
}
