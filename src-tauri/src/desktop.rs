use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, Theme, WebviewWindow, Window};

pub(crate) const MAIN_WINDOW: &str = "main";
const TRAY: &str = "ultra-tasks";
const ADD_TASK: &str = "desktop:add-task";
const CLOSE_REQUESTED: &str = "desktop:close-requested";
const CLOSE_EXPIRED: &str = "desktop:close-expired";
const CLOSE_TIMEOUT: Duration = Duration::from_secs(45);

#[derive(Default)]
pub(crate) struct DesktopState(Mutex<Lifecycle>);

impl DesktopState {
    fn lifecycle(&self) -> MutexGuard<'_, Lifecycle> {
        self.0.lock().expect("desktop lifecycle lock poisoned")
    }

    pub(crate) fn renderer_loading(&self) {
        let mut state = self.lifecycle();
        state.renderer_ready = false;
        state.close_request = None;
    }
}

#[derive(Default)]
struct Lifecycle {
    renderer_ready: bool,
    pending_add_task: bool,
    close_request: Option<u32>,
    last_close_request: u32,
    exiting: bool,
    close_to_tray: bool,
    #[cfg(target_os = "macos")]
    full_screen: FullScreen,
}

/// A window that was closed in full screen.
#[cfg(target_os = "macos")]
#[derive(Default)]
struct FullScreen {
    hide_after_leaving: bool,
    restore: bool,
}

#[derive(Debug, PartialEq, Eq)]
enum CloseAction {
    Wait,
    AskRenderer(u32),
    Exit,
}

impl Lifecycle {
    fn start_close(&mut self) -> CloseAction {
        if self.exiting || self.close_request.is_some() {
            return CloseAction::Wait;
        }
        if !self.renderer_ready {
            self.exiting = true;
            return CloseAction::Exit;
        }

        self.last_close_request = self.last_close_request.wrapping_add(1);
        self.close_request = Some(self.last_close_request);
        CloseAction::AskRenderer(self.last_close_request)
    }

    fn finish_close(&mut self, request_id: u32, allow: bool) -> bool {
        if !self.take_close_request(request_id) {
            return false;
        }

        self.exiting = allow;
        allow
    }

    fn take_close_request(&mut self, request_id: u32) -> bool {
        if self.close_request != Some(request_id) {
            return false;
        }

        self.close_request = None;
        true
    }
}

pub(crate) fn show_main_window(app: &AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window(MAIN_WINDOW)
        .ok_or_else(|| "The main window is unavailable".to_owned())?;
    window.show().map_err(|error| error.to_string())?;
    window.unminimize().map_err(|error| error.to_string())?;
    #[cfg(target_os = "macos")]
    {
        let full_screen = std::mem::take(&mut app.state::<DesktopState>().lifecycle().full_screen);
        if full_screen.restore {
            window
                .set_fullscreen(true)
                .map_err(|error| error.to_string())?;
        }
    }
    window.set_focus().map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) fn show_or_focus(app: AppHandle) -> Result<(), String> {
    show_main_window(&app)
}

/// Keeps the window material in step with the app's light or dark choice. No theme
/// follows the system again.
#[tauri::command]
pub(crate) fn set_window_theme(window: WebviewWindow, theme: Option<Theme>) -> tauri::Result<()> {
    window.set_theme(theme)
}

#[tauri::command]
pub(crate) fn set_close_to_tray(state: State<'_, DesktopState>, is_enabled: bool) {
    state.lifecycle().close_to_tray = is_enabled;
}

