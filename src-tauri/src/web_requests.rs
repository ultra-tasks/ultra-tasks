//! Requests to services that do not accept them from a web page: calendars, issue trackers and
//! sync servers. They carry only what the renderer puts in, never cookies or a saved login.
//!
//! A page can already send data to any public server, so those need no permission. This computer
//! and the local network are different: there, a request could reach a router or another app. The
//! person therefore allows each local server once, in a native dialog that the page cannot answer.

use std::collections::{HashMap, HashSet};
use std::error::Error;
use std::fs;
use std::future::Future;
use std::io::{self, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::{redirect, Client, Method, StatusCode, Url};
use rfd::{AsyncMessageDialog, MessageButtons, MessageDialogResult, MessageLevel};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{async_runtime, State, WebviewWindow};
use tokio::sync::Mutex as AsyncMutex;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
/// How long a server may stay silent. Callers set shorter limits of their own.
const READ_TIMEOUT: Duration = Duration::from_secs(120);
const MAX_REDIRECTS: usize = 10;
/// Marks a WebDAV upload, as in `electron/main-window.ts`: the connection may not be reused to
/// read the file back (#9985).
const WEBDAV_UPLOAD_HEADER: &str = "x-superproductivity-webdav-upload";
/// What a web page cannot set either, and what describes the connection rather than the request.
const DROPPED_HEADERS: [&str; 9] = [
    "connection",
    "content-length",
    "cookie",
    "host",
    "origin",
    "referer",
    "te",
    "transfer-encoding",
    "upgrade",
];
/// What still goes along when a server redirects to another one.
const PUBLIC_HEADERS: [&str; 3] = ["accept", "cache-control", "content-type"];

const INVALID: &str = "invalid";
const FAILED: &str = "failed";
const REDIRECTED: &str = "redirected";
const LOCAL_DENIED: &str = "local-server-denied";

#[derive(Clone, Copy, PartialEq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
enum Redirects {
    Follow,
    Error,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct RequestHead {
    method: String,
    url: String,
    headers: Vec<(String, String)>,
    redirect: Redirects,
    #[serde(default)]
    allow_self_signed: bool,
}

#[derive(Debug, serde::Serialize)]
struct ResponseHead {
    status: u16,
    url: String,
    redirected: bool,
    headers: Vec<(String, String)>,
}

pub(crate) struct WebRequests {
    client: Client,
    /// For a server whose certificate the person chose to accept.
    unverified_client: Client,
    targets: Targets,
    local_servers: LocalServers,
}

impl WebRequests {
    pub(crate) fn new(local_servers: PathBuf, version: &str) -> reqwest::Result<Self> {
        let targets = Targets::default();
        let build = |accept_invalid_certificates| {
            Client::builder()
                .user_agent(format!("UltraTasks/{version}"))
                .connect_timeout(CONNECT_TIMEOUT)
                .read_timeout(READ_TIMEOUT)
                .redirect(redirect::Policy::none())
                .dns_resolver(targets.clone())
                .tls_danger_accept_invalid_certs(accept_invalid_certificates)
                .build()
        };
        Ok(Self {
            client: build(false)?,
            unverified_client: build(true)?,
            targets: targets.clone(),
            local_servers: LocalServers::new(local_servers),
        })
    }

    async fn send(
        &self,
        head: RequestHead,
        body: Vec<u8>,
        person: &impl Person,
    ) -> Result<(ResponseHead, Vec<u8>), &'static str> {
        let client = if head.allow_self_signed {
            &self.unverified_client
        } else {
            &self.client
        };
        let mut method = Method::from_bytes(head.method.as_bytes()).map_err(|_| INVALID)?;
        let mut url = web_url(&head.url)?;
        let mut headers = request_headers(head.headers)?;
        let mut body = (!body.is_empty()).then_some(body);

        for redirects in 0..=MAX_REDIRECTS {
            self.check_target(&url, person).await?;
            let mut request = client
                .request(method.clone(), url.clone())
                .headers(headers.clone());
            if let Some(body) = &body {
                request = request.body(body.clone());
            }
            let response = request.send().await.map_err(|_| FAILED)?;
            let Some(next) = redirect_target(&url, &response) else {
                let head = ResponseHead {
                    status: response.status().as_u16(),
                    url: url.to_string(),
                    redirected: redirects > 0,
                    headers: response_headers(response.headers()),
                };
                let body = response.bytes().await.map_err(|_| FAILED)?;
                return Ok((head, body.into()));
            };
            if head.redirect == Redirects::Error {
                return Err(REDIRECTED);
            }
            let next = next?;
            if drops_body(&method, response.status()) {
                method = Method::GET;
                body = None;
                headers.remove("content-type");
            }
            if !keeps_credentials(&url, &next) {
                // The body can hold a password or token too.
                if body.is_some() {
                    return Err(REDIRECTED);
                }
                headers = public_headers(&headers);
            }
            url = next;
        }
        Err(REDIRECTED)
    }

    /// Looks the server up, and asks before the first request to a local one.
    async fn check_target(&self, url: &Url, person: &impl Person) -> Result<(), &'static str> {
        let host = url.host_str().ok_or(INVALID)?;
        let port = url.port_or_known_default().ok_or(INVALID)?;
        // `Url` writes an IPv6 address in brackets, which a lookup does not accept.
        let name = host.trim_start_matches('[').trim_end_matches(']');
        // Nothing found can also mean that only the system's proxy can look the name up.
        let addresses: Vec<_> = tokio::net::lookup_host((name, port))
            .await
            .map(Iterator::collect)
            .unwrap_or_default();
        if addresses.iter().any(|address| is_local(address.ip()))
            && !self
                .local_servers
                .allow(&format!("{host}:{port}"), person)
                .await
        {
            return Err(LOCAL_DENIED);
        }
        self.targets.set(name, addresses);
        Ok(())
    }
}

