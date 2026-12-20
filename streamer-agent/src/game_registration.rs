//! Optional outbound registration for an agent launched by the game session service.

use std::env;
use std::net::Ipv4Addr;
use std::sync::Arc;
use std::time::Duration;

use futures_util::future::BoxFuture;
use futures_util::stream::FuturesUnordered;
use futures_util::{SinkExt, StreamExt};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::handshake::client::Request;
use tokio_tungstenite::tungstenite::http::header::{AUTHORIZATION, HeaderValue};
use tokio_tungstenite::tungstenite::protocol::{Message, WebSocketConfig};
use tokio_tungstenite::{WebSocketStream, connect_async_with_config};
use tracing::{info, warn};

use crate::game_signaling;
use crate::session_lifecycle::EndedSession;
use crate::viewer_sessions::ViewerSessions;

pub fn from_env() -> Result<Option<Request>, &'static str> {
    match (
        env::var("GAME_STREAM_AGENT_URL").ok(),
        env::var("GAME_STREAM_LAUNCH_TOKEN").ok(),
    ) {
        (None, None) => Ok(None),
        (Some(url), Some(token)) => registration_request(&url, &token).map(Some),
        _ => Err("Set GAME_STREAM_AGENT_URL and GAME_STREAM_LAUNCH_TOKEN together."),
    }
}

fn registration_request(url: &str, token: &str) -> Result<Request, &'static str> {
    const URL_ERROR: &str =
        "GAME_STREAM_AGENT_URL must point to a WSS agent endpoint or a private IPv4 WS endpoint.";
    if url.contains('#') {
        return Err(URL_ERROR);
    }
    let mut request = url.into_client_request().map_err(|_| URL_ERROR)?;
    let uri = request.uri();
    let private_host = uri
        .host()
        .and_then(|host| host.parse::<Ipv4Addr>().ok())
        .is_some_and(|ip| ip.is_private() || ip.is_loopback());
    if !(uri.scheme_str() == Some("wss") || (uri.scheme_str() == Some("ws") && private_host))
        || uri.host().is_none()
        || !uri.path().starts_with("/api/agents/connect/")
        || uri.query().is_some()
        || uri
            .authority()
            .is_some_and(|host| host.as_str().contains('@'))
    {
        return Err(URL_ERROR);
    }
    if token.len() != 64
        || !token
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    {
        return Err("Invalid GAME_STREAM_LAUNCH_TOKEN.");
    }
    let mut bearer = HeaderValue::from_str(&format!("Bearer {token}"))
        .map_err(|_| "Invalid GAME_STREAM_LAUNCH_TOKEN.")?;
    bearer.set_sensitive(true);
    request.headers_mut().insert(AUTHORIZATION, bearer);
    Ok(request)
}

