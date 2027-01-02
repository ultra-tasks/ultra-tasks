#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod account_store;
mod app_lock;
mod assistant_server;
mod assistant_store;
mod backup_files;
mod desktop;
mod native_services;
mod oauth_callback;
mod profile_switch;
mod web_requests;

use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::webview::{NewWindowResponse, PageLoadEvent, PermissionResponse};
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use account_store::{AccountLaunch, AccountWindow};
use assistant_server::AssistantServer;
use backup_files::BackupFiles;
use desktop::{close_window, request_close, show_main_window, DesktopState, MAIN_WINDOW};
use native_services::{is_renderer_url, open_url};
use oauth_callback::OAuthCallback;
use profile_switch::Relaunch;
use web_requests::WebRequests;

fn main() {
    let account_launch =
        AccountLaunch::parse(std::env::args_os().skip(1)).unwrap_or_else(|error| {
            eprintln!("{error}");
            std::process::exit(2);
        });

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = show_main_window(app);
        }))
        .manage(DesktopState::default())
        .manage(Relaunch::default())
        .manage(OAuthCallback::default())
        .invoke_handler(tauri::generate_handler![
            app_lock::app_lock_is_enabled,
            app_lock::app_lock_is_window_hidden,
            app_lock::app_lock_set_enabled,
            app_lock::app_lock_support,
            app_lock::app_lock_verify,
            assistant_server::assistant_access_create,
            assistant_server::assistant_access_revoke,
            assistant_server::assistant_access_rotate,
            assistant_server::assistant_access_set_enabled,
            assistant_server::assistant_access_state,
            assistant_server::assistant_access_update,
            assistant_server::assistant_bridge_ready,
            assistant_server::assistant_request_allowed,
            assistant_server::assistant_respond,
            backup_files::backup_folder,
            backup_files::list_backups,
            backup_files::load_backup,
            backup_files::open_backup_folder,
            backup_files::remove_backups,
            backup_files::save_backup,
            desktop::complete_close,
            desktop::desktop_ready,
            desktop::set_close_to_tray,
            desktop::set_window_theme,
            desktop::show_or_focus,
            native_services::open_external,
            account_store::protected_account_session,
            native_services::request_attention,
            native_services::save_text_file,
            native_services::show_notification,
            oauth_callback::prepare_plugin_oauth,
            profile_switch::clear_account_handover,
            profile_switch::load_account_handover,
            profile_switch::switch_profile,
            web_requests::web_request,
        ])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                close_window(window);
            }
        })
        .setup(move |app| {
            let dev_url = if cfg!(dev) {
                app.config().build.dev_url.clone()
            } else {
                None
            };

            let account_window = account_launch.configure(app)?;
            // Each profile has its own tasks, so a key for one never opens the other, and a
            // backup of one is never offered in the other.
            let (assistant_settings, backups, local_servers) = match &account_window {
                Some(AccountWindow { root, .. }) => (
                    root.join("account-assistant-access.json"),
                    root.join("account-backups"),
                    root.join("account-local-servers.json"),
                ),
                None => {
                    let root = app.path().app_local_data_dir()?;
                    // Backups stay with the data they belong to.
                    let data = account_store::webview2_override().unwrap_or_else(|| root.clone());
                    (
                        root.join("assistant-access.json"),
                        data.join("backups"),
                        root.join("local-servers.json"),
                    )
                }
            };
            app.manage(AssistantServer::new(assistant_settings));
            app.manage(BackupFiles::new(backups));
            app.manage(WebRequests::new(
                local_servers,
                &app.package_info().version.to_string(),
            )?);
            // Whoever asks for the account profile wants to sign in or see the account.
            let page = match account_launch {
                AccountLaunch::Account { .. } => "#/native-sync",
                _ => "index.html",
            };
            let mut window =
                WebviewWindowBuilder::new(app, MAIN_WINDOW, WebviewUrl::App(page.into()));
            if let Some(account_window) = account_window {
                window = window.initialization_script(account_window.script);
                #[cfg(not(target_os = "macos"))]
                {
                    window = window.data_directory(account_window.data_dir);
                }
                #[cfg(target_os = "macos")]
                {
                    window = window.data_store_identifier(account_window.data_store_id);
                }
            }

            // The material lives as long as the window. The renderer shows it through a
            // transparent page while Glass is on and covers it otherwise.
            #[cfg(target_os = "macos")]
            {
                use tauri::window::{Effect, EffectState, EffectsBuilder};
                window = window.transparent(true).effects(
                    EffectsBuilder::new()
                        .effect(Effect::UnderWindowBackground)
                        .state(EffectState::FollowsWindowActiveState)
                        .build(),
                );
            }

            window
                .title("Ultra Tasks Tauri")
                .inner_size(1200.0, 800.0)
                .min_inner_size(360.0, 480.0)
                .disable_drag_drop_handler()
                // Reminders and timers keep running while the window is hidden.
                // Only macOS 14 and later support this.
                .background_throttling(BackgroundThrottlingPolicy::Disabled)
                .on_navigation(move |url| {
                    // WebKit reports iframe loads here too. The plugin UI uses
                    // srcdoc and these opaque URLs have no app permissions.
                    url.as_str() == "about:blank"
                        || url.as_str() == "about:srcdoc"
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
                        window.state::<AssistantServer>().renderer_loading();
                    }
                })
                .build()?;

            // macOS restarts the app in the background when it switches profiles.
            if !matches!(account_launch, AccountLaunch::Unspecified) {
                let _ = show_main_window(app.handle());
            }

            assistant_server::start(app.handle());
            #[cfg(target_os = "macos")]
            desktop::hide_after_full_screen(app.handle());
            if desktop::create_tray(app.handle()).is_err() {
                eprintln!("The desktop tray is unavailable");
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("could not build the Ultra Tasks desktop host")
        .run(|app, event| match event {
            RunEvent::ExitRequested {
                code: None, api, ..
            } => {
                api.prevent_exit();
                request_close(app);
            }
            // A Dock click while the window is hidden.
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => {
                let _ = show_main_window(app);
            }
            RunEvent::Exit => Relaunch::run(app),
            _ => (),
        });
}
