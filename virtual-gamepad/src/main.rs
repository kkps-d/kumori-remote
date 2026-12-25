mod backend;
mod device_nodes;
mod input_socket;

use std::env;
use std::net::Ipv4Addr;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::{DefaultBodyLimit, State};
use axum::http::{HeaderMap, StatusCode, header, uri::Authority};
use axum::response::Html;
use axum::routing::get;
use axum::serve::ListenerExt;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::Notify;
use tokio::time::{Instant, sleep_until};

use backend::Device;
use device_nodes::PublishedNodes;

const DEFAULT_HOLD_MS: u64 = 5_000;
const MAX_HOLD_MS: u64 = 30_000;
const MAX_GYROSCOPE: f32 = 1_600.0;
const DEVICE_UNAVAILABLE: &str = "no controller is attached";

#[derive(Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Profile {
    Xbox360,
    DualSense,
    None,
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
    Back,
    Start,
    Guide,
}

#[derive(Clone, Default, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct PadState {
    buttons: Vec<Button>,
    left_stick: [f32; 2],
    right_stick: [f32; 2],
    left_trigger: f32,
    right_trigger: f32,
    #[serde(default, skip_serializing_if = "gyroscope_at_rest")]
    gyroscope: [f32; 3],
}

fn gyroscope_at_rest(axes: &[f32; 3]) -> bool {
    *axes == [0.0; 3]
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
            && self
                .gyroscope
                .into_iter()
                .all(|axis| (-MAX_GYROSCOPE..=MAX_GYROSCOPE).contains(&axis))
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

impl StateUpdate {
    fn validate(mut self) -> Result<(PadState, Duration), ApiError> {
        if !self.state.valid() || !(1..=MAX_HOLD_MS).contains(&self.hold_ms) {
            return Err(api_error(
                StatusCode::UNPROCESSABLE_ENTITY,
                "invalid axis or gyroscope, opposing D-pad directions, or hold_ms outside 1..=30000",
            ));
        }
        self.state.buttons.sort_unstable();
        self.state.buttons.dedup();
        Ok((self.state, Duration::from_millis(self.hold_ms)))
    }
}

fn default_hold() -> u64 {
    DEFAULT_HOLD_MS
}

#[derive(Serialize)]
struct DeviceInfo {
    profile: Profile,
    paths: Vec<String>,
    generation: u64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DeviceUpdate {
    profile: Profile,
}

struct Controller {
    // Remove visible nodes before closing the kernel device and freeing its minors.
    published: Option<PublishedNodes>,
    profile: Profile,
    generation: u64,
    device: Option<Device>,
    state: PadState,
    expires_at: Option<Instant>,
}

impl Controller {
    fn info(&self) -> Result<DeviceInfo, String> {
        let paths = self
            .device
            .as_ref()
            .map(Device::nodes)
            .transpose()?
            .unwrap_or_default();
        Ok(DeviceInfo {
            profile: self.profile,
            generation: self.generation,
            paths,
        })
    }

    fn detach(&mut self) {
        self.published.take();
        self.device.take();
        self.profile = Profile::None;
        self.expires_at = None;
        self.state = PadState::default();
        self.generation += 1;
    }

    fn switch(&mut self, profile: Profile, publish: bool) -> Result<(), String> {
        if profile == self.profile {
            return Ok(());
        }
        if let Some(device) = &mut self.device
            && let Err(error) = device.submit(&PadState::default())
        {
            eprintln!("Could not release controller before removal: {error}");
        }
        self.detach();
        if profile != Profile::None {
            let mut device = Device::open(profile)?;
            device.submit(&PadState::default())?;
            if publish {
                self.published = Some(PublishedNodes::create(&device, profile)?);
            }
            self.device = Some(device);
            self.profile = profile;
        }
        Ok(())
    }

    fn check_generation(&self, generation: Option<u64>) -> Result<(), ApiError> {
        // Existing HTTP scripts can drive the startup device until the first switch.
        if generation.unwrap_or(1) != self.generation {
            return Err(stale_generation());
        }
        Ok(())
    }

    fn submit(&mut self, state: PadState, hold: Duration) -> Result<(), String> {
        let Some(device) = &mut self.device else {
            return Err(DEVICE_UNAVAILABLE.into());
        };
        if let Err(error) = device.submit(&state) {
            // Removing the failed device also clears any held inputs the OS last received.
            self.detach();
            return Err(error);
        }
        self.expires_at = (state != PadState::default()).then(|| Instant::now() + hold);
        self.state = state;
        Ok(())
    }
}

struct Service {
    publish: bool,
    controller: Mutex<Controller>,
    switch_lock: Arc<tokio::sync::Mutex<()>>,
    changed: Notify,
}

impl Service {
    fn submit(
        &self,
        generation: Option<u64>,
        state: PadState,
        hold: Duration,
    ) -> Result<StatusCode, ApiError> {
        let mut controller = self.controller.lock().unwrap();
        controller.check_generation(generation)?;
        if controller.profile != Profile::DualSense && !gyroscope_at_rest(&state.gyroscope) {
            return Err(api_error(
                StatusCode::UNPROCESSABLE_ENTITY,
                "gyroscope requires DualSense",
            ));
        }
        let result = controller.submit(state, hold);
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

fn api_error(status: StatusCode, error: impl Into<String>) -> ApiError {
    (
        status,
        Json(ErrorMessage {
            error: error.into(),
        }),
    )
}

fn stale_generation() -> ApiError {
    api_error(
        StatusCode::PRECONDITION_FAILED,
        "controller changed; read /device and retry",
    )
}

fn read_generation(headers: &HeaderMap) -> Result<Option<u64>, ApiError> {
    headers
        .get(header::IF_MATCH)
        .map(|value| {
            value
                .to_str()
                .ok()
                .and_then(|tag| tag.strip_prefix('"'))
                .and_then(|tag| tag.strip_suffix('"'))
                .and_then(|generation| generation.parse().ok())
                .ok_or_else(stale_generation)
        })
        .transpose()
}

async fn web_page(headers: HeaderMap) -> ([(header::HeaderName, String); 1], Html<&'static str>) {
    let mut policy =
        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; connect-src 'self'"
            .to_owned();
    if let Some(authority) = headers
        .get(header::HOST)
        .and_then(|host| Authority::from_maybe_shared(host.as_bytes().to_vec()).ok())
        .filter(|host| {
            host.as_str()
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b".-_:[]".contains(&byte))
        })
    {
        // List the socket explicitly for browsers that exclude WebSockets from 'self'.
        policy.push_str(&format!(" ws://{authority} wss://{authority}"));
    }
    (
        [(header::CONTENT_SECURITY_POLICY, policy)],
        Html(include_str!("web/index.html")),
    )
}

fn unavailable(error: String) -> ApiError {
    api_error(StatusCode::SERVICE_UNAVAILABLE, error)
}

async fn get_device(State(service): State<Arc<Service>>) -> Result<Json<DeviceInfo>, ApiError> {
    service
        .controller
        .lock()
        .unwrap()
        .info()
        .map(Json)
        .map_err(unavailable)
}

async fn put_device(
    State(service): State<Arc<Service>>,
    headers: HeaderMap,
    Json(update): Json<DeviceUpdate>,
) -> Result<Json<DeviceInfo>, ApiError> {
    let expected_generation = read_generation(&headers)?;
    // Run the switch inside a spawned task owning switch_lock so client cancellation
    // cannot release serialization while spawn_blocking is still publishing nodes.
    tokio::spawn(async move {
        let _guard = service.switch_lock.clone().lock_owned().await;
        {
            let mut controller = service.controller.lock().unwrap();
            controller.check_generation(expected_generation)?;
            if update.profile == controller.profile {
                return controller.info().map(Json).map_err(unavailable);
            }
            if let Some(device) = &mut controller.device
                && let Err(error) = device.submit(&PadState::default())
            {
                eprintln!("Could not release controller before removal: {error}");
            }
            controller.detach();
            service.changed.notify_one();
            if update.profile == Profile::None {
                return controller.info().map(Json).map_err(unavailable);
            }
        }
        let publish = service.publish;
        let target_profile = update.profile;
        let attached = tokio::task::spawn_blocking(
            move || -> Result<(Device, Option<PublishedNodes>), String> {
                let mut device = Device::open(target_profile)?;
                device.submit(&PadState::default())?;
                let published = if publish {
                    Some(PublishedNodes::create(&device, target_profile)?)
                } else {
                    None
                };
                Ok((device, published))
            },
        )
        .await
        .map_err(|error| unavailable(format!("controller switch task failed: {error}")))?
        .map_err(unavailable)?;
        let mut controller = service.controller.lock().unwrap();
        controller.published = attached.1;
        controller.device = Some(attached.0);
        controller.profile = target_profile;
        // Bump generation on install so GET /device never exposes detached and attached
        // states under the same generation.
        controller.generation += 1;
        service.changed.notify_one();
        controller.info().map(Json).map_err(unavailable)
    })
    .await
    .map_err(|error| unavailable(format!("controller switch task aborted: {error}")))?
}

async fn get_state(State(service): State<Arc<Service>>) -> Result<Json<PadState>, ApiError> {
    let controller = service.controller.lock().unwrap();
    if controller.device.is_none() {
        return Err(unavailable(DEVICE_UNAVAILABLE.into()));
    }
    Ok(Json(controller.state.clone()))
}

async fn put_state(
    State(service): State<Arc<Service>>,
    headers: HeaderMap,
    Json(update): Json<StateUpdate>,
) -> Result<StatusCode, ApiError> {
    let generation = read_generation(&headers)?;
    let (state, hold) = update.validate()?;
    service.submit(generation, state, hold)
}

async fn reset_state(
    State(service): State<Arc<Service>>,
    headers: HeaderMap,
) -> Result<StatusCode, ApiError> {
    service.submit(
        read_generation(&headers)?,
        PadState::default(),
        Duration::ZERO,
    )
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = env::args().skip(1).collect();
    let usage = "Usage: virtual-gamepad [xbox360|dualsense|none]\nVIRTUAL_GAMEPAD_PORT defaults to 8081 on 127.0.0.1.";
    let profile = match args.as_slice() {
        [] => Profile::Xbox360,
        [arg] if arg == "xbox360" => Profile::Xbox360,
        [arg] if arg == "dualsense" => Profile::DualSense,
        [arg] if arg == "none" => Profile::None,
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
    let publish = env::var("VIRTUAL_GAMEPAD_PUBLISH_DEVICES").as_deref() == Ok("1");
    let mut controller = Controller {
        published: None,
        profile: Profile::None,
        generation: 0,
        device: None,
        state: PadState::default(),
        expires_at: None,
    };
    controller.switch(profile, publish)?;
    controller.generation = 1;
    let service = Arc::new(Service {
        publish,
        controller: Mutex::new(controller),
        switch_lock: Arc::new(tokio::sync::Mutex::new(())),
        changed: Notify::new(),
    });
    let app = Router::new()
        .route("/", get(web_page))
        .route("/input", get(input_socket::upgrade))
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
        .route("/device", get(get_device).put(put_device))
        .route("/state", get(get_state).put(put_state).delete(reset_state))
        .layer(DefaultBodyLimit::max(4096))
        .with_state(service.clone());
    let expiry = tokio::spawn(async move { service.expire_input().await });
    eprintln!("virtual-gamepad listening on {}", listener.local_addr()?);
    let listener = listener.tap_io(|stream| {
        if let Err(error) = stream.set_nodelay(true) {
            eprintln!("Could not disable TCP coalescing: {error}");
        }
    });
    let result = axum::serve(listener, app)
        .with_graceful_shutdown(async move {
            tokio::select! { _ = term.recv() => {}, _ = interrupt.recv() => {} }
        })
        .await;
    expiry.abort();
    let _ = expiry.await;
    result?;
    Ok(())
}
