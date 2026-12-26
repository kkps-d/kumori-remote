//! Direct connections: the HTTP signaling routes and the listener they're served on.

use axum::response::sse::{Event, KeepAlive, Sse};
use std::convert::Infallible;
use std::io;
use std::net::{Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, State};
use axum::http::header::{AUTHORIZATION, CACHE_CONTROL, CONTENT_TYPE, LOCATION};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use socket2::{Domain, Protocol, Socket, Type};
use tower_http::cors::{AllowHeaders, AllowMethods, Any, CorsLayer};
use tracing::{error, warn};

use crate::stream_session::{StartError, UpdateError};
use crate::stream_settings::StreamSettingsUpdate;
use crate::viewer_sessions::ViewerSessions;

/// WHEP-style signaling: POST an SDP offer, get the SDP answer and a session URL back.
pub fn router(sessions: Arc<ViewerSessions>) -> Router {
    // The web client is hosted on a different origin, and needs the Location header to end its session.
    // Requested headers and methods are echoed back; a `*` wouldn't cover Authorization.
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(AllowMethods::mirror_request())
        .allow_headers(AllowHeaders::mirror_request())
        .expose_headers([LOCATION, axum::http::header::RETRY_AFTER]);
    Router::new()
        .route("/capabilities", get(capabilities))
        .route("/sessions/{id}/events", get(events))
        .route("/offer", post(offer))
        .route("/sessions/{id}", get(info).patch(update).delete(stop))
        .route("/sessions/{id}/stats", get(stats))
        .route("/sessions/{id}/controller/offer", post(controller_offer))
        .layer(cors)
        .with_state(sessions)
}

async fn capabilities(State(sessions): State<Arc<ViewerSessions>>) -> Response {
    let fallback = sessions.clone();
    let snapshot = tokio::task::spawn_blocking(move || sessions.discover_capabilities())
        .await
        .unwrap_or_else(|_| fallback.capability_snapshot());
    Json(snapshot).into_response()
}

