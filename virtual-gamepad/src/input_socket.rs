use std::sync::Arc;
use std::time::Duration;

use axum::extract::State;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::http::{HeaderMap, StatusCode, Uri, header};
use axum::response::Response;
use serde::{Deserialize, Serialize};
use tokio::time::{Instant, interval_at};

use crate::{ApiError, PadState, Service, StateUpdate, api_error, default_hold};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct InputFrame {
    generation: u64,
    state: Option<PadState>,
    #[serde(default = "default_hold")]
    hold_ms: u64,
}

#[derive(Serialize)]
struct InputError {
    generation: Option<u64>,
    error: String,
}

pub async fn upgrade(
    State(service): State<Arc<Service>>,
    headers: HeaderMap,
    upgrade: WebSocketUpgrade,
) -> Result<Response, ApiError> {
    if !same_origin(&headers) {
        return Err(api_error(
            StatusCode::FORBIDDEN,
            "input socket requires the page origin",
        ));
    }
    Ok(upgrade
        .max_message_size(4096)
        .max_frame_size(4096)
        .on_upgrade(move |socket| receive(socket, service)))
}

fn same_origin(headers: &HeaderMap) -> bool {
    let origin = headers
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok()?.parse::<Uri>().ok());
    let host = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok());
    match (origin, host) {
        (Some(origin), Some(host)) => {
            matches!(origin.scheme_str(), Some("http" | "https"))
                && origin
                    .authority()
                    .is_some_and(|authority| authority.as_str().eq_ignore_ascii_case(host))
                && origin.path() == "/"
                && origin.query().is_none()
        }
        _ => false,
    }
}

async fn receive(mut socket: WebSocket, service: Arc<Service>) {
    // Keep idle connections open through proxies that time out quiet streams.
    let ping_interval = Duration::from_secs(20);
    let mut ping = interval_at(Instant::now() + ping_interval, ping_interval);
    loop {
        let message = tokio::select! {
            message = socket.recv() => message,
            _ = ping.tick() => {
                if socket.send(Message::Ping(Default::default())).await.is_err() {
                    break;
                }
                continue;
            }
        };
        let Some(Ok(message)) = message else {
            break;
        };
        let payload = match message {
            Message::Text(payload) => payload,
            Message::Close(_) => break,
            _ => continue,
        };
        if let Err(error) = submit(&service, payload.as_str()) {
            let encoded =
                serde_json::to_string(&error).expect("input errors are JSON serializable");
            if socket.send(Message::Text(encoded.into())).await.is_err() {
                break;
            }
        }
    }
}

fn submit(service: &Service, payload: &str) -> Result<(), InputError> {
    let frame: InputFrame = serde_json::from_str(payload).map_err(|_| InputError {
        generation: None,
        error: "invalid input frame".into(),
    })?;
    let report_error = |(_, message): ApiError| InputError {
        generation: Some(frame.generation),
        error: message.0.error,
    };
    let (state, hold) = match frame.state {
        Some(state) => StateUpdate {
            state,
            hold_ms: frame.hold_ms,
        }
        .validate()
        .map_err(report_error)?,
        None => (PadState::default(), Duration::ZERO),
    };
    service
        .submit(Some(frame.generation), state, hold)
        .map(|_| ())
        .map_err(report_error)
}
