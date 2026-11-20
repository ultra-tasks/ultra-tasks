#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod desktop;
mod native_services;

use tauri::webview::{NewWindowResponse, PageLoadEvent, PermissionResponse};
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use desktop::{request_close, show_main_window, DesktopState, MAIN_WINDOW};
use native_services::{is_renderer_url, open_url};

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = show_main_window(app);
        }))
        .manage(DesktopState::default())
        .invoke_handler(tauri::generate_handler![
            desktop::complete_close,
            desktop::desktop_ready,
            desktop::show_or_focus,
            native_services::open_external,
            native_services::request_attention,
            native_services::save_text_file,
            native_services::show_notification,
        ])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                request_close(window.app_handle());
            }
        })
        .setup(|app| {
            let dev_url = if cfg!(dev) {
                app.config().build.dev_url.clone()
            } else {
                None
            };

            WebviewWindowBuilder::new(app, MAIN_WINDOW, WebviewUrl::App("index.html".into()))
                .title("Ultra Tasks Tauri")
                .inner_size(1200.0, 800.0)
                .min_inner_size(360.0, 480.0)
                .disable_drag_drop_handler()
                .on_navigation(move |url| {
                    // WebKit reports iframe loads here too. The plugin UI uses
                    // srcdoc and these opaque URLs have no app permissions.
                    matches!(url.as_str(), "about:blank" | "about:srcdoc")
                        || is_renderer_url(url, dev_url.as_ref())
                })
                .on_new_window(|url, _features| {
                    let _ = open_url(url.as_str());
                    NewWindowResponse::Deny
                })
                .on_permission_request(|_webview, _permission| PermissionResponse::Deny)
                .on_page_load(|window, payload| {
                    if matches!(payload.event(), PageLoadEvent::Started) {
                        window.state::<DesktopState>().renderer_loading();
                    }
                })
                .build()?;

            if desktop::create_tray(app.handle()).is_err() {
                eprintln!("The desktop tray is unavailable");
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("could not build the Ultra Tasks desktop host")
        .run(|app, event| {
            if let RunEvent::ExitRequested {
                code: None, api, ..
            } = event
            {
                api.prevent_exit();
                request_close(app);
            }
        });
}
