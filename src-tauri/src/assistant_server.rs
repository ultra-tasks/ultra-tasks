//! Opt-in MCP endpoint for AI assistants at http://127.0.0.1:3876/mcp.
//!
//! This side decides whether a request may run: Host, Origin, the switch, the
//! key and the size limits. The protocol and the tools are the TypeScript that
//! Electron uses, which runs in the renderer next to the task data.

use std::collections::HashMap;
use std::convert::Infallible;
use std::io;
use std::net::{Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use http_body_util::{BodyExt, Full, LengthLimitError, Limited};
use hyper::body::{Bytes, Incoming};
use hyper::header::{self, HeaderMap, HeaderName, HeaderValue};
use hyper::service::service_fn;
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::{TokioIo, TokioTimer};
use serde::Serialize;
use serde_json::json;
use tauri::async_runtime::{self, JoinHandle};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use tokio::task::JoinSet;
use tokio::time::timeout;

use crate::assistant_store::{Connection, Grant, Store};

const PORT: u16 = 3876;
const PATH: &str = "/mcp";
const ALLOWED_HOSTS: [&str; 4] = ["127.0.0.1:3876", "localhost:3876", "127.0.0.1", "localhost"];
const REQUEST: &str = "assistant:request";
const MAX_BODY_BYTES: usize = 64 * 1024;
const MAX_PENDING_REQUESTS: usize = 50;
const HEADER_TIMEOUT: Duration = Duration::from_secs(30);
const BODY_TIMEOUT: Duration = Duration::from_secs(30);
/// A backstop. The renderer applies the shorter limits of each tool itself.
const RENDERER_TIMEOUT: Duration = Duration::from_secs(180);

const UNAUTHORIZED: &str = "A valid assistant access key is required";
const SAVE_FAILED: &str = "Could not save the assistant access settings";

pub(crate) struct AssistantServer {
    inner: Mutex<Inner>,
    /// Held while the listener starts or stops, so that changes cannot overlap.
    listener_change: tokio::sync::Mutex<()>,
}

struct Inner {
    store: Store,
    last_used: HashMap<String, u64>,
    listener: Option<JoinHandle<()>>,
    listen_error: Option<&'static str>,
    renderer_ready: bool,
    pending: HashMap<u32, Pending>,
    last_request_id: u32,
}

struct Pending {
    connection: Arc<Connection>,
    reply: oneshot::Sender<Reply>,
}

struct Reply {
    status: StatusCode,
    body: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RendererRequest {
    request_id: u32,
    connection_id: String,
    grant: Grant,
    body: String,
    mcp_method: Option<String>,
    protocol_version: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AccessState {
    is_enabled: bool,
    connections: Vec<ConnectionState>,
    is_listening: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<&'static str>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ConnectionState {
    id: String,
    #[serde(flatten)]
    grant: Grant,
    #[serde(skip_serializing_if = "Option::is_none")]
    last_used_at: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct IssuedKey {
    credential: String,
    connection_id: String,
    state: AccessState,
}

impl AssistantServer {
    pub(crate) fn new(settings_path: PathBuf) -> Self {
        Self {
            inner: Mutex::new(Inner {
                store: Store::load(settings_path),
                last_used: HashMap::new(),
                listener: None,
                listen_error: None,
                renderer_ready: false,
                pending: HashMap::new(),
                last_request_id: 0,
            }),
            listener_change: tokio::sync::Mutex::default(),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().expect("assistant server lock poisoned")
    }

    /// A reloaded page cannot answer what the previous one was asked.
    pub(crate) fn renderer_loading(&self) {
        let mut inner = self.lock();
        inner.renderer_ready = false;
        inner.pending.clear();
    }

    fn state(&self) -> AccessState {
        let inner = self.lock();
        AccessState {
            is_enabled: inner.store.is_enabled(),
            connections: inner
                .store
                .connections()
                .iter()
                .map(|connection| ConnectionState {
                    id: connection.id.clone(),
                    grant: connection.grant.clone(),
                    last_used_at: inner.last_used.get(&connection.id).copied(),
                })
                .collect(),
            is_listening: inner.listener.is_some(),
            error: inner.listen_error,
        }
    }

    fn change<T>(&self, change: impl FnOnce(&mut Store) -> io::Result<T>) -> Result<T, String> {
        change(&mut self.lock().store).map_err(|error| match error.kind() {
            io::ErrorKind::NotFound => "Assistant connection not found".to_owned(),
            _ => SAVE_FAILED.to_owned(),
        })
    }

    fn issued(&self, connection_id: String, credential: String) -> IssuedKey {
        self.lock().last_used.remove(&connection_id);
        IssuedKey {
            credential,
            connection_id,
            state: self.state(),
        }
    }

    /// Starts or stops the listener to match the switch.
    async fn apply(app: &AppHandle) {
        let server = app.state::<Self>();
        let _change = server.listener_change.lock().await;
        let is_enabled = server.lock().store.is_enabled();
        let running = {
            let mut inner = server.lock();
            inner.listen_error = None;
            if is_enabled {
                if inner.listener.is_some() {
                    return;
                }
                None
            } else {
                inner.pending.clear();
                inner.listener.take()
            }
        };
        if let Some(running) = running {
            // Ending the task closes the port and every open connection.
            running.abort();
            let _ = running.await;
        }
        if !is_enabled {
            return;
        }
        match TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, PORT))).await {
            Ok(listener) => {
                let task = async_runtime::spawn(serve(app.clone(), listener));
                server.lock().listener = Some(task);
            }
            Err(error) => server.lock().listen_error = Some(listen_error(error.kind())),
        }
    }
}

fn listen_error(kind: io::ErrorKind) -> &'static str {
    match kind {
        io::ErrorKind::AddrInUse => "PORT_IN_USE",
        io::ErrorKind::PermissionDenied => "PERMISSION_DENIED",
        _ => "UNKNOWN",
    }
}

/// Starts the endpoint if the user left it on.
pub(crate) fn start(app: &AppHandle) {
    let app = app.clone();
    async_runtime::spawn(async move { AssistantServer::apply(&app).await });
}

#[tauri::command]
pub(crate) fn assistant_access_state(server: State<'_, AssistantServer>) -> AccessState {
    server.state()
}

#[tauri::command]
pub(crate) async fn assistant_access_set_enabled(
    app: AppHandle,
    is_enabled: bool,
) -> Result<AccessState, String> {
    let server = app.state::<AssistantServer>();
    server.change(|store| store.set_enabled(is_enabled))?;
    AssistantServer::apply(&app).await;
    Ok(server.state())
}

#[tauri::command]
pub(crate) fn assistant_access_create(
    server: State<'_, AssistantServer>,
    grant: Grant,
) -> Result<IssuedKey, String> {
    let (id, key) = server.change(|store| store.create(grant))?;
    Ok(server.issued(id, key))
}

#[tauri::command]
pub(crate) fn assistant_access_update(
    server: State<'_, AssistantServer>,
    id: String,
    grant: Grant,
) -> Result<AccessState, String> {
    server.change(|store| store.update(&id, grant))?;
    Ok(server.state())
}

#[tauri::command]
pub(crate) fn assistant_access_rotate(
    server: State<'_, AssistantServer>,
    id: String,
) -> Result<IssuedKey, String> {
    let key = server.change(|store| store.rotate(&id))?;
    Ok(server.issued(id, key))
}

#[tauri::command]
pub(crate) fn assistant_access_revoke(
    server: State<'_, AssistantServer>,
    id: String,
) -> Result<AccessState, String> {
    server.change(|store| store.revoke(&id))?;
    server.lock().last_used.remove(&id);
    Ok(server.state())
}

/// The renderer listens for requests from now on.
#[tauri::command]
pub(crate) fn assistant_bridge_ready(server: State<'_, AssistantServer>) {
    server.lock().renderer_ready = true;
}

/// Whether the grant a request started with still applies unchanged.
#[tauri::command]
pub(crate) fn assistant_request_allowed(
    server: State<'_, AssistantServer>,
    request_id: u32,
) -> bool {
    let inner = server.lock();
    inner
        .pending
        .get(&request_id)
        .is_some_and(|pending| inner.store.is_current(&pending.connection))
}

#[tauri::command]
pub(crate) fn assistant_respond(
    server: State<'_, AssistantServer>,
    request_id: u32,
    status: u16,
    body: Option<String>,
    is_use: bool,
) {
    let mut inner = server.lock();
    let Some(pending) = inner.pending.remove(&request_id) else {
        return;
    };
    if is_use && inner.store.is_current(&pending.connection) {
        inner
            .last_used
            .insert(pending.connection.id.clone(), now_millis());
    }
    let _ = pending.reply.send(Reply {
        status: StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
        body,
    });
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_millis() as u64)
}

