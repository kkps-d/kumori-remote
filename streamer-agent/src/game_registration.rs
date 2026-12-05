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
    if token.len() != 64 || !token.bytes().all(|byte| byte.is_ascii_hexdigit()) {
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
    let config = WebSocketConfig::default()
        .max_message_size(Some(256 * 1024))
        .max_frame_size(Some(256 * 1024));
    let connection = timeout(
        Duration::from_secs(5),
        connect_async_with_config(request, Some(config), false),
    )
    .await;
    let Ok(Ok((socket, _))) = connection else {
        warn!(
            "Could not register with the game session service. Stop and relaunch the game to retry."
        );
        return;
    };
    info!("Registered with the game session service.");
    GameConnection::new(sessions.clone()).run(socket).await;
    // An independent direct desktop session can still use the agent.
    let _ = tokio::task::spawn_blocking(move || sessions.stop_relayed()).await;
    info!("Game session service connection closed.");
}

struct GameConnection {
    sessions: Arc<ViewerSessions>,
    endings: FuturesUnordered<BoxFuture<'static, Option<EndedSession>>>,
}

impl GameConnection {
    fn new(sessions: Arc<ViewerSessions>) -> Self {
        Self {
            sessions,
            endings: FuturesUnordered::new(),
        }
    }

    fn watch_session(&mut self, id: &str) {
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
        let mut pending: Option<BoxFuture<'static, Option<game_signaling::Reply>>> = None;
        let mut shutdown = self.sessions.subscribe_shutdown();
        let mut shutting_down = *shutdown.borrow();

        loop {
            // Complete an in-flight offer and deliver its terminal event before closing.
            if shutting_down && pending.is_none() && self.endings.is_empty() {
                let _ = outgoing.close().await;
                break;
            }
            tokio::select! {
                response = async { pending.as_mut().unwrap().await }, if pending.is_some() => {
                    pending = None;
                    let Some(response) = response else {
                        warn!("Invalid game signaling request.");
                        break;
                    };
                    // Subscribe before writing the answer so teardown during a slow write is retained.
                    if let Some(id) = &response.session_id {
                        self.watch_session(id);
                    }
                    let text = serde_json::to_string(&response).expect("Game replies are serializable");
                    if outgoing.send(Message::Text(text.into())).await.is_err() {
                        break;
                    }
                }
                Some(ended) = self.endings.next(), if !self.endings.is_empty() => {
                    if let Some(ended) = ended {
                        let event = serde_json::json!({
                            "event": "sessionEnded",
                            "sessionId": ended.session_id,
                            "reason": ended.reason,
                        });
                        if outgoing.send(Message::Text(event.to_string().into())).await.is_err() {
                            break;
                        }
                    }
                }
                _ = async { let _ = shutdown.wait_for(|complete| *complete).await; }, if !shutting_down => {
                    shutting_down = true;
                }
                message = incoming.next(), if pending.is_none() && !shutting_down => {
                    match message {
                        Some(Ok(Message::Text(request))) => {
                            let sessions = self.sessions.clone();
                            pending = Some(Box::pin(async move {
                                game_signaling::respond(sessions, &request).await
                            }));
                        }
                        Some(Ok(Message::Close(_))) => {
                            let _ = outgoing.flush().await;
                            break;
                        }
                        Some(Ok(_)) => {
                            let _ = outgoing.flush().await;
                        }
                        _ => break,
                    }
                }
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
