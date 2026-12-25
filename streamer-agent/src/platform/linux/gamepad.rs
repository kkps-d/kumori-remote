//! Opt-in bridge to the workload's loopback virtual-gamepad service. No device creation here.

use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering},
    mpsc::{self, RecvTimeoutError, SyncSender},
};
use std::time::Duration;

use serde::Deserialize;
use serde_json::json;
use tokio_tungstenite::tungstenite::{self, Message, client::IntoClientRequest};
use tracing::warn;

use crate::input::gamepad::ControllerState;

pub struct GamepadBridge {
    sender: SyncSender<Option<ControllerState>>,
    running: Arc<AtomicBool>,
    worker: Mutex<Option<std::thread::JoinHandle<()>>>,
}

#[derive(Deserialize)]
struct Device {
    generation: u64,
    profile: String,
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

fn device(port: u16) -> Result<Device, String> {
    let mut socket = connect_tcp(port)?;
    write!(
        socket,
        "GET /device HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
    )
    .map_err(|e| e.to_string())?;
    let mut response = String::new();
    socket
        .take(8192)
        .read_to_string(&mut response)
        .map_err(|e| e.to_string())?;
    if !response.starts_with("HTTP/1.1 200 ") {
        return Err("Controller service is unavailable".into());
    }
    let (_, body) = response
        .split_once("\r\n\r\n")
        .ok_or("Invalid controller response")?;
    let device: Device = serde_json::from_str(body).map_err(|e| e.to_string())?;
    if !["xbox360", "dualsense"].contains(&device.profile.as_str()) {
        return Err("No controller is attached".into());
    }
    Ok(device)
}

impl GamepadBridge {
    pub fn supported() -> bool {
        port().is_some_and(|port| device(port).is_ok())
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
        let device = device(port)?;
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
        socket
            .get_mut()
            .set_read_timeout(Some(Duration::from_millis(2)))
            .map_err(|e| e.to_string())?;
        let (sender, receiver) = mpsc::sync_channel::<Option<ControllerState>>(32);
        let running = Arc::new(AtomicBool::new(true));
        let active = running.clone();
        // Never block GStreamer's input callbacks on a local service or let stale input grow unbounded.
        let worker = std::thread::Builder::new().name("gamepad-input".into()).spawn(move || {
            while active.load(Ordering::Acquire) {
                match receiver.recv_timeout(Duration::from_millis(25)) {
                    Ok(state) => {
                        let frame = json!({"generation": device.generation, "state": state, "hold_ms": 1000});
                        if socket.send(Message::Text(frame.to_string().into())).is_err() { break; }
                    }
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => break,
                }
                match socket.read() {
                    Ok(Message::Text(error)) => { warn!("Controller service rejected input: {error}"); break; }
                    Ok(Message::Close(_)) => break,
                    Err(tungstenite::Error::Io(error)) if matches!(error.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
                    Err(_) => break,
                    _ => {}
                }
            }
            active.store(false, Ordering::Release);
            let _ = socket.send(Message::Text(json!({"generation": device.generation, "state": null, "hold_ms": 1000}).to_string().into()));
            let _ = socket.close(None);
        }).map_err(|e| e.to_string())?;
        Ok(Self {
            sender,
            running,
            worker: Mutex::new(Some(worker)),
        })
    }

    pub fn available(&self) -> bool {
        self.running.load(Ordering::Acquire)
    }
    pub fn update(&self, state: Option<ControllerState>) {
        if !self.available() {
            return;
        }
        if self.sender.try_send(state).is_err() {
            self.running.store(false, Ordering::Release);
            warn!("Controller input fell behind; reconnect the viewer to resume");
        }
    }
    pub fn stop(&self) {
        self.running.store(false, Ordering::Release);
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

    #[test]
    #[allow(
        clippy::result_large_err,
        reason = "The tungstenite handshake callback requires this error type"
    )]
    fn forwards_ordered_frames_and_finishes_reset_before_stop_returns() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let (observed, received) = mpsc::channel();
        let service = std::thread::spawn(move || {
            let (mut http, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(&mut http);
            loop {
                let mut line = String::new();
                assert!(reader.read_line(&mut line).unwrap() > 0);
                if line == "\r\n" {
                    break;
                }
            }
            drop(reader);
            let body = r#"{"profile":"xbox360","generation":7}"#;
            write!(
                http,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            )
            .unwrap();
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
        };
        bridge.update(Some(state.clone()));
        // Let the worker deliver this edge before stopping; stop itself must finish the reset.
        received.recv_timeout(Duration::from_secs(2)).unwrap();
        bridge.stop();
        assert!(!bridge.available());
        let frames = service.join().unwrap();
        assert_eq!(frames[0]["generation"], 7);
        assert_eq!(frames[0]["state"], serde_json::to_value(state).unwrap());
        assert_eq!(frames[0]["hold_ms"], 1000);
        assert!(frames.last().unwrap()["state"].is_null());
    }
}