/// The addresses that were checked for each server. The client connects to exactly those, so a
/// name cannot point to another computer between the check and the request.
#[derive(Clone, Default)]
struct Targets(Arc<Mutex<HashMap<String, Vec<SocketAddr>>>>);

impl Targets {
    fn set(&self, name: &str, addresses: Vec<SocketAddr>) {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(name.to_owned(), addresses);
    }
}

impl Resolve for Targets {
    fn resolve(&self, name: Name) -> Resolving {
        let checked = self
            .0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(name.as_str())
            .cloned();
        Box::pin(async move {
            let addresses = match checked {
                Some(addresses) if addresses.is_empty() => {
                    return Err(Box::<dyn Error + Send + Sync>::from("Unknown server"));
                }
                Some(addresses) => addresses,
                // Not a target, so it is the proxy from the system's settings.
                None => tokio::net::lookup_host((name.as_str(), 0)).await?.collect(),
            };
            Ok(Box::new(addresses.into_iter()) as Addrs)
        })
    }
}

/// Whoever decides about a local server.
trait Person: Sync {
    fn allows(&self, server: &str) -> impl Future<Output = bool> + Send;
}

/// The local servers this profile may reach, as `host:port`.
struct LocalServers {
    file: PathBuf,
    answers: AsyncMutex<Answers>,
}

struct Answers {
    allowed: HashSet<String>,
    /// Until the app restarts: a calendar would otherwise ask again at every refresh.
    denied: HashSet<String>,
}

impl LocalServers {
    fn new(file: PathBuf) -> Self {
        let allowed = fs::read(&file)
            .ok()
            .and_then(|data| serde_json::from_slice(&data).ok())
            .unwrap_or_default();
        Self {
            file,
            answers: AsyncMutex::new(Answers {
                allowed,
                denied: HashSet::new(),
            }),
        }
    }

    /// Holds the lock while it asks, so two requests never ask about the same server.
    async fn allow(&self, server: &str, person: &impl Person) -> bool {
        let mut answers = self.answers.lock().await;
        if answers.allowed.contains(server) {
            return true;
        }
        if answers.denied.contains(server) {
            return false;
        }
        if !person.allows(server).await {
            answers.denied.insert(server.to_owned());
            return false;
        }
        answers.allowed.insert(server.to_owned());
        if self.save(&answers.allowed).is_err() {
            eprintln!("Could not remember the allowed local server");
        }
        true
    }

    fn save(&self, allowed: &HashSet<String>) -> io::Result<()> {
        let directory = self.file.parent().ok_or(io::ErrorKind::NotFound)?;
        fs::create_dir_all(directory)?;
        let mut file = tempfile::NamedTempFile::new_in(directory)?;
        file.write_all(&serde_json::to_vec(allowed)?)?;
        file.as_file().sync_all()?;
        file.persist(&self.file)?;
        Ok(())
    }
}

fn is_local(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(ip) => is_local_v4(ip),
        IpAddr::V6(ip) => match ip.to_ipv4_mapped() {
            Some(ip) => is_local_v4(ip),
            None => {
                ip.is_loopback()
                    || ip.is_unspecified()
                    || ip.is_multicast()
                    || ip.is_unique_local()
                    || ip.is_unicast_link_local()
            }
        },
    }
}

