//! Opt-in bridge to the workload's loopback virtual-gamepad service. No device creation here.

use std::collections::VecDeque;
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::sync::{
    Arc, Condvar, Mutex,
    atomic::{AtomicBool, Ordering},
};
use std::time::Duration;

use serde::Deserialize;
use serde_json::json;
use tokio_tungstenite::tungstenite::{self, Message, WebSocket, client::IntoClientRequest};
use tracing::warn;

use crate::input::gamepad::{ControllerProfile, ControllerState, ProfileReply};

const MAX_STATE_QUEUE: usize = 64;
const MAX_PROFILE_QUEUE: usize = 8;
const MAX_DRAIN_FRAMES: usize = 16;

type ProfileObserver = Arc<dyn Fn(ProfileReply) + Send + Sync>;

pub struct GamepadBridge {
    queue: Arc<(Mutex<BridgeQueue>, Condvar)>,
    observer: Arc<Mutex<Option<ProfileObserver>>>,
    running: Arc<AtomicBool>,
    worker: Mutex<Option<std::thread::JoinHandle<()>>>,
}

#[derive(Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum ServiceProfile {
    Xbox360,
    Dualsense,
    None,
}

impl ServiceProfile {
    fn as_controller_profile(self) -> Option<ControllerProfile> {
        match self {
            Self::Xbox360 => Some(ControllerProfile::Xbox360),
            Self::Dualsense => Some(ControllerProfile::Dualsense),
            Self::None => None,
        }
    }
}

#[derive(Clone, Copy, Deserialize)]
struct Device {
    generation: u64,
    profile: ServiceProfile,
}

impl Device {
    fn controller_profile(self) -> Option<ControllerProfile> {
        self.profile.as_controller_profile()
    }
}

struct ProfileCommand {
    request_id: String,
    profile: Option<ControllerProfile>,
    reply: Box<dyn FnOnce(ProfileReply) + Send>,
}

struct BridgeQueue {
    states: VecDeque<Option<ControllerState>>,
    profiles: VecDeque<ProfileCommand>,
    pending_switches: usize,
    stopped: bool,
}

impl BridgeQueue {
    fn new() -> Self {
        Self {
            states: VecDeque::new(),
            profiles: VecDeque::new(),
            pending_switches: 0,
            stopped: false,
        }
    }

    fn enqueue_state(&mut self, next: Option<ControllerState>) -> bool {
        if self.stopped || self.pending_switches > 0 {
            return false;
        }
        match next {
            None => {
                if self.states.back() == Some(&None) {
                    return false;
                }
                if self.states.len() >= MAX_STATE_QUEUE {
                    self.drop_oldest_non_reset();
                }
                self.states.push_back(None);
            }
            Some(state) => {
                if let Some(Some(previous)) = self.states.back_mut()
                    && same_edges(previous, &state)
                {
                    *previous = state;
                    return true;
                }
                if self.states.len() >= MAX_STATE_QUEUE {
                    self.drop_oldest_non_reset();
                }
                self.states.push_back(Some(state));
            }
        }
        true
    }

    fn drop_oldest_non_reset(&mut self) {
        if let Some(index) = self.states.iter().position(Option::is_some) {
            self.states.remove(index);
        } else {
            self.states.pop_front();
        }
    }
}

fn same_edges(a: &ControllerState, b: &ControllerState) -> bool {
    a.buttons == b.buttons
        && (a.left_trigger == 0.0) == (b.left_trigger == 0.0)
        && (a.right_trigger == 0.0) == (b.right_trigger == 0.0)
}

enum NextWork {
    Profile(ProfileCommand),
    State(Option<ControllerState>),
    Idle,
    Stop,
}

struct NonblockingGuard<'a>(&'a mut WebSocket<TcpStream>);

impl<'a> NonblockingGuard<'a> {
    fn new(socket: &'a mut WebSocket<TcpStream>) -> std::io::Result<Self> {
        socket.get_mut().set_nonblocking(true)?;
        Ok(Self(socket))
    }
}

impl Drop for NonblockingGuard<'_> {
    fn drop(&mut self) {
        let _ = self.0.get_mut().set_nonblocking(false);
    }
}

fn port() -> Option<u16> {
    std::env::var("KUMORI_GAMEPAD_PORT")
        .ok()?
        .parse::<u16>()
        .ok()
        .filter(|port| *port != 0)
}

