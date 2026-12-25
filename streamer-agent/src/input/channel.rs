//! Connects the viewer's "input" data channel to the OS injectors.

use std::sync::{Arc, Mutex};

use gstreamer as gst;
use gstreamer::prelude::*;
use gstreamer_webrtc::WebRTCDataChannel;
use tracing::{info, warn};

#[cfg(target_os = "linux")]
use super::eis::EisInput;
use super::gamepad::{GamepadBridge, ProfileReply};
use super::touch::{TouchBackend, TouchState};
use super::{InputBackend, InputMessage, InputState, Rejected, apply, parse};
use crate::config::CaptureConfig;
use crate::platform;

/// Receives the viewer's "input" data channel from webrtcbin and injects its messages.
pub struct InputChannel {
    session_id: String,
    backend: Mutex<Option<Backend>>,
    touch_supported: bool,
    gamepad: Option<GamepadBridge>,
}

enum Backend {
    Desktop(DesktopInput),
    #[cfg(target_os = "linux")]
    Eis(EisInput),
}

struct DesktopInput {
    input: InputState<platform::InputInjector>,
    touch: Option<TouchState<platform::TouchInjector>>,
    set_stream_cursor: Box<dyn Fn(bool) + Send + Sync>,
}

impl Backend {
    fn open(
        capture: Option<&CaptureConfig>,
        _session_id: &str,
        set_stream_cursor: impl Fn(bool) + Send + Sync + 'static,
    ) -> Result<Self, String> {
        match capture {
            None => Ok(Self::Desktop(DesktopInput {
                input: InputState::new(platform::InputInjector::new()?),
                touch: platform::TouchInjector::new().ok().map(TouchState::new),
                set_stream_cursor: Box::new(set_stream_cursor),
            })),
            #[cfg(target_os = "linux")]
            Some(capture) => Ok(Self::Eis(EisInput::connect(
                capture
                    .eis_socket
                    .as_deref()
                    .ok_or("No EIS socket is configured")?,
                capture.pipewire_cursor_socket.as_deref(),
                capture.gaming_mouse,
                capture.resolution(),
                _session_id,
            )?)),
            #[cfg(not(target_os = "linux"))]
            Some(_) => Err("Named PipeWire capture is only supported on Linux".into()),
        }
    }

    fn touch_supported(&self) -> bool {
        match self {
            Self::Desktop(desktop) => desktop.touch.is_some(),
            #[cfg(target_os = "linux")]
            Self::Eis(_) => false,
        }
    }

    fn release(&mut self) {
        match self {
            Self::Desktop(desktop) => {
                desktop.input.release_all();
                if let Some(touch) = desktop.touch.as_mut() {
                    touch.cancel_all();
                }
            }
            #[cfg(target_os = "linux")]
            Self::Eis(input) => input.stop(),
        }
    }
}

impl InputChannel {
    pub fn probe(capture: Option<&CaptureConfig>) -> (Result<(), String>, bool) {
        if capture.is_none() {
            // Independent devices can fail independently; probing sends no input events.
            let input = platform::InputInjector::new().map(|_| ());
            let touch = platform::TouchInjector::new().is_ok();
            return (input, touch);
        }
        match Backend::open(capture, "capability-check", |_| {}) {
            Ok(mut backend) => {
                let touch = backend.touch_supported();
                backend.release();
                (Ok(()), touch)
            }
            Err(error) => (Err(error), false),
        }
    }

    pub fn connect(
        webrtc: &gst::Element,
        session_id: &str,
        capture: Option<&CaptureConfig>,
        set_stream_cursor: impl Fn(bool) + Send + Sync + 'static,
    ) -> Result<Arc<Self>, String> {
        let backend = Backend::open(capture, session_id, set_stream_cursor)?;
        let channel = Arc::new(Self {
            session_id: session_id.to_owned(),
            touch_supported: backend.touch_supported(),
            backend: Mutex::new(Some(backend)),
            gamepad: GamepadBridge::connect(),
        });
        let input = channel.clone();
        webrtc.connect("on-data-channel", false, move |values| {
            if let Ok(data_channel) = values[1].get::<WebRTCDataChannel>() {
                input.on_data_channel(&data_channel);
            }
            None
        });
        Ok(channel)
    }