fn is_local_v4(ip: Ipv4Addr) -> bool {
    let [first, second, ..] = ip.octets();
    ip.is_loopback()
        || ip.is_private()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_multicast()
        || first == 0
        // Shared address space, which private networks such as Tailscale use.
        || (first == 100 && (64..128).contains(&second))
}

fn web_url(input: &str) -> Result<Url, &'static str> {
    Url::parse(input)
        .ok()
        .filter(|url| matches!(url.scheme(), "http" | "https") && url.has_host())
        .ok_or(INVALID)
}

fn request_headers(headers: Vec<(String, String)>) -> Result<HeaderMap, &'static str> {
    let mut result = HeaderMap::new();
    for (name, value) in headers {
        let name = HeaderName::try_from(name).map_err(|_| INVALID)?;
        if name == WEBDAV_UPLOAD_HEADER {
            result.insert("connection", HeaderValue::from_static("close"));
        } else if !DROPPED_HEADERS.contains(&name.as_str()) {
            result.append(name, HeaderValue::try_from(value).map_err(|_| INVALID)?);
        }
    }
    Ok(result)
}

fn public_headers(headers: &HeaderMap) -> HeaderMap {
    headers
        .iter()
        .filter(|(name, _)| PUBLIC_HEADERS.contains(&name.as_str()))
        .map(|(name, value)| (name.clone(), value.clone()))
        .collect()
}

fn response_headers(headers: &HeaderMap) -> Vec<(String, String)> {
    headers
        .iter()
        // A page never sees cookies, and nothing here would send them back.
        .filter(|(name, _)| *name != "set-cookie")
        .map(|(name, value)| {
            // One character per byte, like a browser.
            let value = value.as_bytes().iter().copied().map(char::from).collect();
            (name.to_string(), value)
        })
        .collect()
}

fn redirect_target(url: &Url, response: &reqwest::Response) -> Option<Result<Url, &'static str>> {
    if !matches!(response.status().as_u16(), 301 | 302 | 303 | 307 | 308) {
        return None;
    }
    let location = response.headers().get("location")?;
    Some(
        location
            .to_str()
            .ok()
            .and_then(|location| url.join(location).ok())
            .ok_or(INVALID)
            .and_then(|next| web_url(next.as_str())),
    )
}

/// As browsers do it: the next request only asks for the result.
fn drops_body(method: &Method, status: StatusCode) -> bool {
    match status {
        StatusCode::MOVED_PERMANENTLY | StatusCode::FOUND => method == Method::POST,
        StatusCode::SEE_OTHER => !matches!(*method, Method::GET | Method::HEAD),
        _ => false,
    }
}

/// The same server, or the same name moving from HTTP to HTTPS.
fn keeps_credentials(from: &Url, to: &Url) -> bool {
    from.origin() == to.origin()
        || (from.scheme() == "http" && to.scheme() == "https" && from.host() == to.host())
}

/// Both directions use one block of bytes: the length of the JSON head, the head, the body.
fn split_frame(frame: &[u8]) -> Option<(RequestHead, Vec<u8>)> {
    let (length, rest) = frame.split_first_chunk()?;
    let (head, body) = rest.split_at_checked(u32::from_le_bytes(*length) as usize)?;
    Some((serde_json::from_slice(head).ok()?, body.to_vec()))
}

fn join_frame(head: &ResponseHead, body: &[u8]) -> Option<Vec<u8>> {
    let head = serde_json::to_vec(head).ok()?;
    let length = u32::try_from(head.len()).ok()?;
    Some([&length.to_le_bytes(), head.as_slice(), body].concat())
}

impl Person for WebviewWindow {
    async fn allows(&self, server: &str) -> bool {
        const ALLOW: &str = "Allow";
        let (sender, mut receiver) = async_runtime::channel(1);
        let parent = self.clone();
        let description = format!(
            "{server} is on this computer or your local network. \
         Allow this if you set the server up in Ultra Tasks, for example for a calendar, \
         issues or sync."
        );
        let shown = self.run_on_main_thread(move || {
            let dialog = AsyncMessageDialog::new()
                .set_parent(&parent)
                .set_level(MessageLevel::Warning)
                .set_title("Connect to a local server?")
                .set_description(description)
                .set_buttons(MessageButtons::OkCancelCustom(
                    ALLOW.to_owned(),
                    "Don’t allow".to_owned(),
                ))
                .show();
            async_runtime::spawn(async move {
                let _ = sender.send(dialog.await).await;
            });
        });
        if shown.is_err() {
            return false;
        }
        match receiver.recv().await {
            Some(MessageDialogResult::Ok) => true,
            Some(MessageDialogResult::Custom(answer)) => answer == ALLOW,
            _ => false,
        }
    }
}