fn connect_tcp(port: u16) -> Result<TcpStream, String> {
    let socket = TcpStream::connect_timeout(
        &SocketAddr::from((Ipv4Addr::LOCALHOST, port)),
        Duration::from_millis(300),
    )
    .map_err(|e| e.to_string())?;
    socket
        .set_read_timeout(Some(Duration::from_millis(300)))
        .map_err(|e| e.to_string())?;
    socket
        .set_write_timeout(Some(Duration::from_millis(300)))
        .map_err(|e| e.to_string())?;
    Ok(socket)
}

fn read_device(port: u16) -> Result<Device, String> {
    device_request(port, None)
}

fn device_request(
    port: u16,
    selection: Option<(ControllerProfile, u64)>,
) -> Result<Device, String> {
    let mut socket = connect_tcp(port)?;
    // Budget PUT (3.5 s) + recovery GET (1.0 s) inside the viewer's 5 s acknowledgement window.
    if let Some((profile, generation)) = selection {
        socket
            .set_read_timeout(Some(Duration::from_millis(3500)))
            .map_err(|e| e.to_string())?;
        let body = json!({"profile": profile}).to_string();
        write!(
            socket,
            "PUT /device HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\nContent-Type: application/json\r\nIf-Match: \"{generation}\"\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        )
        .map_err(|e| e.to_string())?;
    } else {
        socket
            .set_read_timeout(Some(Duration::from_secs(1)))
            .map_err(|e| e.to_string())?;
        write!(
            socket,
            "GET /device HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
        )
        .map_err(|e| e.to_string())?;
    }
    let mut response = String::new();
    socket
        .take(8192)
        .read_to_string(&mut response)
        .map_err(|e| e.to_string())?;
    if !response.starts_with("HTTP/1.1 200 ") {
        return Err("Controller service rejected the request".into());
    }
    let (_, body) = response
        .split_once("\r\n\r\n")
        .ok_or("Invalid controller response")?;
    serde_json::from_str(body).map_err(|e| e.to_string())
}

fn send_neutral(socket: &mut WebSocket<TcpStream>, device: Device) -> Result<(), ()> {
    if device.controller_profile().is_none() {
        return Ok(());
    }
    let neutral = json!({"generation": device.generation, "state": null, "hold_ms": 1000});
    socket
        .send(Message::Text(neutral.to_string().into()))
        .map_err(|_| ())
}

fn drain_socket(
    socket: &mut WebSocket<TcpStream>,
    device: &mut Device,
    port: u16,
    queue: &Arc<(Mutex<BridgeQueue>, Condvar)>,
    observer: &Arc<Mutex<Option<ProfileObserver>>>,
) -> Result<(), ()> {
    let mut needs_flush = false;
    {
        let guard = NonblockingGuard::new(socket).map_err(|_| ())?;
        for _ in 0..MAX_DRAIN_FRAMES {
            match guard.0.read() {
                Ok(Message::Text(error)) => {
                    // Frames sent before a profile change may be rejected after the new device attaches.
                    let generation = serde_json::from_str::<serde_json::Value>(&error)
                        .ok()
                        .and_then(|value| value["generation"].as_u64());
                    if generation.is_some_and(|g| g != device.generation) {
                        continue;
                    }
                    // An external profile switch also produces a rejection tagged with our cached generation.
                    if let Ok(current) = read_device(port)
                        && current.generation != device.generation
                    {
                        *device = current;
                        queue.0.lock().unwrap().states.clear();
                        if let Some(notify) = observer.lock().unwrap().clone() {
                            notify(ProfileReply {
                                kind: "gamepadProfile",
                                request_id: String::new(),
                                profile: device.controller_profile(),
                                generation: Some(device.generation),
                                error: None,
                            });
                        }
                        continue;
                    }
                    warn!("Controller service rejected input: {error}");
                    return Err(());
                }
                Ok(Message::Close(_)) => return Err(()),
                Ok(Message::Ping(_)) => {
                    needs_flush = true;
                }
                Err(tungstenite::Error::Io(error))
                    if matches!(
                        error.kind(),
                        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                    ) =>
                {
                    break;
                }
                Err(_) => return Err(()),
                _ => {}
            }
        }
    }
    if needs_flush {
        let _ = socket.flush();
    }
    Ok(())
}

impl GamepadBridge {
    pub fn supported() -> bool {
        port().is_some_and(|port| read_device(port).is_ok())
    }

    pub fn connect() -> Option<Self> {
        let port = port()?;
        match Self::open(port) {
            Ok(bridge) => Some(bridge),
            Err(error) => {
                warn!("Controller input unavailable: {error}");
                None
            }
        }
    }

    fn open(port: u16) -> Result<Self, String> {
        let mut device = read_device(port)?;
        let mut request = format!("ws://127.0.0.1:{port}/input")
            .into_client_request()
            .map_err(|e| e.to_string())?;
        request.headers_mut().insert(
            "Origin",
            format!("http://127.0.0.1:{port}")
                .parse()
                .map_err(|_| "Invalid controller origin")?,
        );
        let (mut socket, _) =
            tungstenite::client(request, connect_tcp(port)?).map_err(|e| e.to_string())?;
        let queue = Arc::new((Mutex::new(BridgeQueue::new()), Condvar::new()));
        let observer: Arc<Mutex<Option<ProfileObserver>>> = Arc::new(Mutex::new(None));
        let running = Arc::new(AtomicBool::new(true));
        let active = running.clone();
        let worker_queue = queue.clone();
        let worker_observer = observer.clone();
        // Never block GStreamer's input callbacks on a local service or let stale input grow unbounded.
        let worker = std::thread::Builder::new()
            .name("gamepad-input".into())
            .spawn(move || {
                while active.load(Ordering::Acquire) {
                    let next = {
                        let (lock, cvar) = &*worker_queue;
                        let mut guard = lock.lock().unwrap();
                        if guard.stopped {
                            NextWork::Stop
                        } else if let Some(profile) = guard.profiles.pop_front() {
                            NextWork::Profile(profile)
                        } else if let Some(state) = guard.states.pop_front() {
                            NextWork::State(state)
                        } else {
                            let (mut guard, _) = cvar
                                .wait_timeout(guard, Duration::from_millis(25))
                                .unwrap();
                            if guard.stopped {
                                NextWork::Stop
                            } else if let Some(profile) = guard.profiles.pop_front() {
                                NextWork::Profile(profile)
                            } else if let Some(state) = guard.states.pop_front() {
                                NextWork::State(state)
                            } else {
                                NextWork::Idle
                            }
                        }
                    };
                    match next {
                        NextWork::Stop => break,
                        NextWork::Idle => {}
                        NextWork::State(mut state) => {
                            if device.controller_profile().is_some() {
                                if device.controller_profile() != Some(ControllerProfile::Dualsense)
                                    && let Some(pad) = state.as_mut()
                                {
                                    pad.gyroscope = [0.0; 3];
                                }
                                let frame = json!({"generation": device.generation, "state": state, "hold_ms": 1000});
                                if socket.send(Message::Text(frame.to_string().into())).is_err() {
                                    break;
                                }
                            }
                        }
                        NextWork::Profile(ProfileCommand {
                            request_id,
                            profile,
                            reply,
                        }) => {
                            let is_switch = profile.is_some();
                            if !active.load(Ordering::Acquire) {
                                if is_switch {
                                    let mut guard = worker_queue.0.lock().unwrap();
                                    guard.pending_switches = guard.pending_switches.saturating_sub(1);
                                }
                                reply(ProfileReply::unavailable(
                                    request_id,
                                    "Controller session ended".into(),
                                ));
                                break;
                            }
                            let mut error = None;
                            let mut fatal_error: Option<&'static str> = None;
                            if let Some(target) = profile {
                                if send_neutral(&mut socket, device).is_err() {
                                    fatal_error = Some(
                                        "Controller connection was lost. Reconnect the stream.",
                                    );
                                } else {
                                    match device_request(port, Some((target, device.generation))) {
                                        Ok(selected) => device = selected,
                                        Err(reason) => {
                                            warn!("Controller switch failed: {reason}");
                                            error = Some(
                                                "Could not switch controller. Try again.".into(),
                                            );
                                            match read_device(port) {
                                                Ok(current) => device = current,
                                                Err(_) => {
                                                    fatal_error = Some(
                                                        "Controller is unavailable. Reconnect the stream.",
                                                    );
                                                }
                                            }
                                        }
                                    }
                                    if fatal_error.is_none()
                                        && send_neutral(&mut socket, device).is_err()
                                    {
                                        fatal_error = Some(
                                            "Controller connection was lost. Reconnect the stream.",
                                        );
                                    }
                                }
                            } else {
                                match read_device(port) {
                                    Ok(current) => device = current,
                                    Err(_) => {
                                        fatal_error = Some(
                                            "Controller is unavailable. Reconnect the stream.",
                                        );
                                    }
                                }
                            }
                            {
                                let mut guard = worker_queue.0.lock().unwrap();
                                if is_switch {
                                    guard.pending_switches =
                                        guard.pending_switches.saturating_sub(1);
                                }
                                // A profile read must preserve a pending neutral frame.
                                if is_switch {
                                    guard.states.clear();
                                }
                            }
                            if let Some(message) = fatal_error {
                                reply(ProfileReply::unavailable(request_id, message.into()));
                                break;
                            }
                            reply(ProfileReply {
                                kind: "gamepadProfile",
                                request_id,
                                profile: device.controller_profile(),
                                generation: Some(device.generation),
                                error,
                            });
                        }
                    }
                    if drain_socket(&mut socket, &mut device, port, &worker_queue, &worker_observer)
                        .is_err()
                    {
                        break;
                    }
                }
                active.store(false, Ordering::Release);
                let remaining: Vec<ProfileCommand> = {
                    let mut guard = worker_queue.0.lock().unwrap();
                    guard.stopped = true;
                    guard.states.clear();
                    guard.profiles.drain(..).collect()
                };
                for pending in remaining {
                    (pending.reply)(ProfileReply::unavailable(
                        pending.request_id,
                        "Controller session ended".into(),
                    ));
                }
                let _ = send_neutral(&mut socket, device);
                let _ = socket.close(None);
                let _ = socket.flush();
                // Drain any unread peer frames (such as a stale error or Close reply) so dropping
                // the TCP stream does not send RST before the service reads our final neutral frame.
                if let Ok(guard) = NonblockingGuard::new(&mut socket) {
                    for _ in 0..MAX_DRAIN_FRAMES {
                        if matches!(
                            guard.0.read(),
                            Ok(Message::Close(_)) | Err(_)
                        ) {
                            break;
                        }
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(Self {
            queue,
            observer,
            running,
            worker: Mutex::new(Some(worker)),
        })
    }

    pub fn available(&self) -> bool {
        self.running.load(Ordering::Acquire)
    }

    pub fn set_profile_observer(&self, observer: impl Fn(ProfileReply) + Send + Sync + 'static) {
        *self.observer.lock().unwrap() = Some(Arc::new(observer));
    }

    pub fn update(&self, state: Option<ControllerState>) {
        if !self.available() {
            return;
        }
        let (lock, cvar) = &*self.queue;
        let mut guard = lock.lock().unwrap();
        if guard.enqueue_state(state) {
            cvar.notify_one();
        }
    }

    pub fn reset_source(&self) {
        let (lock, cvar) = &*self.queue;
        let mut guard = lock.lock().unwrap();
        guard.states.clear();
        if guard.enqueue_state(None) {
            cvar.notify_one();
        }
    }

    pub fn profile(
        &self,
        request_id: String,
        profile: Option<ControllerProfile>,
        reply: impl FnOnce(ProfileReply) + Send + 'static,
    ) {
        if !self.available() {
            reply(ProfileReply::unavailable(
                request_id,
                "Controller is unavailable. Reconnect the stream.".into(),
            ));
            return;
        }
        let (lock, cvar) = &*self.queue;
        let mut guard = lock.lock().unwrap();
        if guard.stopped || guard.profiles.len() >= MAX_PROFILE_QUEUE {
            drop(guard);
            reply(ProfileReply::unavailable(
                request_id,
                "Controller is unavailable. Reconnect the stream.".into(),
            ));
            return;
        }
        if profile.is_some() {
            guard.states.clear();
            guard.pending_switches += 1;
        }
        guard.profiles.push_back(ProfileCommand {
            request_id,
            profile,
            reply: Box::new(reply),
        });
        cvar.notify_one();
    }

    pub fn stop(&self) {
        self.running.store(false, Ordering::Release);
        {
            let (lock, cvar) = &*self.queue;
            let mut guard = lock.lock().unwrap();
            guard.stopped = true;
            cvar.notify_all();
        }
        // Finish the old connection's reset before a replacement session can submit input.
        if let Some(worker) = self.worker.lock().unwrap().take() {
            let _ = worker.join();
        }
    }
}

impl Drop for GamepadBridge {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::net::TcpListener;
    use std::sync::mpsc;

    fn http_request(socket: &mut TcpStream) -> (String, String) {
        let mut reader = BufReader::new(socket);
        let mut headers = String::new();
        loop {
            let mut line = String::new();
            assert!(reader.read_line(&mut line).unwrap() > 0);
            headers.push_str(&line);
            if line == "\r\n" {
                break;
            }
        }
        let length = headers
            .lines()
            .find_map(|line| line.strip_prefix("Content-Length: "))
            .map(|value| value.parse::<usize>().unwrap())
            .unwrap_or(0);
        let mut body = vec![0; length];
        reader.read_exact(&mut body).unwrap();
        (headers, String::from_utf8(body).unwrap())
    }

    fn respond(socket: &mut TcpStream, body: &str) {
        write!(
            socket,
            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
        .unwrap();
    }

    #[test]
    #[allow(
        clippy::result_large_err,
        reason = "The tungstenite handshake callback requires this error type"
    )]
    fn forwards_ordered_frames_zeros_xbox_gyro_and_finishes_reset_before_stop_returns() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let (observed, received) = mpsc::channel();
        let service = std::thread::spawn(move || {
            let (mut http, _) = listener.accept().unwrap();
            assert!(http_request(&mut http).0.starts_with("GET /device "));
            respond(&mut http, r#"{"profile":"xbox360","generation":7}"#);
            drop(http);
            let (tcp, _) = listener.accept().unwrap();
            tcp.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
            let mut socket = tungstenite::accept_hdr(
                tcp,
                |request: &tungstenite::handshake::server::Request, response| {
                    assert_eq!(
                        request.headers()["Origin"],
                        format!("http://127.0.0.1:{port}")
                    );
                    Ok(response)
                },
            )
            .unwrap();
            let mut frames = Vec::new();
            loop {
                match socket.read().unwrap() {
                    Message::Text(frame) => {
                        frames.push(serde_json::from_str::<serde_json::Value>(&frame).unwrap());
                        let _ = observed.send(());
                    }
                    Message::Close(_) => break,
                    _ => {}
                }
            }
            frames
        });
        let bridge = GamepadBridge::open(port).unwrap();
        let state = ControllerState {
            buttons: vec!["south".into()],
            left_stick: [0.5, -0.25],
            right_stick: [0.0, 0.0],
            left_trigger: 0.5,
            right_trigger: 0.0,
            gyroscope: [120.0, -230.0, 47.0],
        };
        bridge.update(Some(state.clone()));
        // Let the worker deliver this edge before stopping; stop itself must finish the reset.
        received.recv_timeout(Duration::from_secs(2)).unwrap();
        bridge.stop();
        assert!(!bridge.available());
        let frames = service.join().unwrap();
        assert_eq!(frames[0]["generation"], 7);
        let mut expected = state;
        expected.gyroscope = [0.0; 3];
        assert_eq!(frames[0]["state"], serde_json::to_value(expected).unwrap());
        assert_eq!(frames[0]["hold_ms"], 1000);
        assert!(frames.last().unwrap()["state"].is_null());
    }

    #[test]
    fn switches_device_generation_without_reconnecting_or_replaying_queued_input() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let (observed, received) = mpsc::channel();
        let (put_started_tx, put_started_rx) = mpsc::channel();
        let (release_put_tx, release_put_rx) = mpsc::channel();
        let service = std::thread::spawn(move || {
            let (mut http, _) = listener.accept().unwrap();
            assert!(http_request(&mut http).0.starts_with("GET /device "));
            respond(&mut http, r#"{"profile":"xbox360","generation":7}"#);
            drop(http);
            let (tcp, _) = listener.accept().unwrap();
            tcp.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
            let socket = tungstenite::accept(tcp).unwrap();
            let frames = std::thread::spawn(move || {
                let mut socket = socket;
                let mut frames = Vec::new();
                let mut rejected_old_frame = false;
                loop {
                    match socket.read().unwrap() {
                        Message::Text(text) => {
                            let frame: serde_json::Value = serde_json::from_str(&text).unwrap();
                            if frame["generation"] == 8 && !rejected_old_frame {
                                socket
                                    .send(Message::Text(
                                        r#"{"error":"stale generation","generation":7}"#.into(),
                                    ))
                                    .unwrap();
                                rejected_old_frame = true;
                            }
                            observed.send(frame.clone()).unwrap();
                            frames.push(frame);
                        }
                        Message::Close(_) => break,
                        _ => {}
                    }
                }
                frames
            });
            let (mut http, _) = listener.accept().unwrap();
            let (headers, body) = http_request(&mut http);
            assert!(headers.starts_with("PUT /device "));
            assert!(headers.contains("If-Match: \"7\""));
            assert_eq!(
                serde_json::from_str::<serde_json::Value>(&body).unwrap()["profile"],
                "dualsense"
            );
            put_started_tx.send(()).unwrap();
            release_put_rx.recv_timeout(Duration::from_secs(2)).unwrap();
            respond(&mut http, r#"{"profile":"dualsense","generation":8}"#);
            drop(http);
            frames.join().unwrap()
        });
        let bridge = GamepadBridge::open(port).unwrap();
        let state = ControllerState {
            buttons: vec!["south".into()],
            left_stick: [0.5, -0.25],
            right_stick: [0.0, 0.0],
            left_trigger: 0.0,
            right_trigger: 0.75,
            gyroscope: [0.0; 3],
        };
        bridge.update(Some(state.clone()));
        assert_eq!(
            received.recv_timeout(Duration::from_secs(2)).unwrap()["generation"],
            7
        );
        let (acknowledge, acknowledged) = mpsc::channel();
        bridge.profile(
            "switch-1".into(),
            Some(ControllerProfile::Dualsense),
            move |reply| {
                acknowledge.send(reply).unwrap();
            },
        );
        put_started_rx.recv_timeout(Duration::from_secs(2)).unwrap();
        // Submit input while PUT /device is blocked; it must never replay on generation 8.
        let stale_during_switch = ControllerState {
            buttons: vec!["north".into()],
            left_stick: [0.0, 0.0],
            right_stick: [0.0, 0.0],
            left_trigger: 0.0,
            right_trigger: 0.0,
            gyroscope: [0.0; 3],
        };
        bridge.update(Some(stale_during_switch));
        release_put_tx.send(()).unwrap();

        let reply = acknowledged.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(reply.profile, Some(ControllerProfile::Dualsense));
        assert_eq!(reply.generation, Some(8));
        assert!(reply.error.is_none());
        // Only a fresh press is allowed on the replacement device.
        let dualsense_state = ControllerState {
            gyroscope: [15.0, -25.0, 35.0],
            ..state
        };
        bridge.update(Some(dualsense_state));
        loop {
            let frame = received.recv_timeout(Duration::from_secs(2)).unwrap();
            if frame["generation"] == 8 && frame["state"]["buttons"][0] == "south" {
                assert_eq!(frame["state"]["gyroscope"], json!([15.0, -25.0, 35.0]));
                break;
            }
        }
        assert!(bridge.available());
        bridge.stop();
        let frames = service.join().unwrap();
        assert!(
            !frames
                .iter()
                .any(|frame| frame["generation"] == 8 && frame["state"]["buttons"][0] == "north")
        );
        let first_new = frames
            .iter()
            .find(|frame| frame["generation"] == 8)
            .unwrap();
        assert!(first_new["state"].is_null());
        assert_eq!(frames.last().unwrap()["generation"], 8);
        assert!(frames.last().unwrap()["state"].is_null());
    }

    #[test]
    fn survives_external_switch_and_notifies_observer_without_extra_reset() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let (observed_frame_tx, observed_frame_rx) = mpsc::channel();
        let service = std::thread::spawn(move || {
            let (mut http, _) = listener.accept().unwrap();
            assert!(http_request(&mut http).0.starts_with("GET /device "));
            respond(&mut http, r#"{"profile":"xbox360","generation":1}"#);
            drop(http);
            let (tcp, _) = listener.accept().unwrap();
            tcp.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
            let socket = tungstenite::accept(tcp).unwrap();
            let ws_thread = std::thread::spawn(move || {
                let mut socket = socket;
                let mut frames = Vec::new();
                let mut sent_stale = false;
                loop {
                    match socket.read().unwrap() {
                        Message::Text(text) => {
                            let frame: serde_json::Value = serde_json::from_str(&text).unwrap();
                            if !sent_stale && frame["generation"] == 1 {
                                socket
                                    .send(Message::Text(
                                        r#"{"error":"controller changed","generation":1}"#.into(),
                                    ))
                                    .unwrap();
                                sent_stale = true;
                            }
                            let _ = observed_frame_tx.send(frame.clone());
                            frames.push(frame);
                        }
                        Message::Close(_) => break,
                        _ => {}
                    }
                }
                frames
            });
            // Bridge re-reads /device after the generation-1 rejection.
            let (mut http, _) = listener.accept().unwrap();
            assert!(http_request(&mut http).0.starts_with("GET /device "));
            respond(&mut http, r#"{"profile":"dualsense","generation":2}"#);
            drop(http);
            ws_thread.join().unwrap()
        });

        let bridge = GamepadBridge::open(port).unwrap();
        let (notify_tx, notify_rx) = mpsc::channel();
        bridge.set_profile_observer(move |reply| {
            let _ = notify_tx.send(reply);
        });
        let press = ControllerState {
            buttons: vec!["south".into()],
            left_stick: [0.0, 0.0],
            right_stick: [0.0, 0.0],
            left_trigger: 0.0,
            right_trigger: 0.0,
            gyroscope: [0.0; 3],
        };
        bridge.update(Some(press.clone()));
        let update = notify_rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(update.request_id, "");
        assert_eq!(update.profile, Some(ControllerProfile::Dualsense));
        assert_eq!(update.generation, Some(2));
        assert!(update.error.is_none());
        assert!(bridge.available());

        // Fresh input should now go out on generation 2.
        bridge.update(Some(press));
        loop {
            let frame = observed_frame_rx
                .recv_timeout(Duration::from_secs(2))
                .unwrap();
            if frame["generation"] == 2 {
                assert_eq!(frame["state"]["buttons"][0], "south");
                break;
            }
        }
        bridge.stop();
        let frames = service.join().unwrap();
        // First generation-2 frame must be our fresh press, not an unsolicited neutral reset.
        let first_gen2 = frames.iter().find(|f| f["generation"] == 2).unwrap();
        assert_eq!(first_gen2["state"]["buttons"][0], "south");
    }

    #[test]
    fn handles_detached_none_profile_and_recovers_on_selection() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let service = std::thread::spawn(move || {
            let (mut http, _) = listener.accept().unwrap();
            assert!(http_request(&mut http).0.starts_with("GET /device "));
            respond(&mut http, r#"{"profile":"none","generation":3}"#);
            drop(http);
            let (tcp, _) = listener.accept().unwrap();
            tcp.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
            let socket = tungstenite::accept(tcp).unwrap();
            let ws_thread = std::thread::spawn(move || {
                let mut socket = socket;
                let mut frames = Vec::new();
                loop {
                    match socket.read().unwrap() {
                        Message::Text(text) => {
                            frames.push(serde_json::from_str::<serde_json::Value>(&text).unwrap());
                        }
                        Message::Close(_) => break,
                        _ => {}
                    }
                }
                frames
            });
            let (mut http, _) = listener.accept().unwrap();
            let (headers, body) = http_request(&mut http);
            assert!(headers.starts_with("PUT /device "));
            assert!(headers.contains("If-Match: \"3\""));
            assert_eq!(
                serde_json::from_str::<serde_json::Value>(&body).unwrap()["profile"],
                "xbox360"
            );
            respond(&mut http, r#"{"profile":"xbox360","generation":4}"#);
            drop(http);
            ws_thread.join().unwrap()
        });

        let bridge = GamepadBridge::open(port).unwrap();
        // State updates while detached must not be written to /input.
        bridge.update(Some(ControllerState {
            buttons: vec!["south".into()],
            left_stick: [0.0, 0.0],
            right_stick: [0.0, 0.0],
            left_trigger: 0.0,
            right_trigger: 0.0,
            gyroscope: [0.0; 3],
        }));
        let (tx, rx) = mpsc::channel();
        bridge.profile(
            "attach-1".into(),
            Some(ControllerProfile::Xbox360),
            move |reply| {
                tx.send(reply).unwrap();
            },
        );
        let reply = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(reply.profile, Some(ControllerProfile::Xbox360));
        assert_eq!(reply.generation, Some(4));
        assert!(reply.error.is_none());
        bridge.stop();
        let frames = service.join().unwrap();
        // No frames were ever sent for generation 3 (detached).
        assert!(!frames.iter().any(|f| f["generation"] == 3));
        assert!(frames.iter().any(|f| f["generation"] == 4));
    }
}
