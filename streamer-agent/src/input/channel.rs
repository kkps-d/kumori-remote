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

use std::time::{Duration, Instant};
use uuid::Uuid;

const INVITE_LIFETIME: Duration = Duration::from_secs(120);
const COMPANION_TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Default)]
struct CompanionSlot {
    viewer: Option<gst::glib::WeakRef<WebRTCDataChannel>>,
    invite: Option<(Uuid, Instant)>,
    peer: Option<CompanionAttachment>,
    generation: u32,
    viewer_paused: bool,
    stopped: bool,
}

struct CompanionAttachment {
    id: Uuid,
    channel: Option<gst::glib::WeakRef<WebRTCDataChannel>>,
    last_seen: Option<Instant>,
}

impl CompanionSlot {
    fn attach_viewer(&mut self, channel: &WebRTCDataChannel) {
        self.viewer = Some(channel.downgrade());
        if self.viewer_paused
            || self
                .peer
                .as_ref()
                .is_some_and(|peer| peer.last_seen.is_some())
        {
            self.notify_viewer();
        }
    }

    fn notify_viewer(&self) {
        if let Some(viewer) = self.viewer.as_ref().and_then(|viewer| viewer.upgrade()) {
            send_control(
                &viewer,
                serde_json::json!({
                    "type": "companionStatus",
                    "connected": self.peer.as_ref().is_some_and(|peer| peer.last_seen.is_some()),
                    "generation": self.generation,
                }),
            );
        }
    }
}

fn send_control(channel: &WebRTCDataChannel, message: serde_json::Value) {
    if channel.ready_state() == gstreamer_webrtc::WebRTCDataChannelState::Open {
        channel.send_string(Some(&message.to_string()));
    }
}