#[tauri::command]
pub(crate) fn desktop_ready(app: AppHandle, state: State<'_, DesktopState>) -> tauri::Result<()> {
    let pending_add_task = {
        let mut state = state.lifecycle();
        state.renderer_ready = true;
        std::mem::take(&mut state.pending_add_task)
    };
    if pending_add_task {
        app.emit(ADD_TASK, ())?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn complete_close(
    app: AppHandle,
    state: State<'_, DesktopState>,
    request_id: u32,
    allow: bool,
) {
    if state.lifecycle().finish_close(request_id, allow) {
        app.exit(0);
    }
}

/// The window's close button. Hides the window when the person chose that and a
/// tray icon can bring it back, and quits otherwise. Quit commands use `request_close`.
pub(crate) fn close_window(window: &Window) {
    let app = window.app_handle();
    let close_to_tray = app.state::<DesktopState>().lifecycle().close_to_tray;
    if !close_to_tray || app.tray_by_id(TRAY).is_none() {
        request_close(app);
        return;
    }
    // Asking the session bus takes a moment, so it stays off the event loop.
    let window = window.clone();
    std::thread::spawn(move || {
        if !can_show_tray_icon() || hide_window(&window).is_err() {
            request_close(window.app_handle());
        }
    });
}

#[cfg(not(target_os = "macos"))]
fn hide_window(window: &Window) -> tauri::Result<()> {
    window.hide()
}

/// macOS keeps an empty black screen behind when a full-screen window is hidden, so it
/// leaves full screen first and `hide_after_full_screen` does the rest.
#[cfg(target_os = "macos")]
fn hide_window(window: &Window) -> tauri::Result<()> {
    if !window.is_fullscreen()? {
        return window.hide();
    }
    window.state::<DesktopState>().lifecycle().full_screen = FullScreen {
        hide_after_leaving: true,
        restore: true,
    };
    window.set_fullscreen(false)
}

/// Tauri has no event for the end of the full-screen animation.
#[cfg(target_os = "macos")]
pub(crate) fn hide_after_full_screen(app: &AppHandle) {
    use objc2_app_kit::NSWindowDidExitFullScreenNotification;
    use objc2_foundation::NSNotificationCenter;

    let app = app.clone();
    let on_exit = block2::RcBlock::new(move |_| {
        let hide = std::mem::take(
            &mut app
                .state::<DesktopState>()
                .lifecycle()
                .full_screen
                .hide_after_leaving,
        );
        if let Some(window) = app.get_webview_window(MAIN_WINDOW).filter(|_| hide) {
            let _ = window.hide();
        }
    });
    // SAFETY: AppKit posts this on the main thread, and the block owns what it uses.
    // The observer stays for as long as the app runs.
    unsafe {
        NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
            Some(NSWindowDidExitFullScreenNotification),
            None,
            None,
            &on_exit,
        );
    }
}

/// Whether the desktop can show the tray icon, by the same rules as `canShowTrayIcon`
/// in `electron/tray-host.ts`, which explains them.
#[cfg(target_os = "linux")]
fn can_show_tray_icon() -> bool {
    const WATCHER: &str = "org.kde.StatusNotifierWatcher";
    let has = |name: &str, part: &str| {
        std::env::var(name).is_ok_and(|value| value.to_lowercase().contains(part))
    };
    let is_gnome = [
        "XDG_CURRENT_DESKTOP",
        "XDG_SESSION_DESKTOP",
        "DESKTOP_SESSION",
        "GNOME_SHELL_SESSION_MODE",
    ]
    .iter()
    .any(|name| has(name, "gnome") || has(name, "ubuntu"));
    let is_wayland = has("XDG_SESSION_TYPE", "wayland")
        || std::env::var_os("WAYLAND_DISPLAY").is_some_and(|value| !value.is_empty());
    if !is_gnome && !is_wayland {
        return true;
    }

    std::process::Command::new("gdbus")
        .args(["call", "--session", "--timeout=1"])
        .arg(format!("--dest={WATCHER}"))
        .arg("--object-path=/StatusNotifierWatcher")
        .arg("--method=org.freedesktop.DBus.Properties.Get")
        .args([WATCHER, "IsStatusNotifierHostRegistered"])
        .output()
        .map_or(true, |reply| {
            let error = String::from_utf8_lossy(&reply.stderr);
            !String::from_utf8_lossy(&reply.stdout).contains("<false>")
                && !error.contains("ServiceUnknown")
                && !error.contains("NameHasNoOwner")
        })
}

#[cfg(not(target_os = "linux"))]
fn can_show_tray_icon() -> bool {
    true
}

pub(crate) fn request_close(app: &AppHandle) {
    let state = app.state::<DesktopState>();
    let action = state.lifecycle().start_close();
    match action {
        CloseAction::Wait => (),
        CloseAction::Exit => app.exit(0),
        CloseAction::AskRenderer(request_id) => {
            if app.emit(CLOSE_REQUESTED, request_id).is_err() {
                state.lifecycle().finish_close(request_id, false);
                return;
            }

            // A stalled or reloaded renderer never grants permission to quit.
            let app = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(CLOSE_TIMEOUT);
                let expired = app
                    .state::<DesktopState>()
                    .lifecycle()
                    .take_close_request(request_id);
                if expired {
                    let _ = app.emit(CLOSE_EXPIRED, request_id);
                }
            });
        }
    }
}