async fn serve(app: AppHandle, listener: TcpListener) {
    // Dropped with this task, which closes the connections as well.
    let mut connections = JoinSet::new();
    loop {
        let Ok((stream, _)) = listener.accept().await else {
            // Typically out of file descriptors; give open requests time to end.
            tokio::time::sleep(Duration::from_millis(100)).await;
            continue;
        };
        while connections.try_join_next().is_some() {}
        let app = app.clone();
        connections.spawn(async move {
            let service = service_fn(move |request| {
                let app = app.clone();
                async move { Ok::<_, Infallible>(handle(&app, request).await) }
            });
            let _ = hyper::server::conn::http1::Builder::new()
                .timer(TokioTimer::new())
                .header_read_timeout(HEADER_TIMEOUT)
                .serve_connection(TokioIo::new(stream), service)
                .await;
        });
    }
}

type HttpResponse = Response<Full<Bytes>>;

fn respond(status: StatusCode, body: Option<String>) -> HttpResponse {
    let has_body = body.is_some();
    let mut response = Response::new(Full::from(body.unwrap_or_default()));
    *response.status_mut() = status;
    if has_body {
        response.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/json; charset=utf-8"),
        );
    }
    response
}

fn refuse(status: StatusCode, message: &str) -> HttpResponse {
    let body = json!({
        "jsonrpc": "2.0",
        "id": null,
        "error": { "code": -32600, "message": message },
    });
    respond(status, Some(body.to_string()))
}

