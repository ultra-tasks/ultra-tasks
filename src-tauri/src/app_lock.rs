//! Asks the operating system to confirm the person in front of the computer. The
//! renderer owns the lock itself; nothing here reads or protects stored data.

use std::fs;
use std::io;
use std::path::Path;

use serde::Serialize;
use tauri::async_runtime;
use tauri::{AppHandle, Manager, WebviewWindow};

const ENABLED_FILE: &str = "app-lock-enabled";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)] // Each platform uses its own part.
pub(crate) enum LockMethod {
    TouchId,
    WindowsHello,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LockSupport {
    method: LockMethod,
    is_ready: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)] // Each platform uses its own part.
pub(crate) enum LockResult {
    Verified,
    Canceled,
    Unavailable,
    Error,
}

/// The local and the account profile keep separate web data, but the lock belongs to the
/// computer. So the setting is a file next to both, whichever of them is open.
#[tauri::command]
pub(crate) fn app_lock_is_enabled(app: AppHandle) -> tauri::Result<bool> {
    Ok(app
        .path()
        .app_local_data_dir()?
        .join(ENABLED_FILE)
        .try_exists()?)
}

#[tauri::command]
pub(crate) fn app_lock_set_enabled(app: AppHandle, is_enabled: bool) -> tauri::Result<()> {
    Ok(save_enabled(&app.path().app_local_data_dir()?, is_enabled)?)
}

