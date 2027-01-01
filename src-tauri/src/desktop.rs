use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, State, Theme, WebviewWindow};

pub(crate) const MAIN_WINDOW: &str = "main";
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

    TrayIconBuilder::with_id("ultra-tasks")
        .icon(icon.clone())
        .tooltip("Ultra Tasks Tauri")
        .menu(&menu)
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