/// Receives the viewer's "input" data channel from webrtcbin and injects its messages.
pub struct InputChannel {
    session_id: String,
    backend: Mutex<Option<Backend>>,
    touch_supported: bool,
    gamepad: Option<GamepadBridge>,
    companion: Mutex<CompanionSlot>,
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
            companion: Mutex::default(),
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
            let input = Arc::downgrade(self);
            bridge.set_profile_observer(move |reply: ProfileReply| {
                let message = serde_json::to_value(&reply).expect("valid controller reply");
                if let Some(channel) = weak.upgrade() {
                    send_control(&channel, message.clone());
                }
                if let Some(input) = input.upgrade() {
                    let slot = input.companion.lock().unwrap();
                    if let Some(phone) = slot
                        .peer
                        .as_ref()
                        .and_then(|peer| peer.channel.as_ref())
                        .and_then(|phone| phone.upgrade())
                    {
                        send_control(&phone, message);
                    }
                }
            });
        }
        let input = self.clone();
        channel.connect_on_open(move |channel| {
            input.companion.lock().unwrap().attach_viewer(channel);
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
                let slot = self.companion.lock().unwrap();
                if profile.is_some() && slot.viewer_paused {
                    send_control(
                        channel,
                        serde_json::to_value(ProfileReply::unavailable(
                            request_id,
                            "Disconnect the phone controller before switching profiles.".into(),
                        ))
                        .expect("valid controller reply"),
                    );
                } else {
                    self.profile_reply(channel, request_id, profile);
                }
                return;
            }
            Ok(InputMessage::Gamepad { state }) => {
                let slot = self.companion.lock().unwrap();
                if !slot.viewer_paused
                    && let Some(bridge) = &self.gamepad
                {
                    if state.as_ref().is_none_or(|state| state.valid()) {
                        bridge.update(state);
                    } else {
                        warn!("Session {}: invalid controller state", self.session_id);
                    }
                }
                return;
            }
            Ok(InputMessage::CompanionInvite) => {
                let mut slot = self.companion.lock().unwrap();
                if slot.stopped || !self.gamepad_supported() || slot.peer.is_some() {
                    send_control(
                        channel,
                        serde_json::json!({"type": "companionInvite", "error": "Controller pairing is unavailable."}),
                    );
                } else {
                    let token = Uuid::new_v4();
                    slot.invite = Some((token, Instant::now() + INVITE_LIFETIME));
                    send_control(
                        channel,
                        serde_json::json!({"type": "companionInvite", "token": token.simple().to_string()}),
                    );
                }
                return;
            }
            Ok(InputMessage::CompanionRevoke) => {
                self.release_companion(None);
                return;
            }
            Ok(InputMessage::CompanionResume { generation }) => {
                let mut slot = self.companion.lock().unwrap();
                if slot
                    .peer
                    .as_ref()
                    .is_none_or(|peer| peer.last_seen.is_none())
                    && slot.generation == generation
                {
                    slot.viewer_paused = false;
                }
                return;
            }
            Ok(InputMessage::ReleaseAll) => {
                let slot = self.companion.lock().unwrap();
                if !slot.viewer_paused
                    && let Some(bridge) = &self.gamepad
                {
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

    pub(crate) fn reserve_companion(&self, id: Uuid, invite: Option<Uuid>) -> Result<(), u16> {
        let mut slot = self.companion.lock().unwrap();
        if slot.stopped || !self.gamepad_supported() {
            return Err(404);
        }
        if let Some(token) = invite {
            if !slot
                .invite
                .is_some_and(|(valid, expires)| valid == token && Instant::now() < expires)
            {
                return Err(404);
            }
            slot.invite = None;
        }
        if slot.peer.is_some() {
            return Err(409);
        }
        slot.peer = Some(CompanionAttachment {
            id,
            channel: None,
            last_seen: None,
        });
        Ok(())
    }

    pub(crate) fn companion_reserved(&self, id: Uuid) -> bool {
        self.companion
            .lock()
            .unwrap()
            .peer
            .as_ref()
            .is_some_and(|peer| peer.id == id)
    }

    pub(crate) fn companion_alive(&self, id: Uuid, connect_deadline: Instant) -> bool {
        let slot = self.companion.lock().unwrap();
        slot.peer.as_ref().is_some_and(|peer| {
            peer.id == id
                && self.gamepad_supported()
                && peer.last_seen.map_or_else(
                    || Instant::now() < connect_deadline,
                    |seen| seen.elapsed() < COMPANION_TIMEOUT,
                )
        })
    }

    pub(crate) fn attach_companion(self: &Arc<Self>, id: Uuid, channel: &WebRTCDataChannel) {
        let mut slot = self.companion.lock().unwrap();
        if channel.label().as_deref() != Some("controller")
            || !channel.is_ordered()
            || channel.max_retransmits() >= 0
            || channel.max_packet_lifetime() >= 0
            || !slot
                .peer
                .as_ref()
                .is_some_and(|peer| peer.id == id && peer.channel.is_none())
        {
            drop(slot);
            channel.close();
            return;
        }
        slot.peer.as_mut().unwrap().channel = Some(channel.downgrade());
        drop(slot);
        let weak = Arc::downgrade(self);
        channel.connect_on_open(move |channel| {
            let Some(input) = weak.upgrade() else { return };
            let mut slot = input.companion.lock().unwrap();
            let Some(peer) = slot.peer.as_mut().filter(|peer| peer.id == id) else {
                return;
            };
            peer.last_seen = Some(Instant::now());
            slot.viewer_paused = true;
            slot.generation = slot.generation.wrapping_add(1);
            if let Some(bridge) = &input.gamepad {
                bridge.reset_source();
            }
            slot.notify_viewer();
            drop(slot);
            input.profile_reply(channel, String::new(), None);
            send_control(channel, serde_json::json!({"type":"companionReady"}));
        });
        let weak = Arc::downgrade(self);
        channel.connect_on_close(move |_| {
            if let Some(input) = weak.upgrade() {
                input.release_companion(Some(id));
            }
        });
        let weak = Arc::downgrade(self);
        channel.connect_on_message_string(move |channel, text| {
            if let (Some(input), Some(text)) = (weak.upgrade(), text) {
                input.receive_companion(id, channel, text);
            }
        });
    }

    fn receive_companion(&self, id: Uuid, channel: &WebRTCDataChannel, text: &str) {
        if text.len() > 2048 {
            return;
        }
        let mut slot = self.companion.lock().unwrap();
        let Some(peer) = slot
            .peer
            .as_mut()
            .filter(|peer| peer.id == id && peer.last_seen.is_some())
        else {
            return;
        };
        match parse(text) {
            Ok(InputMessage::CompanionPing) => {
                peer.last_seen = Some(Instant::now());
                send_control(channel, serde_json::json!({"type": "companionPong"}));
            }
            Ok(InputMessage::Gamepad { state })
                if state.as_ref().is_none_or(|state| state.valid()) =>
            {
                peer.last_seen = Some(Instant::now());
                if let Some(bridge) = &self.gamepad {
                    bridge.update(state);
                }
            }
            _ => {}
        }
    }

    pub(crate) fn release_companion(&self, id: Option<Uuid>) {
        let mut slot = self.companion.lock().unwrap();
        if id.is_none() {
            slot.invite = None;
        }
        if slot
            .peer
            .as_ref()
            .is_some_and(|peer| id.is_none_or(|id| id == peer.id))
        {
            let peer = slot.peer.take().unwrap();
            if peer.last_seen.is_some() {
                if let Some(bridge) = &self.gamepad {
                    bridge.reset_source();
                }
                slot.generation = slot.generation.wrapping_add(1);
                slot.notify_viewer();
            }
        }
    }

    fn stop_companion(&self) {
        self.companion.lock().unwrap().stopped = true;
        self.release_companion(None);
    }

    pub fn closed(&self, reason: &str) {
        info!("Session {}: input channel {reason}", self.session_id);
        self.stop_companion();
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
        self.stop_companion();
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    use gstreamer_webrtc::{WebRTCICEGatheringState, WebRTCSessionDescription};

    fn wait_gathering(webrtc: &gst::Element) {
        let deadline = Instant::now() + Duration::from_secs(5);
        while webrtc.property::<WebRTCICEGatheringState>("ice-gathering-state")
            != WebRTCICEGatheringState::Complete
        {
            assert!(Instant::now() < deadline, "ICE gathering timed out");
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    fn loopback_data_channels() -> (
        gst::Pipeline,
        gst::Pipeline,
        WebRTCDataChannel,
        WebRTCDataChannel,
        mpsc::Receiver<serde_json::Value>,
    ) {
        gst::init().unwrap();
        let offer_pipe = gst::Pipeline::new();
        let answer_pipe = gst::Pipeline::new();
        let offer_bin = gst::ElementFactory::make("webrtcbin").build().unwrap();
        let answer_bin = gst::ElementFactory::make("webrtcbin").build().unwrap();
        for bin in [&offer_bin, &answer_bin] {
            let ice = bin.property::<gst::glib::Object>("ice-agent");
            let _ = ice.emit_by_name::<bool>("add-local-ip-address", &[&"127.0.0.1"]);
        }
        offer_pipe.add(&offer_bin).unwrap();
        answer_pipe.add(&answer_bin).unwrap();

        let (remote_tx, remote_rx) = mpsc::channel();
        answer_bin.connect("on-data-channel", false, move |values| {
            let ch = values[1].get::<WebRTCDataChannel>().unwrap();
            let _ = remote_tx.send(ch);
            None
        });

        offer_pipe.set_state(gst::State::Playing).unwrap();
        answer_pipe.set_state(gst::State::Playing).unwrap();

        let client_ch = offer_bin.emit_by_name::<WebRTCDataChannel>(
            "create-data-channel",
            &[&"input", &None::<gst::Structure>],
        );
        let (msg_tx, msg_rx) = mpsc::channel();
        client_ch.connect_on_message_string(move |_, text| {
            if let Some(text) = text {
                let _ = msg_tx.send(serde_json::from_str(text).unwrap());
            }
        });

        let promise = gst::Promise::new();
        offer_bin.emit_by_name::<()>("create-offer", &[&None::<gst::Structure>, &promise]);
        promise.wait();
        let offer = promise
            .get_reply()
            .unwrap()
            .get::<WebRTCSessionDescription>("offer")
            .unwrap();
        let promise = gst::Promise::new();
        offer_bin.emit_by_name::<()>("set-local-description", &[&offer, &promise]);
        promise.wait();
        wait_gathering(&offer_bin);
        let offer = offer_bin
            .property::<Option<WebRTCSessionDescription>>("local-description")
            .unwrap();

        let promise = gst::Promise::new();
        answer_bin.emit_by_name::<()>("set-remote-description", &[&offer, &promise]);
        promise.wait();
        let promise = gst::Promise::new();
        answer_bin.emit_by_name::<()>("create-answer", &[&None::<gst::Structure>, &promise]);
        promise.wait();
        let answer = promise
            .get_reply()
            .unwrap()
            .get::<WebRTCSessionDescription>("answer")
            .unwrap();
        let promise = gst::Promise::new();
        answer_bin.emit_by_name::<()>("set-local-description", &[&answer, &promise]);
        promise.wait();
        wait_gathering(&answer_bin);
        let answer = answer_bin
            .property::<Option<WebRTCSessionDescription>>("local-description")
            .unwrap();
        let promise = gst::Promise::new();
        offer_bin.emit_by_name::<()>("set-remote-description", &[&answer, &promise]);
        promise.wait();

        let server_ch = remote_rx.recv_timeout(Duration::from_secs(5)).unwrap();
        let (open_tx, open_rx) = mpsc::channel();
        server_ch.connect_on_open(move |_| {
            let _ = open_tx.send(());
        });
        if server_ch.ready_state() != gstreamer_webrtc::WebRTCDataChannelState::Open {
            open_rx.recv_timeout(Duration::from_secs(5)).unwrap();
        }
        (offer_pipe, answer_pipe, client_ch, server_ch, msg_rx)
    }

    #[test]
    fn delayed_viewer_channel_receives_companion_status_for_active_and_released_peers() {
        let (offer_pipe, answer_pipe, _client_ch, server_ch, msg_rx) = loopback_data_channels();

        // Case 1: companion already connected before viewer input channel opened.
        let mut active_slot = CompanionSlot {
            viewer: None,
            invite: None,
            peer: Some(CompanionAttachment {
                id: Uuid::new_v4(),
                channel: None,
                last_seen: Some(Instant::now()),
            }),
            generation: 1,
            viewer_paused: true,
            stopped: false,
        };
        active_slot.attach_viewer(&server_ch);
        assert_eq!(
            msg_rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            serde_json::json!({"type": "companionStatus", "connected": true, "generation": 1})
        );

        // Case 2: companion connected and disconnected before viewer input channel opened;
        // viewer must still receive connected:false so it sends companionResume.
        let mut paused_slot = CompanionSlot {
            viewer: None,
            invite: None,
            peer: None,
            generation: 2,
            viewer_paused: true,
            stopped: false,
        };
        paused_slot.attach_viewer(&server_ch);
        assert_eq!(
            msg_rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            serde_json::json!({"type": "companionStatus", "connected": false, "generation": 2})
        );

        let _ = offer_pipe.set_state(gst::State::Null);
        let _ = answer_pipe.set_state(gst::State::Null);
    }
}