    fn on_data_channel(self: &Arc<Self>, channel: &WebRTCDataChannel) {
        if channel.label().as_deref() != Some("input") {
            return;
        }
        let backend = self.backend.lock().unwrap();
        if backend.is_none() {
            channel.close();
            return;
        }
        #[cfg(target_os = "linux")]
        if let Some(Backend::Eis(input)) = backend.as_ref()
            && !input.attach(channel)
        {
            channel.close();
            return;
        }
        drop(backend);
        if let Some(bridge) = &self.gamepad {
            let weak = channel.downgrade();
            bridge.set_profile_observer(move |reply: ProfileReply| {
                if let Some(channel) = weak.upgrade()
                    && channel.ready_state() == gstreamer_webrtc::WebRTCDataChannelState::Open
                {
                    channel.send_string(Some(
                        &serde_json::to_string(&reply).expect("valid controller reply"),
                    ));
                }
            });
        }
        let input = self.clone();
        channel.connect_on_open(move |channel| {
            input.profile_reply(channel, String::new(), None);
            #[cfg(target_os = "linux")]
            if let Some(Backend::Eis(eis)) = input.backend.lock().unwrap().as_ref() {
                eis.channel_opened();
            }
            info!("Session {}: input channel open", input.session_id);
        });
        let input = self.clone();
        channel.connect_on_close(move |_| input.closed("closed"));
        let input = self.clone();
        channel.connect_on_message_string(move |channel, text| {
            input.receive(channel, text.unwrap_or(""))
        });
    }

    fn profile_reply(
        &self,
        channel: &WebRTCDataChannel,
        request_id: String,
        profile: Option<super::gamepad::ControllerProfile>,
    ) {
        if request_id.len() > 64 {
            return;
        }
        let weak = channel.downgrade();
        let reply = move |reply: ProfileReply| {
            if let Some(channel) = weak.upgrade()
                && channel.ready_state() == gstreamer_webrtc::WebRTCDataChannelState::Open
            {
                channel.send_string(Some(
                    &serde_json::to_string(&reply).expect("valid controller reply"),
                ));
            }
        };
        if let Some(bridge) = &self.gamepad {
            bridge.profile(request_id, profile, reply);
        } else {
            reply(ProfileReply::unavailable(
                request_id,
                "Controller switching is unavailable".into(),
            ));
        }
    }

    fn receive(&self, channel: &WebRTCDataChannel, text: &str) {
        match parse(text) {
            Ok(InputMessage::GamepadProfile {
                request_id,
                profile,
            }) => {
                self.profile_reply(channel, request_id, profile);
                return;
            }
            Ok(InputMessage::Gamepad { state }) => {
                if let Some(bridge) = &self.gamepad {
                    if state.as_ref().is_none_or(|state| state.valid()) {
                        bridge.update(state);
                    } else {
                        warn!("Session {}: invalid controller state", self.session_id);
                    }
                }
                return;
            }
            Ok(InputMessage::ReleaseAll) => {
                if let Some(bridge) = &self.gamepad {
                    bridge.update(None);
                }
            }
            _ => {}
        }
        match self.backend.lock().unwrap().as_mut() {
            Some(Backend::Desktop(desktop)) => apply_and_log(
                text,
                &mut desktop.input,
                desktop.touch.as_mut(),
                &*desktop.set_stream_cursor,
                &self.session_id,
            ),
            #[cfg(target_os = "linux")]
            Some(Backend::Eis(input)) => input.receive(text),
            None => {}
        }
    }

    pub fn closed(&self, reason: &str) {
        info!("Session {}: input channel {reason}", self.session_id);
        if let Some(bridge) = &self.gamepad {
            bridge.stop();
        }
        match self.backend.lock().unwrap().as_mut() {
            Some(Backend::Desktop(desktop)) => {
                desktop.input.release_all();
                if let Some(touch) = desktop.touch.as_mut() {
                    touch.cancel_all();
                }
            }
            #[cfg(target_os = "linux")]
            Some(Backend::Eis(input)) => input.closed(&format!("The input channel {reason}")),
            None => {}
        }
    }

    pub fn gamepad_supported(&self) -> bool {
        self.gamepad.as_ref().is_some_and(GamepadBridge::available)
    }

    pub fn stop(&self) {
        if let Some(bridge) = &self.gamepad {
            bridge.stop();
        }
        if let Some(mut backend) = self.backend.lock().unwrap().take() {
            backend.release();
        }
    }

    pub fn touch_supported(&self) -> bool {
        self.touch_supported
    }

    pub fn unavailable_reason(&self) -> Option<String> {
        match self.backend.lock().unwrap().as_ref() {
            Some(Backend::Desktop(_)) => None,
            #[cfg(target_os = "linux")]
            Some(Backend::Eis(input)) => input.reason().map(str::to_owned),
            None => Some("Input has stopped".into()),
        }
    }
}

pub(super) fn apply_and_log<B: InputBackend, T: TouchBackend>(
    text: &str,
    input: &mut InputState<B>,
    touch: Option<&mut TouchState<T>>,
    set_stream_cursor: &dyn Fn(bool),
    session_id: &str,
) {
    match apply(text, input, touch, set_stream_cursor) {
        Ok(()) => {}
        Err(Rejected::Unknown) => warn!("Session {session_id}: unknown input message {text}"),
        Err(Rejected::Invalid(error)) => {
            warn!("Session {session_id}: invalid input message {text}: {error}");
        }
    }
}