pub async fn run(request: Request, sessions: Arc<ViewerSessions>) {
    if request.uri().scheme_str() == Some("wss") {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let mut shutdown = sessions.subscribe_shutdown();
    let mut attempt = 0;
    loop {
        if *shutdown.borrow() {
            return;
        }
        let config = WebSocketConfig::default()
            .max_message_size(Some(256 * 1024))
            .max_frame_size(Some(256 * 1024));
        let mut dial_request = request
            .uri()
            .to_string()
            .into_client_request()
            .expect("validated registration URI");
        dial_request
            .headers_mut()
            .insert(AUTHORIZATION, request.headers()[AUTHORIZATION].clone());
        let connection = tokio::select! {
            _ = shutdown.wait_for(|done| *done) => return,
            result = timeout(Duration::from_secs(5), connect_async_with_config(dial_request, Some(config), false)) => result,
        };
        match connection {
            Ok(Ok((socket, _))) => {
                info!("Registered with the game session service.");
                attempt = 0;
                GameConnection::new(sessions.clone()).run(socket).await;
            }
            Ok(Err(tokio_tungstenite::tungstenite::Error::Http(response)))
                if matches!(response.status().as_u16(), 401 | 403 | 409 | 410) =>
            {
                warn!("Streamer registration credential rejected; registration paused.");
                return;
            }
            _ => {}
        }
        let jitter = u64::from(uuid::Uuid::new_v4().as_bytes()[0]) * 2;
        let delay = Duration::from_secs(retry_delay(attempt)) + Duration::from_millis(jitter);
        attempt = attempt.saturating_add(1);
        tokio::select! {
            _ = shutdown.wait_for(|done| *done) => return,
            _ = tokio::time::sleep(delay) => {}
        }
    }
}

fn retry_delay(attempt: u32) -> u64 {
    1_u64.checked_shl(attempt).unwrap_or(30).min(30)
}

struct GameConnection {
    sessions: Arc<ViewerSessions>,
    connected: Arc<std::sync::atomic::AtomicBool>,
    owned: Arc<std::sync::Mutex<std::collections::HashSet<String>>>,
    endings: FuturesUnordered<BoxFuture<'static, Option<EndedSession>>>,
}

impl GameConnection {
    fn new(sessions: Arc<ViewerSessions>) -> Self {
        Self {
            sessions,
            connected: Arc::new(std::sync::atomic::AtomicBool::new(true)),
            owned: Arc::new(std::sync::Mutex::new(std::collections::HashSet::new())),
            endings: FuturesUnordered::new(),
        }
    }

    fn watch_session(&mut self, id: &str) {
        self.owned
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .insert(id.to_owned());
        if let Some(mut receiver) = self.sessions.subscribe(id) {
            self.endings.push(Box::pin(async move {
                loop {
                    if let Some(ended) = receiver.borrow_and_update().clone() {
                        return Some(ended);
                    }
                    if receiver.changed().await.is_err() {
                        return None;
                    }
                }
            }));
        }
    }

    async fn run<S>(mut self, socket: WebSocketStream<S>)
    where
        S: AsyncRead + AsyncWrite + Unpin,
    {
        let (mut outgoing, mut incoming) = socket.split();
        let mut pending: FuturesUnordered<BoxFuture<'static, Option<game_signaling::Reply>>> =
            FuturesUnordered::new();
        let idle = tokio::time::sleep(Duration::from_secs(45));
        tokio::pin!(idle);
        let mut shutdown = self.sessions.subscribe_shutdown();
        let mut shutting_down = *shutdown.borrow();

        loop {
            // Complete an in-flight offer and deliver its terminal event before closing.
            if shutting_down && pending.is_empty() && self.endings.is_empty() {
                let _ = timeout(Duration::from_secs(5), outgoing.close()).await;
                break;
            }
            tokio::select! {
                _ = &mut idle => break,
                response = pending.next(), if !pending.is_empty() => {
                    let Some(Some(response)) = response else {
                        warn!("Invalid game signaling request.");
                        break;
                    };
                    // Subscribe before writing the answer so teardown during a slow write is retained.
                    if let Some(id) = &response.session_id {
                        self.watch_session(id);
                    }
                    let text = serde_json::to_string(&response).expect("Game replies are serializable");
                    if !timeout(Duration::from_secs(5), outgoing.send(Message::Text(text.into()))).await.is_ok_and(|result| result.is_ok()) {
                        break;
                    }
                }
                Some(ended) = self.endings.next(), if !self.endings.is_empty() => {
                    if let Some(ended) = ended {
                        self.owned.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(&ended.session_id);
                        let event = serde_json::json!({
                            "event": "sessionEnded",
                            "sessionId": ended.session_id,
                            "reason": ended.reason,
                        });
                        if !timeout(Duration::from_secs(5), outgoing.send(Message::Text(event.to_string().into()))).await.is_ok_and(|result| result.is_ok()) {
                            break;
                        }
                    }
                }
                _ = async { let _ = shutdown.wait_for(|complete| *complete).await; }, if !shutting_down => {
                    shutting_down = true;
                }
                message = incoming.next(), if !shutting_down => {
                    idle.as_mut().reset(tokio::time::Instant::now() + Duration::from_secs(45));
                    match message {
                        Some(Ok(Message::Text(request))) if pending.len() < 16 => {
                            let sessions = self.sessions.clone();
                            let connected = self.connected.clone();
                            let owned = self.owned.clone();
                            let task = tokio::spawn(async move {
                                let response = game_signaling::respond(sessions.clone(), &request, connected.clone()).await;
                                if let Some(id) = response.as_ref().and_then(|reply| reply.session_id.as_ref()) {
                                    owned.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(id.clone());
                                }
                                if !connected.load(std::sync::atomic::Ordering::SeqCst)
                                    && let Some(id) = response.as_ref().and_then(|reply| reply.session_id.as_ref()) {
                                        let id = id.clone();
                                        let _ = tokio::task::spawn_blocking(move || sessions.stop_connection_session(&id)).await;
                                }
                                response
                            });
                            pending.push(Box::pin(async move { task.await.ok().flatten() }));
                        }
                        Some(Ok(Message::Text(_))) => break,
                        Some(Ok(Message::Close(_))) => {
                            let _ = timeout(Duration::from_secs(5), outgoing.flush()).await;
                            break;
                        }
                        Some(Ok(_)) => {
                            let _ = timeout(Duration::from_secs(5), outgoing.flush()).await;
                        }
                        _ => break,
                    }
                }
            }
        }
    }
}

impl Drop for GameConnection {
    fn drop(&mut self) {
        self.connected
            .store(false, std::sync::atomic::Ordering::SeqCst);
        for id in self
            .owned
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .iter()
        {
            let sessions = self.sessions.clone();
            let id = id.clone();
            if let Ok(runtime) = tokio::runtime::Handle::try_current() {
                runtime.spawn_blocking(move || sessions.stop_connection_session(&id));
            } else {
                sessions.stop_connection_session(&id);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::encoders::EncoderInventory;
    use crate::session_lifecycle::EndReason;
    use crate::stream_settings::StreamConfig;
    use tokio::io::DuplexStream;
    use tokio_tungstenite::tungstenite::protocol::Role;

    fn sessions() -> Arc<ViewerSessions> {
        gstreamer::init().unwrap();
        ViewerSessions::new(
            EncoderInventory::discover().unwrap(),
            StreamConfig::default(),
            None,
        )
    }

    async fn socket_pair() -> (WebSocketStream<DuplexStream>, WebSocketStream<DuplexStream>) {
        let (agent, service) = tokio::io::duplex(8192);
        (
            WebSocketStream::from_raw_socket(agent, Role::Client, None).await,
            WebSocketStream::from_raw_socket(service, Role::Server, None).await,
        )
    }

    async fn receive_json(socket: &mut WebSocketStream<DuplexStream>) -> serde_json::Value {
        let message = timeout(Duration::from_secs(2), socket.next())
            .await
            .unwrap()
            .unwrap()
            .unwrap();
        serde_json::from_str(message.to_text().unwrap()).unwrap()
    }

    #[tokio::test]
    async fn websocket_delivers_each_end_reason_once_and_retains_status() {
        for reason in [
            EndReason::Replaced,
            EndReason::UserDisconnected,
            EndReason::AgentShutdown,
            EndReason::CaptureFailed,
            EndReason::ConnectionLost,
        ] {
            let sessions = sessions();
            sessions.retain_test_session("viewer", reason);
            let mut connection = GameConnection::new(sessions.clone());
            // A session can end before its offer reply has finished writing.
            connection.watch_session("viewer");
            let (agent, mut service) = socket_pair().await;
            let task = tokio::spawn(connection.run(agent));
            assert_eq!(
                receive_json(&mut service).await,
                serde_json::json!({"event":"sessionEnded", "sessionId":"viewer", "reason":reason})
            );
            service
                .send(Message::Text(
                    r#"{"requestId":"lookup", "operation":"info", "sessionId":"viewer"}"#.into(),
                ))
                .await
                .unwrap();
            let reply = receive_json(&mut service).await;
            assert_eq!(reply["requestId"], "lookup");
            assert_eq!(reply["status"], 200);
            assert_eq!(
                serde_json::from_str::<serde_json::Value>(reply["body"].as_str().unwrap()).unwrap(),
                serde_json::json!({"sessionId":"viewer", "state":"ended", "reason":reason})
            );
            sessions.shutdown();
            assert!(matches!(
                timeout(Duration::from_secs(2), service.next())
                    .await
                    .unwrap(),
                Some(Ok(Message::Close(_)))
            ));
            timeout(Duration::from_secs(2), task)
                .await
                .unwrap()
                .unwrap();
        }
    }

    #[tokio::test]
    async fn websocket_does_not_publish_unwatched_direct_sessions() {
        let sessions = sessions();
        sessions.retain_test_session("direct", EndReason::CaptureFailed);
        let connection = GameConnection::new(sessions.clone());
        let (agent, mut service) = socket_pair().await;
        let task = tokio::spawn(connection.run(agent));
        service
            .send(Message::Text(
                r#"{"requestId":"lookup", "operation":"info", "sessionId":"missing"}"#.into(),
            ))
            .await
            .unwrap();
        let reply = receive_json(&mut service).await;
        assert_eq!(reply["requestId"], "lookup");
        assert_eq!(reply["status"], 404);
        sessions.shutdown();
        assert!(matches!(
            timeout(Duration::from_secs(2), service.next())
                .await
                .unwrap(),
            Some(Ok(Message::Close(_)))
        ));
        timeout(Duration::from_secs(2), task)
            .await
            .unwrap()
            .unwrap();
    }

    #[tokio::test]
    async fn shutdown_drains_session_events_before_closing_the_websocket() {
        let sessions = sessions();
        let mut connection = GameConnection::new(sessions.clone());
        sessions.retain_test_session("replaced", EndReason::Replaced);
        sessions.retain_test_session("current", EndReason::AgentShutdown);
        connection.watch_session("replaced");
        connection.watch_session("current");
        sessions.shutdown();

        let (agent, mut service) = socket_pair().await;
        let task = tokio::spawn(connection.run(agent));
        let mut ended = vec![
            receive_json(&mut service).await,
            receive_json(&mut service).await,
        ];
        ended.sort_by_key(|event| event["sessionId"].as_str().unwrap().to_owned());
        assert_eq!(
            ended,
            vec![
                serde_json::json!({"event":"sessionEnded", "sessionId":"current", "reason":"agentShutdown"}),
                serde_json::json!({"event":"sessionEnded", "sessionId":"replaced", "reason":"replaced"}),
            ]
        );
        assert!(matches!(
            timeout(Duration::from_secs(2), service.next())
                .await
                .unwrap(),
            Some(Ok(Message::Close(_)))
        ));
        timeout(Duration::from_secs(2), task)
            .await
            .unwrap()
            .unwrap();
    }

    // Holding the setup gate deliberately simulates blocking native capture setup.
    #[allow(clippy::await_holding_lock)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn blocked_offer_keeps_reading_requests_and_close_fences_setup() {
        let sessions = sessions();
        let gate = sessions.hold_setup_for_test();
        let connection = GameConnection::new(sessions.clone());
        let connected = connection.connected.clone();
        let (agent, mut service) = socket_pair().await;
        let task = tokio::spawn(connection.run(agent));
        let offer = serde_json::json!({"requestId":"offer","operation":"offer", "turnUrl":"turn://user:pass@127.0.0.1:3478", "sdp":"v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=rtpmap:96 H264/90000\r\na=fmtp:96 packetization-mode=1;profile-level-id=42e01f\r\n"});
        service
            .send(Message::Text(offer.to_string().into()))
            .await
            .unwrap();
        service.send(Message::Ping(vec![1].into())).await.unwrap();
        assert!(matches!(
            timeout(Duration::from_secs(2), service.next())
                .await
                .unwrap(),
            Some(Ok(Message::Pong(_)))
        ));
        for operation in ["info", "stop"] {
            service.send(Message::Text(serde_json::json!({"requestId":operation,"operation":operation,"sessionId":"missing"}).to_string().into())).await.unwrap();
            let reply = receive_json(&mut service).await;
            assert_eq!(reply["requestId"], operation);
            assert_eq!(reply["status"], 404);
        }
        service.close(None).await.unwrap();
        timeout(Duration::from_secs(2), task)
            .await
            .unwrap()
            .unwrap();
        assert!(!connected.load(std::sync::atomic::Ordering::SeqCst));
        drop(gate);
        // A new generation remains independently usable while late setup exits.
        let connection = GameConnection::new(sessions.clone());
        let next = connection.connected.clone();
        let (agent, mut service) = socket_pair().await;
        let task = tokio::spawn(connection.run(agent));
        service
            .send(Message::Text(
                r#"{"requestId":"next","operation":"info","sessionId":"missing"}"#.into(),
            ))
            .await
            .unwrap();
        assert_eq!(receive_json(&mut service).await["requestId"], "next");
        assert!(next.load(std::sync::atomic::Ordering::SeqCst));
        assert!(!sessions.has_active_viewer());
        service.close(None).await.unwrap();
        task.await.unwrap();
    }

    #[tokio::test]
    async fn registration_retries_temporary_rejection_and_pauses_invalid_credentials() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let calls = Arc::new(AtomicUsize::new(0));
        let handler_calls = calls.clone();
        let keys = Arc::new(std::sync::Mutex::new(Vec::new()));
        let handler_keys = keys.clone();
        let token = "a".repeat(64);
        let handler_token = token.clone();
        let router = axum::Router::new().route(
            "/api/agents/connect/game",
            axum::routing::get(move |headers: axum::http::HeaderMap| {
                let calls = handler_calls.clone();
                let token = handler_token.clone();
                let keys = handler_keys.clone();
                async move {
                    assert_eq!(headers["authorization"], format!("Bearer {token}"));
                    keys.lock()
                        .unwrap()
                        .push(headers["sec-websocket-key"].clone());
                    if calls.fetch_add(1, Ordering::SeqCst) == 0 {
                        axum::http::StatusCode::SERVICE_UNAVAILABLE
                    } else {
                        axum::http::StatusCode::UNAUTHORIZED
                    }
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });
        let sessions = sessions();
        let request =
            registration_request(&format!("ws://{address}/api/agents/connect/game"), &token)
                .unwrap();
        timeout(Duration::from_secs(4), run(request, sessions))
            .await
            .unwrap();
        assert_eq!(calls.load(Ordering::SeqCst), 2);
        let keys = keys.lock().unwrap();
        assert_eq!(keys.len(), 2);
        assert_ne!(keys[0], keys[1]);
        server.abort();
    }

    #[test]
    fn reconnect_backoff_is_capped() {
        assert_eq!(
            (0..8).map(retry_delay).collect::<Vec<_>>(),
            vec![1, 2, 4, 8, 16, 30, 30, 30]
        );
    }

    #[test]
    fn registration_uses_a_sensitive_bearer_on_the_private_endpoint() {
        let token = "a".repeat(64);
        let request =
            registration_request("ws://172.30.42.1:3100/api/agents/connect/id", &token).unwrap();
        let header = &request.headers()[AUTHORIZATION];
        assert_eq!(header.to_str().unwrap(), format!("Bearer {token}"));
        assert!(header.is_sensitive());
    }

    #[test]
    fn accepts_public_wss_with_a_sensitive_bearer() {
        let token = "a".repeat(64);
        let request =
            registration_request("wss://games.example.com/api/agents/connect/id", &token).unwrap();
        assert_eq!(request.uri().scheme_str(), Some("wss"));
        assert!(request.headers()[AUTHORIZATION].is_sensitive());
    }

    #[test]
    fn rejects_public_plaintext_query_strings_and_invalid_tokens() {
        let token = "a".repeat(64);
        for url in [
            "ws://example.com/api/agents/connect/id",
            "wss://games.example.com/api/agents/connect/id#",
            "ws://172.30.42.1/api/agents/connect/id?token=value",
            "ws://user@172.30.42.1/api/agents/connect/id",
        ] {
            assert!(registration_request(url, &token).is_err());
        }
        assert!(registration_request("ws://172.30.42.1/api/agents/connect/id", "bad").is_err());
    }
}
