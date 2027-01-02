//! Receives the answer of a browser sign-in on a local address. Providers such as Google refuse
//! to sign in inside an app window, and send the browser to `http://127.0.0.1:<port>` instead.

use std::io::{ErrorKind, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Url};

use crate::desktop::show_main_window;

const CALLBACK: &str = "plugin-oauth:callback";
/// The renderer gives up after the same time.
const LIFETIME: Duration = Duration::from_secs(5 * 60);
const LOWEST_PORT: u16 = 1024;
const LONGEST_REQUEST: usize = 16 * 1024;
const PAGE: &str = r#"<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Ultra Tasks</title>
<style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;
justify-content:center;height:100vh;margin:0;background:#f5f5f5}
.card{text-align:center;padding:2rem;background:#fff;border-radius:8px;
box-shadow:0 2px 8px rgba(0,0,0,.1)}</style></head>
<body><div class="card"><h2>Authentication complete</h2>
<p>You can close this tab and return to Ultra Tasks.</p></div></body></html>"#;

/// Counts the sign-ins, so that a new one ends the wait for the one before.
#[derive(Default)]
pub(crate) struct OAuthCallback(Arc<AtomicU64>);

/// The renderer compares `state` with the sign-in it started.
#[derive(Clone, Debug, PartialEq, Serialize)]
struct Answer {
    code: Option<String>,
    error: Option<String>,
    state: Option<String>,
}

impl Answer {
    /// Browsers also ask for other things here, such as an icon.
    fn from_request(request: &str) -> Option<Self> {
        let target = request.strip_prefix("GET ")?.split(' ').next()?;
        let url = Url::parse("http://127.0.0.1").ok()?.join(target).ok()?;
        let find = |name: &str| {
            url.query_pairs()
                .find(|(key, _)| key == name)
                .map(|(_, value)| value.into_owned())
        };
        let answer = Self {
            code: find("code"),
            error: find("error"),
            state: find("state"),
        };
        (answer.code.is_some() || answer.error.is_some()).then_some(answer)
    }
}

fn serve(mut stream: TcpStream) -> std::io::Result<Option<Answer>> {
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(Duration::from_secs(2)))?;
    stream.set_write_timeout(Some(Duration::from_secs(2)))?;
    let mut request = Vec::new();
    let mut chunk = [0; 2048];
    while !request.windows(4).any(|end| end == b"\r\n\r\n") {
        let length = stream.read(&mut chunk)?;
        if length == 0 || request.len() + length > LONGEST_REQUEST {
            return Ok(None);
        }
        request.extend_from_slice(&chunk[..length]);
    }
    let answer = Answer::from_request(&String::from_utf8_lossy(&request));
    let (status, page) = match answer {
        Some(_) => ("200 OK", PAGE),
        None => ("404 Not Found", ""),
    };
    // The answer counts even if the browser is gone before it has the page.
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{page}",
        page.len()
    );
    Ok(answer)
}

/// The first real answer, or nothing once another sign-in has started or the time is over.
fn wait(
    listener: &TcpListener,
    lifetime: Duration,
    is_current: impl Fn() -> bool,
) -> Option<Answer> {
    let end = Instant::now() + lifetime;
    while is_current() && Instant::now() < end {
        match listener.accept() {
            Ok((stream, _)) => {
                if let Ok(Some(answer)) = serve(stream) {
                    return Some(answer);
                }
            }
            Err(error) if error.kind() == ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(_) => return None,
        }
    }
    None
}

/// Starts to listen and returns the port. Some providers only accept a port registered with them.
#[tauri::command]
pub(crate) async fn prepare_plugin_oauth(
    app: AppHandle,
    callback: tauri::State<'_, OAuthCallback>,
    port: Option<u16>,
) -> Result<u16, String> {
    if port.is_some_and(|port| port < LOWEST_PORT) {
        return Err("Invalid OAuth loopback port".into());
    }
    let sign_ins = callback.0.clone();
    let sign_in = sign_ins.fetch_add(1, Ordering::SeqCst) + 1;
    let bind = move || {
        let end = Instant::now() + Duration::from_millis(500);
        loop {
            // An earlier sign-in may still be letting go of the same port.
            match TcpListener::bind((Ipv4Addr::LOCALHOST, port.unwrap_or(0))) {
                Err(error) if error.kind() == ErrorKind::AddrInUse && Instant::now() < end => {
                    std::thread::sleep(Duration::from_millis(50));
                }
                result => return result,
            }
        }
    };
    let listener = tauri::async_runtime::spawn_blocking(bind)
        .await
        .map_err(|_| "Could not start the OAuth callback".to_owned())?
        .map_err(|error| match error.kind() {
            ErrorKind::AddrInUse => {
                "The OAuth loopback port is already in use. Close the app using it and try again."
                    .to_owned()
            }
            _ => "Could not start the OAuth callback".to_owned(),
        })?;
    let failed = |_| "Could not start the OAuth callback".to_owned();
    listener.set_nonblocking(true).map_err(failed)?;
    let port = listener.local_addr().map_err(failed)?.port();
    std::thread::spawn(move || {
        let is_current = || sign_ins.load(Ordering::SeqCst) == sign_in;
        if let Some(answer) = wait(&listener, LIFETIME, is_current) {
            let _ = app.emit(CALLBACK, answer);
            let _ = show_main_window(&app);
        }
    });
    Ok(port)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn listen() -> (TcpListener, u16) {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        (listener, port)
    }

    fn get(port: u16, target: &str) -> String {
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        write!(stream, "GET {target} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        answer
    }

    #[test]
    fn waits_for_the_answer_and_ignores_other_requests() {
        let (listener, port) = listen();
        let browser = std::thread::spawn(move || {
            (
                get(port, "/favicon.ico"),
                get(port, "/?state=a%2Fb&code=4%2F0A"),
            )
        });

        let answer = wait(&listener, Duration::from_secs(10), || true);

        assert_eq!(
            answer,
            Some(Answer {
                code: Some("4/0A".into()),
                error: None,
                state: Some("a/b".into()),
            })
        );
        let (icon, page) = browser.join().unwrap();
        assert!(icon.starts_with("HTTP/1.1 404"));
        assert!(page.contains("Authentication complete"));
    }

    #[test]
    fn reports_a_refusal() {
        let answer =
            Answer::from_request("GET /cb?error=access_denied&state=s HTTP/1.1\r\n\r\n").unwrap();

        assert_eq!(answer.error.as_deref(), Some("access_denied"));
        assert_eq!(answer.code, None);
    }

    #[test]
    fn stops_when_another_sign_in_starts_or_the_time_is_over() {
        let (listener, _) = listen();

        assert_eq!(wait(&listener, Duration::from_secs(60), || false), None);
        assert_eq!(wait(&listener, Duration::from_millis(10), || true), None);
    }
}