fn refuse_with(
    status: StatusCode,
    message: &str,
    name: HeaderName,
    value: &'static str,
) -> HttpResponse {
    let mut response = refuse(status, message);
    response
        .headers_mut()
        .insert(name, HeaderValue::from_static(value));
    response
}

fn unauthorized() -> HttpResponse {
    refuse_with(
        StatusCode::UNAUTHORIZED,
        UNAUTHORIZED,
        header::WWW_AUTHENTICATE,
        "Bearer",
    )
}

/// Refuses what no assistant sends before anything else answers, so that a web
/// page cannot even learn whether access is switched on.
fn refuse_untrusted_source(headers: &HeaderMap) -> Option<HttpResponse> {
    let host = headers
        .get(header::HOST)
        .and_then(|host| host.to_str().ok());
    if !host.is_some_and(|host| ALLOWED_HOSTS.contains(&host)) {
        return Some(refuse(StatusCode::FORBIDDEN, "Invalid Host header"));
    }
    if headers.contains_key(header::ORIGIN) {
        return Some(refuse(
            StatusCode::FORBIDDEN,
            "Requests from web origins are not allowed",
        ));
    }
    None
}

fn bearer_key(headers: &HeaderMap) -> Option<&str> {
    let value = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let (scheme, key) = value.split_once(' ')?;
    let key = key.trim_start_matches(' ');
    (scheme.eq_ignore_ascii_case("bearer") && !key.is_empty()).then_some(key)
}

fn text_header(headers: &HeaderMap, name: &str) -> Option<String> {
    headers
        .get(name)
        .map(|value| String::from_utf8_lossy(value.as_bytes()).into_owned())
}

/// Forgets a request whose client went away or whose answer never came.
struct PendingGuard<'a> {
    server: &'a AssistantServer,
    request_id: u32,
}

impl Drop for PendingGuard<'_> {
    fn drop(&mut self) {
        self.server.lock().pending.remove(&self.request_id);
    }
}

