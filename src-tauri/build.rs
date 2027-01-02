fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "assistant_access_create",
            "assistant_access_revoke",
            "assistant_access_rotate",
            "assistant_access_set_enabled",
            "assistant_access_state",
            "assistant_access_update",
            "assistant_bridge_ready",
            "assistant_request_allowed",
            "assistant_respond",
            "clear_account_handover",
            "complete_close",
            "desktop_ready",
            "load_account_handover",
            "open_external",
            "protected_account_session",
            "request_attention",
            "save_text_file",
            "set_window_theme",
            "show_notification",
            "show_or_focus",
            "switch_profile",
        ]),
    ))
    .expect("could not prepare the Tauri desktop build");
}