#[tauri::command]
pub(crate) async fn web_request(
    window: WebviewWindow,
    requests: State<'_, WebRequests>,
    request: Request<'_>,
) -> Result<Response, &'static str> {
    let (head, body) = match request.body() {
        InvokeBody::Raw(frame) => split_frame(frame),
        // Where the page cannot send bytes, they arrive as a list of numbers.
        InvokeBody::Json(frame) => serde_json::from_value::<Vec<u8>>(frame.clone())
            .ok()
            .and_then(|frame| split_frame(&frame)),
    }
    .ok_or(INVALID)?;
    let (head, body) = requests.send(head, body, &window).await?;
    join_frame(&head, &body).map(Response::new).ok_or(FAILED)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    struct Answer {
        allow: bool,
        asked: AtomicUsize,
    }

    impl Answer {
        fn new(allow: bool) -> Self {
            Self {
                allow,
                asked: AtomicUsize::new(0),
            }
        }

        fn times_asked(&self) -> usize {
            self.asked.load(Ordering::Relaxed)
        }
    }

    impl Person for Answer {
        async fn allows(&self, _server: &str) -> bool {
            self.asked.fetch_add(1, Ordering::Relaxed);
            self.allow
        }
    }

    /// Answers each connection with the next response and returns what the client sent.
    async fn serve(listener: TcpListener, responses: Vec<String>) -> Vec<String> {
        let mut received = Vec::new();
        for response in responses {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut data = vec![0; 4096];
            let length = stream.read(&mut data).await.unwrap();
            received.push(String::from_utf8_lossy(&data[..length]).to_lowercase());
            stream.write_all(response.as_bytes()).await.unwrap();
        }
        received
    }

    async fn listen() -> (TcpListener, String) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        (listener, origin)
    }

    fn redirect_to(status: u16, url: &str) -> String {
        format!("HTTP/1.1 {status} Moved\r\nlocation: {url}\r\ncontent-length: 0\r\nconnection: close\r\n\r\n")
    }

    fn ok(body: &str) -> String {
        let length = body.len();
        format!("HTTP/1.1 200 OK\r\ncontent-length: {length}\r\netag: \"1\"\r\nset-cookie: a=b\r\nconnection: close\r\n\r\n{body}")
    }

    fn request(method: &str, url: &str) -> RequestHead {
        RequestHead {
            method: method.to_owned(),
            url: url.to_owned(),
            headers: [
                ("Authorization", "Basic secret"),
                ("PRIVATE-TOKEN", "secret"),
                ("Cookie", "secret"),
                ("Accept", "text/calendar"),
            ]
            .map(|(name, value)| (name.to_owned(), value.to_owned()))
            .into(),
            redirect: Redirects::Follow,
            allow_self_signed: false,
        }
    }

    fn requests() -> (tempfile::TempDir, WebRequests) {
        let root = tempfile::tempdir().unwrap();
        let requests = WebRequests::new(root.path().join("local-servers.json"), "1.2.3").unwrap();
        (root, requests)
    }

    #[test]
    fn a_local_server_is_asked_about_once() {
        async_runtime::block_on(async {
            let (root, requests) = requests();
            let (listener, origin) = listen().await;
            let server = tokio::spawn(serve(listener, vec![ok("first"), ok("second")]));

            let person = Answer::new(true);
            let url = format!("{origin}/dav");
            let (head, body) = requests
                .send(request("PROPFIND", &url), b"<xml/>".into(), &person)
                .await
                .unwrap();
            assert_eq!((head.status, head.redirected), (200, false));
            assert_eq!(head.url, url);
            assert_eq!(body, b"first");
            assert!(head.headers.contains(&("etag".into(), "\"1\"".into())));
            assert!(!head.headers.iter().any(|(name, _)| name == "set-cookie"));

            // Also after a restart.
            let requests =
                WebRequests::new(root.path().join("local-servers.json"), "1.2.3").unwrap();
            requests
                .send(request("GET", &url), Vec::new(), &person)
                .await
                .unwrap();
            assert_eq!(person.times_asked(), 1);

            let sent = server.await.unwrap();
            assert!(sent[0].starts_with("propfind /dav http/1.1"));
            assert!(sent[0].contains("authorization: basic secret"));
            assert!(sent[0].contains("user-agent: ultratasks/1.2.3"));
            assert!(sent[0].ends_with("<xml/>"));
            assert!(!sent[0].contains("cookie"));
        });
    }

    #[test]
    fn a_denied_local_server_gets_no_request() {
        async_runtime::block_on(async {
            let (_root, requests) = requests();
            let (listener, origin) = listen().await;
            let person = Answer::new(false);
            for _ in 0..2 {
                let result = requests
                    .send(request("GET", &origin), Vec::new(), &person)
                    .await;
                assert_eq!(result.unwrap_err(), LOCAL_DENIED);
            }
            assert_eq!(person.times_asked(), 1);
            let waiting = tokio::time::timeout(Duration::from_millis(100), listener.accept());
            assert!(waiting.await.is_err());
        });
    }

    #[test]
    fn a_redirect_to_another_server_takes_no_credentials_along() {
        async_runtime::block_on(async {
            let (_root, requests) = requests();
            let (first, first_origin) = listen().await;
            let (second, second_origin) = listen().await;
            let redirects = vec![
                redirect_to(302, "/moved"),
                redirect_to(302, &second_origin),
                redirect_to(307, &second_origin),
            ];
            let first = tokio::spawn(serve(first, redirects));
            let second = tokio::spawn(serve(second, vec![ok("done")]));
            let person = Answer::new(true);

            let (head, _) = requests
                .send(request("GET", &first_origin), Vec::new(), &person)
                .await
                .unwrap();
            assert!(head.redirected);
            assert_eq!(head.url, format!("{second_origin}/"));
            // Each server is asked about, not only the first one.
            assert_eq!(person.times_asked(), 2);

            let result = requests
                .send(request("PUT", &first_origin), b"token".into(), &person)
                .await;
            assert_eq!(result.unwrap_err(), REDIRECTED);

            let first = first.await.unwrap();
            assert!(first[1].starts_with("get /moved"));
            assert!(first[1].contains("private-token: secret"));
            let second = second.await.unwrap();
            assert!(second[0].contains("accept: text/calendar"));
            assert!(!second[0].contains("secret"));
        });
    }

    #[test]
    fn a_redirect_can_be_refused() {
        async_runtime::block_on(async {
            let (_root, requests) = requests();
            let (listener, origin) = listen().await;
            let server = tokio::spawn(serve(listener, vec![redirect_to(301, "/next")]));
            let mut head = request("GET", &origin);
            head.redirect = Redirects::Error;
            let result = requests.send(head, Vec::new(), &Answer::new(true)).await;
            assert_eq!(result.unwrap_err(), REDIRECTED);
            server.await.unwrap();
        });
    }

    #[test]
    fn local_addresses_are_recognized() {
        for ip in [
            "127.0.0.1",
            "10.1.2.3",
            "172.16.0.1",
            "192.168.1.1",
            "169.254.1.1",
            "100.64.0.1",
            "0.0.0.0",
            "::1",
            "fe80::1",
            "fd00::1",
            "::ffff:192.168.1.1",
        ] {
            assert!(is_local(ip.parse().unwrap()), "{ip}");
        }
        for ip in ["1.1.1.1", "100.128.0.1", "172.32.0.1", "2606:4700::1111"] {
            assert!(!is_local(ip.parse().unwrap()), "{ip}");
        }
    }

    #[test]
    fn only_web_addresses_are_accepted() {
        for url in [
            "file:///etc/passwd",
            "ftp://example.com",
            "tauri://localhost",
            "x",
        ] {
            assert!(web_url(url).is_err(), "{url}");
        }
    }

    #[test]
    fn credentials_stay_with_their_server() {
        let keeps = |from, to| keeps_credentials(&web_url(from).unwrap(), &web_url(to).unwrap());
        assert!(keeps("https://a.test/1", "https://a.test/2"));
        assert!(keeps("http://a.test", "https://a.test"));
        assert!(!keeps("https://a.test", "http://a.test"));
        assert!(!keeps("https://a.test", "https://b.a.test"));
        assert!(!keeps("https://a.test", "https://a.test:8443"));
    }

    #[test]
    fn frames_carry_the_head_and_the_body() {
        let head = br#"{"method":"GET","url":"https://a.test","headers":[],"redirect":"follow"}"#;
        let length = u32::try_from(head.len()).unwrap().to_le_bytes();
        let frame = [&length[..], head, b"body"].concat();
        let (head, body) = split_frame(&frame).unwrap();
        assert_eq!(
            (head.url.as_str(), body.as_slice()),
            ("https://a.test", &b"body"[..])
        );
        assert!(split_frame(&frame[..40]).is_none());
        assert!(split_frame(&[1, 2]).is_none());
    }
}