async fn handle(app: &AppHandle, request: Request<Incoming>) -> HttpResponse {
    let (parts, body) = request.into_parts();
    let headers = &parts.headers;
    if let Some(refusal) = refuse_untrusted_source(headers) {
        return refusal;
    }
    if parts.uri.path() != PATH {
        return refuse(StatusCode::NOT_FOUND, "Not found");
    }
    let server = app.state::<AssistantServer>();
    if !server.lock().store.is_enabled() {
        return refuse(
            StatusCode::SERVICE_UNAVAILABLE,
            "Assistant access is disabled",
        );
    }
    if parts.method != Method::POST {
        return refuse_with(
            StatusCode::METHOD_NOT_ALLOWED,
            "Method not allowed",
            header::ALLOW,
            "POST",
        );
    }
    let Some(key) = bearer_key(headers) else {
        return unauthorized();
    };
    if server.lock().store.authenticate(key).is_none() {
        return unauthorized();
    }

    let body = match timeout(BODY_TIMEOUT, Limited::new(body, MAX_BODY_BYTES).collect()).await {
        Ok(Ok(body)) => body.to_bytes(),
        Ok(Err(error)) if error.is::<LengthLimitError>() => {
            return refuse(StatusCode::PAYLOAD_TOO_LARGE, "Request body too large");
        }
        Ok(Err(_)) => return refuse(StatusCode::BAD_REQUEST, "Could not read the request"),
        Err(_) => return refuse(StatusCode::REQUEST_TIMEOUT, "The request took too long"),
    };

    let (request_id, reply) = {
        let mut inner = server.lock();
        // Checked again now that the body is in: a key that was replaced or
        // switched off while it arrived must not run.
        let Some(connection) = inner.store.authenticate(key) else {
            return unauthorized();
        };
        if inner.pending.len() >= MAX_PENDING_REQUESTS {
            return refuse(
                StatusCode::TOO_MANY_REQUESTS,
                "Too many concurrent requests",
            );
        }
        if !inner.renderer_ready {
            return refuse(
                StatusCode::SERVICE_UNAVAILABLE,
                "Ultra Tasks is still loading. Retry in a few seconds.",
            );
        }
        inner.last_request_id = inner.last_request_id.wrapping_add(1);
        let request_id = inner.last_request_id;
        let payload = RendererRequest {
            request_id,
            connection_id: connection.id.clone(),
            grant: connection.grant.clone(),
            body: String::from_utf8_lossy(&body).into_owned(),
            mcp_method: text_header(headers, "mcp-method"),
            protocol_version: text_header(headers, "mcp-protocol-version"),
        };
        let (sender, receiver) = oneshot::channel();
        inner.pending.insert(
            request_id,
            Pending {
                connection,
                reply: sender,
            },
        );
        drop(inner);
        if app.emit(REQUEST, payload).is_err() {
            server.lock().pending.remove(&request_id);
            return refuse(StatusCode::INTERNAL_SERVER_ERROR, "Internal error");
        }
        (request_id, receiver)
    };
    let _guard = PendingGuard {
        server: &server,
        request_id,
    };
    match timeout(RENDERER_TIMEOUT, reply).await {
        Ok(Ok(reply)) => respond(reply.status, reply.body),
        Ok(Err(_)) => refuse(
            StatusCode::SERVICE_UNAVAILABLE,
            "Ultra Tasks reloaded. Check whether a change was saved before retrying.",
        ),
        Err(_) => refuse(
            StatusCode::GATEWAY_TIMEOUT,
            "Ultra Tasks did not respond in time.",
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn headers(entries: &[(&'static str, &str)]) -> HeaderMap {
        entries
            .iter()
            .map(|(name, value)| {
                (
                    HeaderName::from_static(name),
                    HeaderValue::from_str(value).unwrap(),
                )
            })
            .collect()
    }

    #[test]
    fn only_local_names_without_an_origin_are_trusted() {
        for host in ALLOWED_HOSTS {
            assert!(refuse_untrusted_source(&headers(&[("host", host)])).is_none());
        }
        for untrusted in [
            headers(&[]),
            headers(&[("host", "attacker.example:3876")]),
            headers(&[("host", "127.0.0.1:3877")]),
            headers(&[("host", "localhost.attacker.example")]),
            headers(&[("host", "localhost"), ("origin", "https://example.com")]),
            headers(&[("host", "localhost"), ("origin", "http://localhost")]),
            headers(&[("host", "localhost"), ("origin", "null")]),
        ] {
            let refusal = refuse_untrusted_source(&untrusted).unwrap();
            assert_eq!(refusal.status(), StatusCode::FORBIDDEN, "{untrusted:?}");
        }
    }

    #[test]
    fn a_key_needs_the_bearer_scheme() {
        for value in ["Bearer key", "bearer key", "BEARER   key"] {
            assert_eq!(
                bearer_key(&headers(&[("authorization", value)])),
                Some("key")
            );
        }
        for value in ["key", "Bearer", "Bearer ", "Basic key", "Bearerkey"] {
            assert_eq!(bearer_key(&headers(&[("authorization", value)])), None);
        }
        assert_eq!(bearer_key(&headers(&[])), None);
    }
}