pub(crate) async fn info(
    State(sessions): State<Arc<ViewerSessions>>,
    Path(id): Path<String>,
) -> Response {
    match tokio::task::spawn_blocking(move || sessions.info(&id))
        .await
        .unwrap_or(None)
    {
        Some(info) => Json(info).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn events(State(sessions): State<Arc<ViewerSessions>>, Path(id): Path<String>) -> Response {
    let Some(receiver) = sessions.subscribe(&id) else {
        return StatusCode::NO_CONTENT.into_response();
    };
    let stream = futures_util::stream::unfold(Some(receiver), |receiver| async move {
        let mut receiver = receiver?;
        loop {
            let ended = receiver.borrow_and_update().clone();
            if let Some(ended) = ended {
                let event = Event::default()
                    .event("sessionEnded")
                    .json_data(serde_json::json!({
                        "sessionId": ended.session_id, "reason": ended.reason,
                    }))
                    .expect("session end notification is serializable");
                return Some((Ok::<_, Infallible>(event), None));
            }
            if receiver.changed().await.is_err() {
                return None;
            }
        }
    });
    let mut response = Sse::new(stream)
        .keep_alive(KeepAlive::new().interval(Duration::from_secs(15)))
        .into_response();
    response.headers_mut().insert(
        axum::http::header::CACHE_CONTROL,
        axum::http::HeaderValue::from_static("no-store"),
    );
    response
}

async fn offer(
    State(sessions): State<Arc<ViewerSessions>>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let content_type = headers
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok());
    if !content_type.is_some_and(|value| value.starts_with("application/sdp")) {
        let message = "Expected Content-Type: application/sdp";
        return (StatusCode::UNSUPPORTED_MEDIA_TYPE, message).into_response();
    }

    start_stream(sessions, String::from_utf8_lossy(&body).into_owned(), None).await
}

pub(crate) async fn start_stream(
    sessions: Arc<ViewerSessions>,
    offer: String,
    turn_url: Option<String>,
) -> Response {
    start_stream_scoped(sessions, offer, turn_url, None).await
}

pub(crate) async fn start_stream_scoped(
    sessions: Arc<ViewerSessions>,
    offer: String,
    turn_url: Option<String>,
    connected: Option<Arc<std::sync::atomic::AtomicBool>>,
) -> Response {
    // Session setup blocks on GStreamer for up to a few seconds; keep it off the async workers.
    let started = tokio::task::spawn_blocking(move || {
        if let Some(connected) = connected {
            sessions.start_scoped(&offer, turn_url.as_deref(), Some(&connected))
        } else {
            sessions.start(&offer, turn_url.as_deref())
        }
    })
    .await
    .unwrap_or_else(|panic| Err(StartError::Failed(panic.to_string())));
    match started {
        Ok((id, answer)) => {
            let headers = [
                (LOCATION, format!("/sessions/{id}")),
                (CONTENT_TYPE, "application/sdp".into()),
            ];
            (StatusCode::CREATED, headers, answer).into_response()
        }
        Err(StartError::NotReady) => (
            StatusCode::SERVICE_UNAVAILABLE,
            [("Retry-After", "1")],
            "The capture source is still starting. Waiting for frames.",
        )
            .into_response(),
        Err(StartError::InvalidOffer(message)) => {
            warn!("Rejected stream offer: {message}");
            (StatusCode::BAD_REQUEST, message).into_response()
        }
        Err(StartError::Failed(message)) => {
            error!("Failed to start a session: {message}");
            let message = format!("Could not start the stream: {message}");
            (StatusCode::INTERNAL_SERVER_ERROR, message).into_response()
        }
    }
}

async fn controller_offer(
    State(sessions): State<Arc<ViewerSessions>>,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let Some(invite) = headers
        .get(AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .and_then(|token| uuid::Uuid::parse_str(token).ok())
    else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let content_type = headers
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(|value| value.split(';').next().unwrap_or("").trim());
    if !content_type.is_some_and(|value| value.eq_ignore_ascii_case("application/sdp")) {
        return StatusCode::UNSUPPORTED_MEDIA_TYPE.into_response();
    }
    let Ok(sdp) = String::from_utf8(body.into()) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    start_controller(sessions, id, uuid::Uuid::new_v4(), Some(invite), sdp, None).await
}

pub(crate) async fn start_controller(
    sessions: Arc<ViewerSessions>,
    session_id: String,
    controller_id: uuid::Uuid,
    invite: Option<uuid::Uuid>,
    sdp: String,
    relay: Option<(String, Arc<std::sync::atomic::AtomicBool>)>,
) -> Response {
    let result = tokio::task::spawn_blocking(move || {
        let input = sessions
            .controller_input(&session_id, relay.is_some())
            .ok_or(StatusCode::NOT_FOUND)?;
        let turn_url = relay.as_ref().map(|(url, _)| url.as_str());
        if sdp.len() > 64 * 1024 || crate::controller_peer::validate_offer(&sdp, turn_url).is_err()
        {
            return Err(StatusCode::BAD_REQUEST);
        }
        input
            .reserve_companion(controller_id, invite)
            .map_err(|status| StatusCode::from_u16(status).expect("known controller status"))?;
        let answer = crate::controller_peer::start(&input, controller_id, &sdp, turn_url, || {
            relay
                .as_ref()
                .is_none_or(|(_, connected)| connected.load(std::sync::atomic::Ordering::Acquire))
        });
        match answer {
            Ok(answer) => Ok(answer),
            Err(error) => {
                input.release_companion(Some(controller_id));
                warn!("Could not negotiate controller peer: {error:?}");
                Err(StatusCode::SERVICE_UNAVAILABLE)
            }
        }
    })
    .await;
    match result {
        Ok(Ok(answer)) => (
            StatusCode::CREATED,
            [
                (CONTENT_TYPE, "application/sdp"),
                (CACHE_CONTROL, "no-store"),
            ],
            answer,
        )
            .into_response(),
        Ok(Err(status)) => status.into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

pub(crate) async fn stats(
    State(sessions): State<Arc<ViewerSessions>>,
    Path(id): Path<String>,
) -> Response {
    match tokio::task::spawn_blocking(move || sessions.stats(&id))
        .await
        .unwrap_or(None)
    {
        Some(stats) => Json(stats).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

// Changes stream settings while streaming. Omitted fields keep their current value.
pub(crate) async fn update(
    State(sessions): State<Arc<ViewerSessions>>,
    Path(id): Path<String>,
    update: Result<Json<StreamSettingsUpdate>, JsonRejection>,
) -> Response {
    let update = match update {
        Ok(Json(update)) => update,
        Err(rejection @ JsonRejection::MissingJsonContentType(_)) => {
            return (StatusCode::UNSUPPORTED_MEDIA_TYPE, rejection.body_text()).into_response();
        }
        Err(rejection) => return (StatusCode::BAD_REQUEST, rejection.body_text()).into_response(),
    };

    // An encoder switch blocks until the next frame.
    let updated = tokio::task::spawn_blocking(move || sessions.update(&id, &update))
        .await
        .unwrap_or_else(|panic| Some(Err(UpdateError::Failed(panic.to_string()))));
    match updated {
        Some(Ok(info)) => Json(info).into_response(),
        None | Some(Err(UpdateError::Stopped)) => StatusCode::NOT_FOUND.into_response(),
        Some(Err(UpdateError::InvalidSettings(message))) => {
            (StatusCode::BAD_REQUEST, message).into_response()
        }
        // An encoder that fails to start ends the session; tell the client why.
        Some(Err(UpdateError::Failed(message))) => {
            (StatusCode::INTERNAL_SERVER_ERROR, message).into_response()
        }
    }
}

pub(crate) async fn stop(
    State(sessions): State<Arc<ViewerSessions>>,
    Path(id): Path<String>,
) -> StatusCode {
    // Stopping waits for the pipeline to shut down.
    let stopped = tokio::task::spawn_blocking(move || sessions.stop(&id)).await;
    if stopped.unwrap_or(false) {
        StatusCode::NO_CONTENT
    } else {
        StatusCode::NOT_FOUND
    }
}

/// Listens on every IPv4 and IPv6 address, like Kestrel's `ListenAnyIP`: a machine without IPv6
/// gets IPv4 only, but a port in use is an error either way.
pub fn listen_any_ip(port: u16) -> io::Result<tokio::net::TcpListener> {
    match listen(Domain::IPV6, port) {
        Err(error) if error.kind() != io::ErrorKind::AddrInUse => {
            warn!("Listening on IPv4 only, because IPv6 is unavailable: {error}");
            listen(Domain::IPV4, port)
        }
        result => result,
    }
}

// SO_REUSEADDR stays off on Windows, where it would let another process take over the port.
// Elsewhere it only lets a restarted agent listen while the last run's connections linger in
// TIME-WAIT.
fn listen(domain: Domain, port: u16) -> io::Result<tokio::net::TcpListener> {
    let socket = Socket::new(domain, Type::STREAM, Some(Protocol::TCP))?;
    #[cfg(not(windows))]
    socket.set_reuse_address(true)?;
    let address = if domain == Domain::IPV6 {
        socket.set_only_v6(false)?;
        SocketAddr::from((Ipv6Addr::UNSPECIFIED, port))
    } else {
        SocketAddr::from((Ipv4Addr::UNSPECIFIED, port))
    };
    socket.bind(&address.into())?;
    socket.listen(1024)?;
    socket.set_nonblocking(true)?;
    tokio::net::TcpListener::from_std(socket.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::encoders::EncoderInventory;
    use crate::session_lifecycle::EndReason;
    use crate::stream_settings::StreamConfig;
    use axum::body::{Body, to_bytes};
    use axum::http::Request;
    use tower::ServiceExt;

    fn sessions() -> Arc<ViewerSessions> {
        gstreamer::init().unwrap();
        let sessions = ViewerSessions::new(
            EncoderInventory::discover().unwrap(),
            StreamConfig::default(),
            None,
        );
        sessions.retain_test_session("old", EndReason::Replaced);
        sessions
    }

    #[tokio::test]
    async fn retained_records_and_late_sse_have_the_documented_shape() {
        let app = router(sessions());
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/sessions/old")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let body = to_bytes(response.into_body(), 4096).await.unwrap();
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&body).unwrap(),
            serde_json::json!({"sessionId":"old", "state":"ended", "reason":"replaced"})
        );
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/sessions/old/events")
                    .header("Origin", "http://viewer.local")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(response.headers()[CONTENT_TYPE], "text/event-stream");
        assert_eq!(response.headers()["cache-control"], "no-store");
        assert_eq!(response.headers()["access-control-allow-origin"], "*");
        let body =
            tokio::time::timeout(Duration::from_secs(1), to_bytes(response.into_body(), 4096))
                .await
                .unwrap()
                .unwrap();
        let event = String::from_utf8(body.to_vec()).unwrap();
        assert!(event.starts_with("event: sessionEnded\n"));
        assert!(event.ends_with("\n\n"));
        let data = event
            .lines()
            .find_map(|line| line.strip_prefix("data: "))
            .unwrap();
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(data).unwrap(),
            serde_json::json!({"sessionId":"old", "reason":"replaced"})
        );
    }

    #[tokio::test]
    async fn ended_mutations_and_unknown_events_return_the_right_status() {
        let app = router(sessions());
        for (method, uri, expected) in [
            ("GET", "/sessions/missing", StatusCode::NOT_FOUND),
            ("GET", "/sessions/missing/events", StatusCode::NO_CONTENT),
            ("GET", "/sessions/old/stats", StatusCode::NOT_FOUND),
            ("DELETE", "/sessions/old", StatusCode::NOT_FOUND),
            ("PATCH", "/sessions/old", StatusCode::NOT_FOUND),
        ] {
            let response = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method(method)
                        .uri(uri)
                        .header(CONTENT_TYPE, "application/json")
                        .body(Body::from("{}"))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(response.status(), expected, "{method} {uri}");
        }
    }

    #[tokio::test]
    async fn controller_offer_accepts_parameterized_sdp_content_type() {
        let app = router(sessions());
        let token = uuid::Uuid::new_v4().simple().to_string();
        for (auth, content_type, expected) in [
            (None, "application/sdp", StatusCode::NOT_FOUND),
            (
                Some(format!("Bearer {token}")),
                "text/plain",
                StatusCode::UNSUPPORTED_MEDIA_TYPE,
            ),
            (
                Some(format!("Bearer {token}")),
                "application/sdp; charset=utf-8",
                StatusCode::NOT_FOUND,
            ),
            (
                Some(format!("Bearer {token}")),
                "Application/SDP; charset=UTF-8",
                StatusCode::NOT_FOUND,
            ),
        ] {
            let mut builder = Request::builder()
                .method("POST")
                .uri("/sessions/old/controller/offer")
                .header(CONTENT_TYPE, content_type);
            if let Some(auth) = auth {
                builder = builder.header(AUTHORIZATION, auth);
            }
            let response = app
                .clone()
                .oneshot(builder.body(Body::from("v=0\r\n")).unwrap())
                .await
                .unwrap();
            assert_eq!(response.status(), expected, "{content_type}");
        }
    }

    #[tokio::test]
    async fn game_signaling_returns_the_same_terminal_record_as_http() {
        let response = crate::game_signaling::respond(
            sessions(),
            r#"{"requestId":"test", "operation":"info", "sessionId":"old"}"#,
            Arc::new(std::sync::atomic::AtomicBool::new(true)),
        )
        .await
        .unwrap();
        let response = serde_json::to_value(response).unwrap();
        assert_eq!(response["status"], 200);
        assert_eq!(response["requestId"], "test");
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(response["body"].as_str().unwrap()).unwrap(),
            serde_json::json!({"sessionId":"old", "state":"ended", "reason":"replaced"})
        );
    }
}