fn save_enabled(root: &Path, is_enabled: bool) -> io::Result<()> {
    let file = root.join(ENABLED_FILE);
    if is_enabled {
        fs::create_dir_all(root)?;
        return fs::write(file, []);
    }
    match fs::remove_file(file) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

#[tauri::command]
pub(crate) fn app_lock_is_window_hidden(window: WebviewWindow) -> tauri::Result<bool> {
    Ok(!window.is_visible()? || window.is_minimized()?)
}

#[tauri::command]
pub(crate) async fn app_lock_support() -> Option<LockSupport> {
    async_runtime::spawn_blocking(platform::support)
        .await
        .ok()
        .flatten()
}

#[tauri::command]
pub(crate) async fn app_lock_verify(window: WebviewWindow, reason: String) -> LockResult {
    if reason.is_empty() {
        return LockResult::Error;
    }
    async_runtime::spawn_blocking(move || platform::verify(&window, &reason))
        .await
        .unwrap_or(LockResult::Error)
}

#[cfg(target_os = "macos")]
mod platform {
    use std::sync::mpsc;

    use block2::RcBlock;
    use objc2::runtime::Bool;
    use objc2_foundation::{NSError, NSString};
    use objc2_local_authentication::{LABiometryType, LAContext, LAError, LAPolicy};
    use tauri::WebviewWindow;

    use super::{LockMethod, LockResult, LockSupport};

    pub(super) fn support() -> Option<LockSupport> {
        let context = unsafe { LAContext::new() };
        let is_ready = unsafe {
            context
                .canEvaluatePolicy_error(LAPolicy::DeviceOwnerAuthenticationWithBiometrics)
                .is_ok()
                && context.biometryType() == LABiometryType::TouchID
        };
        Some(LockSupport {
            method: LockMethod::TouchId,
            is_ready,
        })
    }

    /// Touch ID, with the Mac's password as the way in when it does not work.
    pub(super) fn verify(_window: &WebviewWindow, reason: &str) -> LockResult {
        let (sender, receiver) = mpsc::channel();
        let reply = RcBlock::new(move |success: Bool, error: *mut NSError| {
            let code = unsafe { error.as_ref() }.map(|error| error.code());
            let _ = sender.send(to_result(success.as_bool(), code));
        });
        let context = unsafe { LAContext::new() };
        unsafe {
            context.evaluatePolicy_localizedReason_reply(
                LAPolicy::DeviceOwnerAuthentication,
                &NSString::from_str(reason),
                &reply,
            );
        }
        receiver.recv().unwrap_or(LockResult::Error)
    }

    pub(super) fn to_result(success: bool, code: Option<isize>) -> LockResult {
        if success {
            return LockResult::Verified;
        }
        match code.map(LAError) {
            Some(LAError::PasscodeNotSet) => LockResult::Unavailable,
            Some(
                LAError::AuthenticationFailed
                | LAError::UserCancel
                | LAError::UserFallback
                | LAError::SystemCancel
                | LAError::AppCancel
                | LAError::BiometryLockout,
            ) => LockResult::Canceled,
            _ => LockResult::Error,
        }
    }
}

#[cfg(windows)]
mod platform {
    use tauri::WebviewWindow;
    use windows::core::{factory, HSTRING};
    use windows::Security::Credentials::UI::{
        UserConsentVerificationResult, UserConsentVerifier, UserConsentVerifierAvailability,
    };
    use windows::Win32::System::WinRT::IUserConsentVerifierInterop;
    use windows_future::IAsyncOperation;

    use super::{LockMethod, LockResult, LockSupport};

    pub(super) fn support() -> Option<LockSupport> {
        let availability =
            UserConsentVerifier::CheckAvailabilityAsync().and_then(|operation| operation.join());
        Some(LockSupport {
            method: LockMethod::WindowsHello,
            is_ready: matches!(
                availability,
                Ok(UserConsentVerifierAvailability::Available
                    | UserConsentVerifierAvailability::DeviceBusy)
            ),
        })
    }

    /// The plain request belongs to no window and can open behind the app.
    pub(super) fn verify(window: &WebviewWindow, reason: &str) -> LockResult {
        let Ok(handle) = window.hwnd() else {
            return LockResult::Error;
        };
        let request = || -> windows::core::Result<UserConsentVerificationResult> {
            let interop = factory::<UserConsentVerifier, IUserConsentVerifierInterop>()?;
            let operation: IAsyncOperation<UserConsentVerificationResult> = unsafe {
                interop.RequestVerificationForWindowAsync(handle, &HSTRING::from(reason))?
            };
            operation.join()
        };
        request().map_or(LockResult::Error, to_result)
    }

    pub(super) fn to_result(result: UserConsentVerificationResult) -> LockResult {
        match result {
            UserConsentVerificationResult::Verified => LockResult::Verified,
            UserConsentVerificationResult::DeviceNotPresent
            | UserConsentVerificationResult::NotConfiguredForUser
            | UserConsentVerificationResult::DisabledByPolicy => LockResult::Unavailable,
            _ => LockResult::Canceled,
        }
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use tauri::WebviewWindow;

    use super::{LockResult, LockSupport};

    pub(super) fn support() -> Option<LockSupport> {
        None
    }

    pub(super) fn verify(_window: &WebviewWindow, _reason: &str) -> LockResult {
        LockResult::Unavailable
    }
}

#[cfg(test)]
mod tests {
    use super::{platform, save_enabled, LockResult, ENABLED_FILE};

    #[test]
    fn the_setting_can_be_saved_and_removed_repeatedly() {
        let root = tempfile::tempdir().unwrap();
        let data = root.path().join("not-created-yet");
        let is_enabled = || data.join(ENABLED_FILE).exists();
        save_enabled(&data, false).unwrap();
        assert!(!is_enabled());
        save_enabled(&data, true).unwrap();
        save_enabled(&data, true).unwrap();
        assert!(is_enabled());
        save_enabled(&data, false).unwrap();
        save_enabled(&data, false).unwrap();
        assert!(!is_enabled());
    }

    /// Runs the real query, which never opens a prompt.
    #[test]
    fn asking_for_support_answers_without_a_prompt() {
        assert_eq!(platform::support().is_some(), !cfg!(target_os = "linux"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn only_a_mac_without_a_password_counts_as_unavailable() {
        assert_eq!(platform::to_result(true, None), LockResult::Verified);
        assert_eq!(
            platform::to_result(false, Some(-5)),
            LockResult::Unavailable
        );
        for canceled in [-1, -2, -3, -4, -8, -9] {
            assert_eq!(
                platform::to_result(false, Some(canceled)),
                LockResult::Canceled
            );
        }
        assert_eq!(platform::to_result(false, Some(-1004)), LockResult::Error);
        assert_eq!(platform::to_result(false, None), LockResult::Error);
    }

    #[cfg(windows)]
    #[test]
    fn only_a_pc_without_windows_hello_counts_as_unavailable() {
        use windows::Security::Credentials::UI::UserConsentVerificationResult as Answer;
        assert_eq!(platform::to_result(Answer::Verified), LockResult::Verified);
        for missing in [
            Answer::DeviceNotPresent,
            Answer::NotConfiguredForUser,
            Answer::DisabledByPolicy,
        ] {
            assert_eq!(platform::to_result(missing), LockResult::Unavailable);
        }
        for canceled in [
            Answer::DeviceBusy,
            Answer::RetriesExhausted,
            Answer::Canceled,
        ] {
            assert_eq!(platform::to_result(canceled), LockResult::Canceled);
        }
    }

    #[test]
    fn answers_use_the_names_the_renderer_knows() {
        assert_eq!(
            serde_json::to_string(&LockResult::Unavailable).unwrap(),
            "\"unavailable\""
        );
    }
}
