mod backend;

use std::env;
use std::net::Ipv4Addr;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::{DefaultBodyLimit, State};
use axum::http::{StatusCode, header};
use axum::response::Html;
use axum::routing::get;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::Notify;
use tokio::time::{Instant, sleep_until};

use backend::Device;

const DEFAULT_HOLD_MS: u64 = 5_000;
const MAX_HOLD_MS: u64 = 30_000;
const DEVICE_UNAVAILABLE: &str = "the controller is unavailable; restart the service";

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Profile {
    Xbox360,
    DualSense,
}

#[repr(u8)]
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum Button {
    South,
    East,
    West,
    North,
    DpadUp,
    DpadDown,
    DpadLeft,
    DpadRight,
    LeftBumper,
    RightBumper,
    LeftStick,
    RightStick,
}

#[derive(Clone, Default, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct PadState {
    buttons: Vec<Button>,
    left_stick: [f32; 2],
    right_stick: [f32; 2],
    left_trigger: f32,
    right_trigger: f32,
}

impl PadState {
    fn valid(&self) -> bool {
        let pressed = |button| self.buttons.contains(&button);
        self.left_stick
            .into_iter()
            .chain(self.right_stick)
            .all(|axis| (-1.0..=1.0).contains(&axis))
            && [self.left_trigger, self.right_trigger]
                .into_iter()
                .all(|axis| (0.0..=1.0).contains(&axis))
            && !(pressed(Button::DpadLeft) && pressed(Button::DpadRight))
            && !(pressed(Button::DpadUp) && pressed(Button::DpadDown))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct StateUpdate {
    state: PadState,
    #[serde(default = "default_hold")]
    hold_ms: u64,
}

fn default_hold() -> u64 {
    DEFAULT_HOLD_MS
}

#[derive(Serialize)]
struct DeviceInfo {
    profile: Profile,
    paths: Vec<String>,
}

struct Controller {
    device: Option<Device>,
    state: PadState,
    expires_at: Option<Instant>,
}

impl Controller {
    fn device(&self) -> Result<&Device, String> {
        self.device
            .as_ref()
            .ok_or_else(|| DEVICE_UNAVAILABLE.into())
    }

    fn submit(&mut self, state: PadState, hold: Duration) -> Result<(), String> {
        let Some(device) = &mut self.device else {
            return Err(DEVICE_UNAVAILABLE.into());
        };
        if let Err(error) = device.submit(&state) {
            // Removing the failed device also clears any held inputs the OS last received.
            self.device.take();
            self.expires_at = None;
            return Err(error);
        }
        self.expires_at = (state != PadState::default()).then(|| Instant::now() + hold);
        self.state = state;
        Ok(())
    }
}

struct Service {
    profile: Profile,
    controller: Mutex<Controller>,
    changed: Notify,
}

impl Service {
    fn submit(&self, state: PadState, hold: Duration) -> Result<StatusCode, ApiError> {
        let result = self.controller.lock().unwrap().submit(state, hold);
        self.changed.notify_one();
        result.map(|()| StatusCode::NO_CONTENT).map_err(unavailable)
    }

    async fn expire_input(&self) {
        loop {
            let changed = self.changed.notified();
            let deadline = self.controller.lock().unwrap().expires_at;
            let Some(deadline) = deadline else {
                changed.await;
                continue;
            };
            tokio::select! {
                _ = changed => {}
                _ = sleep_until(deadline) => {
                    let mut controller = self.controller.lock().unwrap();
                    if controller.expires_at.is_some_and(|expiry| expiry <= Instant::now())
                        && let Err(error) = controller.submit(PadState::default(), Duration::ZERO)
                    {
                        eprintln!("Could not reset the controller: {error}");
                    }
                }
            }
        }
    }
}

type ApiError = (StatusCode, Json<ErrorMessage>);

#[derive(Serialize)]
struct ErrorMessage {
    error: String,
}

fn unavailable(error: String) -> ApiError {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(ErrorMessage { error }),
    )
}

async fn get_device(State(service): State<Arc<Service>>) -> Result<Json<DeviceInfo>, ApiError> {
    let controller = service.controller.lock().unwrap();
    let paths = controller
        .device()
        .and_then(Device::nodes)
        .map_err(unavailable)?;
    Ok(Json(DeviceInfo {
        profile: service.profile,
        paths,
    }))
}

async fn get_state(State(service): State<Arc<Service>>) -> Result<Json<PadState>, ApiError> {
    let controller = service.controller.lock().unwrap();
    controller.device().map_err(unavailable)?;
    Ok(Json(controller.state.clone()))
}

async fn put_state(
    State(service): State<Arc<Service>>,
    Json(mut update): Json<StateUpdate>,
) -> Result<StatusCode, ApiError> {
    if !update.state.valid() || !(1..=MAX_HOLD_MS).contains(&update.hold_ms) {
        let error = "invalid axis, opposing D-pad directions, or hold_ms outside 1..=30000".into();
        return Err((
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(ErrorMessage { error }),
        ));
    }
    update.state.buttons.sort_unstable();
    update.state.buttons.dedup();
    service.submit(update.state, Duration::from_millis(update.hold_ms))
}

async fn reset_state(State(service): State<Arc<Service>>) -> Result<StatusCode, ApiError> {
    service.submit(PadState::default(), Duration::ZERO)
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = env::args().skip(1).collect();
    let usage = "Usage: virtual-gamepad [xbox360|dualsense]\nVIRTUAL_GAMEPAD_PORT defaults to 8081 on 127.0.0.1.";
    let profile = match args.as_slice() {
        [] => Profile::Xbox360,
        [arg] if arg == "xbox360" => Profile::Xbox360,
        [arg] if arg == "dualsense" => Profile::DualSense,
        [arg] if arg == "--help" => {
            println!("{usage}");
            return Ok(());
        }
        _ => return Err(usage.into()),
    };
    let port = env::var("VIRTUAL_GAMEPAD_PORT")
        .unwrap_or_else(|_| "8081".into())
        .parse()?;
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await?;
    let mut term = signal(SignalKind::terminate())?;
    let mut interrupt = signal(SignalKind::interrupt())?;
    let mut device =
        Device::open(profile).map_err(|error| format!("Could not create gamepad: {error}"))?;
    device.submit(&PadState::default())?;
    let service = Arc::new(Service {
        profile,
        controller: Mutex::new(Controller {
            device: Some(device),
            state: PadState::default(),
            expires_at: None,
        }),
        changed: Notify::new(),
    });
    let app = Router::new()
        .route(
            "/",
            get(|| async {
                (
                    [(
                        header::CONTENT_SECURITY_POLICY,
                        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'",
                    )],
                    Html(include_str!("web/index.html")),
                )
            }),
        )
        .route(
            "/gamepad.css",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/css; charset=utf-8")],
                    include_str!("web/gamepad.css"),
                )
            }),
        )
        .route(
            "/gamepad.js",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/javascript; charset=utf-8")],
                    include_str!("web/gamepad.js"),
                )
            }),
        )
        .route("/device", get(get_device))
        .route("/state", get(get_state).put(put_state).delete(reset_state))
        .layer(DefaultBodyLimit::max(4096))
        .with_state(service.clone());
    let expiry = tokio::spawn(async move { service.expire_input().await });
    eprintln!("virtual-gamepad listening on {}", listener.local_addr()?);
    let result = axum::serve(listener, app)
        .with_graceful_shutdown(async move {
            tokio::select! { _ = term.recv() => {}, _ = interrupt.recv() => {} }
        })
        .await;
    expiry.abort();
    result?;
    Ok(())
}