fn add_task(app: &AppHandle) {
    let _ = show_main_window(app);
    let renderer_ready = {
        let state = app.state::<DesktopState>();
        let mut state = state.lifecycle();
        if !state.renderer_ready {
            state.pending_add_task = true;
        }
        state.renderer_ready
    };
    if renderer_ready {
        let _ = app.emit(ADD_TASK, ());
    }
}

pub(crate) fn create_tray(app: &AppHandle) -> tauri::Result<()> {
    let Some(icon) = app.default_window_icon() else {
        return Ok(());
    };
    let show = MenuItem::with_id(app, "show", "Show Ultra Tasks", true, None::<&str>)?;
    let add = MenuItem::with_id(app, "add", "Add task", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &add, &quit])?;

    TrayIconBuilder::with_id(TRAY)
        .icon(icon.clone())
        .tooltip("Ultra Tasks Tauri")
        .menu(&menu)
        // As in the Electron app: on Windows a click opens the window and a
        // right click opens the menu. Linux reports no clicks.
        .show_menu_on_left_click(!cfg!(windows))
        .on_tray_icon_event(|tray, event| {
            if cfg!(windows)
                && matches!(
                    event,
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    }
                )
            {
                let _ = show_main_window(tray.app_handle());
            }
        })
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => {
                let _ = show_main_window(app);
            }
            "add" => add_task(app),
            "quit" => request_close(app),
            _ => (),
        })
        .build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{CloseAction, Lifecycle};

    #[test]
    fn a_renderer_that_has_not_started_does_not_block_exit() {
        let mut state = Lifecycle::default();
        assert_eq!(state.start_close(), CloseAction::Exit);
        assert_eq!(state.start_close(), CloseAction::Wait);
    }

    #[test]
    fn close_requests_coalesce_and_require_the_matching_approval() {
        let mut state = Lifecycle {
            renderer_ready: true,
            ..Default::default()
        };
        assert_eq!(state.start_close(), CloseAction::AskRenderer(1));
        assert_eq!(state.start_close(), CloseAction::Wait);
        assert!(!state.finish_close(1, false));
        assert_eq!(state.start_close(), CloseAction::AskRenderer(2));
        assert!(!state.finish_close(1, true));
        assert_eq!(state.start_close(), CloseAction::Wait);
        assert!(state.finish_close(2, true));
        assert_eq!(state.start_close(), CloseAction::Wait);
    }

    #[test]
    fn close_expiry_cannot_cancel_or_approve_a_newer_request() {
        let mut state = Lifecycle {
            renderer_ready: true,
            ..Default::default()
        };
        assert_eq!(state.start_close(), CloseAction::AskRenderer(1));
        assert!(state.take_close_request(1));
        assert_eq!(state.start_close(), CloseAction::AskRenderer(2));
        assert!(!state.take_close_request(1));
        assert!(!state.finish_close(1, true));
        assert!(state.finish_close(2, true));
    }
}
