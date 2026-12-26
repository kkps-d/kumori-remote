//! One viewer's stream: runs the pipeline from `pipeline`, answers the viewer's SDP offer,
//! and runs until it is stopped or the connection ends.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::thread;
use std::time::{Duration, Instant};

use gstreamer as gst;
use gstreamer::glib;
use gstreamer::prelude::*;
use gstreamer_sdp as gst_sdp;
use gstreamer_webrtc::{
    WebRTCICEGatheringState, WebRTCICETransportPolicy, WebRTCPeerConnectionState, WebRTCSDPType,
    WebRTCSessionDescription,
};
use tracing::{debug, error, info, warn};

use crate::config::CaptureConfig;
use crate::encode_timing::{EncodeTiming, EncodingStats};
use crate::encoders::{EncoderCatalog, EncoderInventory, EncoderOption};
use crate::input::InputChannel;
use crate::named_audio::NamedAudio;
use crate::pipeline::{VideoBin, by_name, caps_size, pipeline_description, static_pad};
use crate::platform;
use crate::sdp::{H264Codec, InvalidOffer, find_opus_payload_type};
use crate::session_lifecycle::EndReason;
use crate::stream_settings::{
    InvalidSettings, Resolution, StreamConfig, StreamSettings, StreamSettingsUpdate, initial_size,
    plan_update,
};

const SETUP_TIMEOUT: Duration = Duration::from_secs(10);
const AUDIO_TIMEOUT: Duration = Duration::from_secs(2);
// How long the viewer may take to connect after setup before the session ends.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
// How long a "disconnected" connection may take to recover before the session ends.
const DISCONNECT_GRACE: Duration = Duration::from_secs(10);

/// Why a session couldn't start.
#[derive(Debug)]
pub enum StartError {
    /// The viewer's offer can't be answered.
    InvalidOffer(String),
    Failed(String),
    NotReady,
}

impl From<InvalidOffer> for StartError {
    fn from(error: InvalidOffer) -> Self {
        Self::InvalidOffer(error.0)
    }
}

impl From<String> for StartError {
    fn from(message: String) -> Self {
        Self::Failed(message)
    }
}

pub(crate) fn failed(message: impl ToString) -> StartError {
    StartError::Failed(message.to_string())
}

pub(crate) fn answer_offer(
    webrtc: &gst::Element,
    offer_sdp: &str,
    relayed: bool,
    cancelled: &dyn Fn() -> bool,
) -> Result<String, StartError> {
    let sdp = gst_sdp::SDPMessage::parse_buffer(offer_sdp.as_bytes())
        .map_err(|_| StartError::InvalidOffer("The offer is not valid SDP.".into()))?;
    let offer = WebRTCSessionDescription::new(WebRTCSDPType::Offer, sdp);
    emit_and_wait(webrtc, "set-remote-description", &offer, cancelled)?;
    let reply = emit_and_wait(webrtc, "create-answer", &None::<gst::Structure>, cancelled)?;
    let answer = reply
        .and_then(|reply| reply.get::<WebRTCSessionDescription>("answer").ok())
        .ok_or_else(|| failed("webrtcbin create-answer replied without an answer."))?;
    emit_and_wait(webrtc, "set-local-description", &answer, cancelled)?;

    let deadline = Instant::now() + SETUP_TIMEOUT;
    while webrtc.property::<WebRTCICEGatheringState>("ice-gathering-state")
        != WebRTCICEGatheringState::Complete
    {
        if cancelled() {
            return Err(failed("Session setup cancelled"));
        }
        if Instant::now() > deadline {
            return Err(failed("ICE gathering did not complete."));
        }
        thread::sleep(Duration::from_millis(10));
    }
    let local = webrtc
        .property::<Option<WebRTCSessionDescription>>("local-description")
        .ok_or_else(|| failed("webrtcbin has no local description."))?;
    let answer = local.sdp().as_text().map_err(failed)?;
    if relayed && !has_relay_candidate(&answer) {
        return Err(failed("The TURN server did not provide a relay candidate."));
    }
    Ok(answer)
}

pub(crate) fn has_relay_candidate(sdp: &str) -> bool {
    sdp.lines().any(|line| {
        line.starts_with("a=candidate:") && line.split_ascii_whitespace().nth(7) == Some("relay")
    })
}

// webrtcbin's action signals take a GstPromise as their last argument and resolve it when
// done. Returns the promise's reply.
fn emit_and_wait(
    webrtc: &gst::Element,
    signal: &str,
    argument: &dyn ToValue,
    cancelled: &dyn Fn() -> bool,
) -> Result<Option<gst::Structure>, StartError> {
    let (sender, receiver) = mpsc::sync_channel(1);
    let promise = gst::Promise::with_change_func(move |reply| {
        let _ = sender.send(reply.map(|reply| reply.map(ToOwned::to_owned)));
    });
    webrtc.emit_by_name::<()>(signal, &[argument, &promise]);
    let deadline = Instant::now() + SETUP_TIMEOUT;
    let received = loop {
        if cancelled() || Instant::now() >= deadline {
            break Err(mpsc::RecvTimeoutError::Timeout);
        }
        match receiver.recv_timeout(Duration::from_millis(10)) {
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            received => break received,
        }
    };
    let Ok(Ok(reply)) = received else {
        // Interrupting releases a reply webrtcbin may still send.
        promise.interrupt();
        return Err(failed(format!("webrtcbin {signal} did not reply.")));
    };

    // webrtcbin reports failures as an "error" field in the reply. Every signal here
    // negotiates the viewer's offer, so a failure means the offer can't be answered.
    if let Some(reply) = &reply
        && reply.has_field("error")
    {
        let message = reply.get::<glib::Error>("error").map_or_else(
            |_| format!("{signal} failed"),
            |error| error.message().into(),
        );
        return Err(StartError::InvalidOffer(format!(
            "The offer was rejected: {message}"
        )));
    }
    Ok(reply)
}

/// Why a settings change wasn't applied.
#[derive(Debug)]
pub enum UpdateError {
    InvalidSettings(String),
    /// The encoder failed; a failed switch also ends the session.
    Failed(String),
    /// The session stopped before the change could start.
    Stopped,
}

impl From<InvalidSettings> for UpdateError {
    fn from(error: InvalidSettings) -> Self {
        Self::InvalidSettings(error.0)
    }
}

impl From<String> for UpdateError {
    fn from(message: String) -> Self {
        Self::Failed(message)
    }
}

#[derive(Debug, PartialEq)]
enum AudioOffer<'a> {
    Desktop(u32),
    Named(&'a str, u32),
}

fn audio_offer(
    opus: Option<u32>,
    capture: Option<&CaptureConfig>,
) -> Result<AudioOffer<'_>, &'static str> {
    let opus = opus.ok_or("The viewer didn't ask for Opus audio")?;
    match capture {
        None => Ok(AudioOffer::Desktop(opus)),
        Some(config) => config
            .pipewire_audio_sink
            .as_deref()
            .map(|sink| AudioOffer::Named(sink, opus))
            .ok_or("Named PipeWire capture has no audio sink configured"),
    }
}

#[cfg(test)]
#[test]
fn named_audio_requires_a_sink_and_an_opus_offer() {
    let mut capture = CaptureConfig {
        pipewire_node: "gamescope".into(),
        width_px: 1280,
        height_px: 720,
        eis_socket: None,
        pipewire_cursor_socket: None,
        gaming_mouse: false,
        pipewire_audio_sink: None,
    };
    assert_eq!(audio_offer(Some(111), None), Ok(AudioOffer::Desktop(111)));
    assert_eq!(
        audio_offer(Some(111), Some(&capture)),
        Err("Named PipeWire capture has no audio sink configured")
    );
    capture.pipewire_audio_sink = Some("game.audio".into());
    assert_eq!(
        audio_offer(Some(111), Some(&capture)),
        Ok(AudioOffer::Named("game.audio", 111))
    );
    assert_eq!(
        audio_offer(None, Some(&capture)),
        Err("The viewer didn't ask for Opus audio")
    );
}

type OnEnded = Arc<dyn Fn(&str, EndReason) + Send + Sync>;

/// Retained lifecycle data is independent of the live capture/transport resources.
pub struct StreamSession {
    id: String,
    media: RwLock<Option<Arc<SessionMedia>>>,
    bus: gst::Bus,
    closing: AtomicBool,
    settings: Arc<Mutex<StreamSettings>>,
    source_size: Arc<OnceLock<Resolution>>,
    end_reason: Arc<OnceLock<EndReason>>,
    audio_unavailable: Arc<OnceLock<String>>,
    encoders: Arc<EncoderCatalog>,
    encode_timing: Arc<EncodeTiming>,
    touch_supported: bool,
    audio_requested: bool,
}

impl StreamSession {
    fn own(media: Arc<SessionMedia>) -> Arc<Self> {
        Arc::new(Self {
            id: media.id.clone(),
            settings: media.settings.clone(),
            source_size: media.source_size.clone(),
            end_reason: media.end_reason.clone(),
            audio_unavailable: media.audio_unavailable.clone(),
            encoders: media.encoders.clone(),
            encode_timing: media.encode_timing.clone(),
            touch_supported: media.touch_supported,
            audio_requested: media.audio_requested,
            bus: media.pipeline.bus().expect("a pipeline has a bus"),
            media: RwLock::new(Some(media)),
            closing: AtomicBool::new(false),
        })
    }
    #[allow(
        clippy::too_many_arguments,
        reason = "Startup cancellation is scoped to synchronous setup"
    )]
    pub fn start(
        offer_sdp: &str,
        codec: &H264Codec,
        inventory: &EncoderInventory,
        config: &StreamConfig,
        capture_config: Option<&CaptureConfig>,
        turn_url: Option<&str>,
        cancelled: &dyn Fn() -> bool,
        on_ended: impl Fn(&str, EndReason) + Send + Sync + 'static,
    ) -> Result<(Arc<Self>, String), StartError> {
        SessionMedia::start(
            offer_sdp,
            codec,
            inventory,
            config,
            capture_config,
            turn_url,
            cancelled,
            on_ended,
        )
    }
    pub fn id(&self) -> &str {
        &self.id
    }
    pub fn settings(&self) -> StreamSettings {
        self.settings
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone()
    }
    pub fn encoder_options(&self) -> &[EncoderOption] {
        self.encoders.options()
    }
    pub fn source_resolution(&self) -> Resolution {
        self.source_size.get().copied().unwrap_or(Resolution {
            width: 0,
            height: 0,
        })
    }
    pub fn input_unavailable(&self) -> Option<String> {
        self.media
            .read()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .as_ref()
            .map_or_else(
                || Some("Session stopped".into()),
                |media| media.input_unavailable(),
            )
    }
    pub(crate) fn controller_input(&self, relayed: bool) -> Option<Arc<InputChannel>> {
        let media = self
            .media
            .read()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let media = media.as_ref()?;
        if media.relayed != relayed || self.end_reason().is_some() {
            return None;
        }
        media.input.as_ref().ok().cloned()
    }

    pub fn gamepad_supported(&self) -> bool {
        self.media
            .read()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .as_ref()
            .is_some_and(|media| {
                media
                    .input
                    .as_ref()
                    .is_ok_and(|input| input.gamepad_supported())
            })
    }
    pub fn touch_supported(&self) -> bool {
        self.touch_supported
    }
    pub fn audio_requested(&self) -> bool {
        self.audio_requested
    }
    pub fn audio_unavailable(&self) -> Option<&str> {
        self.audio_unavailable.get().map(String::as_str)
    }
    pub fn encoding_stats(&self) -> EncodingStats {
        self.encode_timing.snapshot()
    }
    pub fn record_end_reason(&self, reason: EndReason) -> EndReason {
        *self.end_reason.get_or_init(|| reason)
    }
    pub fn end_reason(&self) -> Option<EndReason> {
        self.end_reason.get().copied()
    }
    pub fn update(
        self: &Arc<Self>,
        update: &StreamSettingsUpdate,
        config: &StreamConfig,
    ) -> Result<(), UpdateError> {
        let media = self
            .media
            .read()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if self.closing.load(Ordering::SeqCst) {
            return Err(UpdateError::Stopped);
        }
        media
            .as_ref()
            .ok_or(UpdateError::Stopped)?
            .update(update, config)
    }
    pub fn stop(&self) {
        self.closing.store(true, Ordering::SeqCst);
        self.bus.set_flushing(true);
        // A writer fences pending updates/monitor reads. The taken resource bundle
        // is destroyed before releasing the fence, even if callers retain this record.
        let mut media = self
            .media
            .write()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(media) = media.take() {
            media.stop();
        }
    }
}
impl Drop for StreamSession {
    fn drop(&mut self) {
        self.stop();
    }
}

struct SessionMedia {
    id: String,
    pipeline: gst::Pipeline,
    webrtc: gst::Element,
    relayed: bool,
    source_size: Arc<OnceLock<Resolution>>,
    parse_sink: gst::Pad,
    encoders: Arc<EncoderCatalog>,
    video: Mutex<VideoBin>,
    cursor_capture: Arc<Mutex<gst::Element>>,
    retired_video: Mutex<Option<gst::Bin>>,
    encode_timing: Arc<EncodeTiming>,
    benchmark: Option<Arc<crate::video_benchmark::VideoBenchmark>>,
    settings: Arc<Mutex<StreamSettings>>,
    // Serializes settings changes.
    updating: Mutex<()>,
    end_reason: Arc<OnceLock<EndReason>>,
    on_ended: OnEnded,
    stopped: AtomicBool,
    // Dropping the sender stops the connection monitor.
    stop_monitor: Mutex<Option<mpsc::Sender<()>>>,
    input: Result<Arc<InputChannel>, String>,
    touch_supported: bool,
    // Why the stream has no audio, or None if it has.
    audio_unavailable: Arc<OnceLock<String>>,
    named_audio: Mutex<Option<NamedAudio>>,
    // stop() closes capture explicitly even while observers retain the session's Arc.
    capture: Mutex<Option<platform::Capture>>,
    audio_requested: bool,
}

impl SessionMedia {
    /// Starts streaming and returns the session and its SDP answer. Blocks for up to a few
    /// seconds. `on_ended` is called once, from a background thread, when the connection fails
    /// or the pipeline errors.
    #[allow(
        clippy::too_many_arguments,
        reason = "Startup cancellation is scoped to synchronous setup"
    )]
    pub fn start(
        offer_sdp: &str,
        codec: &H264Codec,
        inventory: &EncoderInventory,
        config: &StreamConfig,
        capture_config: Option<&CaptureConfig>,
        turn_url: Option<&str>,
        cancelled: &dyn Fn() -> bool,
        on_ended: impl Fn(&str, EndReason) + Send + Sync + 'static,
    ) -> Result<(Arc<StreamSession>, String), StartError> {
        let audio = audio_offer(find_opus_payload_type(offer_sdp), capture_config);
        let mut desktop_audio = None;
        let mut named_audio = None;
        let audio_unavailable = Arc::new(OnceLock::new());
        let audio = audio.and_then(|offer| match platform::audio_unavailable() {
            Some(reason) => Err(reason),
            None => Ok(offer),
        });
        match audio {
            Ok(AudioOffer::Desktop(payload_type)) => desktop_audio = Some(payload_type),
            Ok(AudioOffer::Named(sink, payload_type)) => {
                match NamedAudio::new(sink, payload_type) {
                    Ok(branch) => named_audio = Some(branch),
                    Err(reason) => {
                        let _ = audio_unavailable
                            .set(format!("PipeWire audio sink \"{sink}\": {reason}"));
                    }
                }
            }
            Err(reason) => {
                let _ = audio_unavailable.set(reason.into());
            }
        }
        let capture =
            platform::Capture::open_cancellable(capture_config, cancelled).map_err(failed)?;
        let encoders = inventory
            .for_capture_cancellable(&capture, config, cancelled)
            .map_err(failed)?;
        if cancelled() {
            return Err(failed("Session setup cancelled"));
        }
        let software_default = encoders.default().is_none_or(|id| {
            platform::ENCODERS
                .iter()
                .any(|encoder| encoder.id == id && !encoder.on_gpu)
        });
        if software_default && encoders.waiting_for_frames() {
            return Err(StartError::NotReady);
        }
        let encoder = encoders
            .default()
            .ok_or_else(|| failed("No H.264 encoder is available"))?;
        let size = initial_size(encoders.limits(encoder), config.max_size(), capture.size());
        let description = pipeline_description(codec, desktop_audio);
        let pipeline = gst::parse::launch(&description)
            .map_err(failed)?
            .downcast::<gst::Pipeline>()
            .map_err(|_| failed("The pipeline description is not a pipeline."))?;
        capture.configure_pipeline(&pipeline).map_err(failed)?;
        let webrtc = by_name(&pipeline, "webrtc")?;
        if let Some(turn_url) = turn_url {
            webrtc.set_property("ice-transport-policy", WebRTCICETransportPolicy::Relay);
            if !webrtc.emit_by_name::<bool>("add-turn-server", &[&turn_url]) {
                return Err(failed("Could not configure the TURN relay."));
            }
        }
        let video_entry = if cfg!(target_os = "linux") {
            "video_timeline"
        } else {
            "parse"
        };
        let parse_sink = static_pad(&by_name(&pipeline, video_entry)?, "sink")?;
        let encoder_description = encoders.describe(encoder, config.default_bitrate_kbps);
        let video = match VideoBin::create(&capture, &encoder_description, size, config.default_fps)
        {
            Ok(video) => video,
            Err(error) if capture.fallback_to_cpu(&encoder_description) => {
                warn!(%error, "GPU video setup failed; retrying system-memory preprocessing");
                VideoBin::create(&capture, &encoder_description, size, config.default_fps)?
            }
            Err(error) => return Err(failed(error)),
        };
        pipeline.add(&video.bin).map_err(failed)?;
        video.src.link(&parse_sink).map_err(failed)?;
        let encode_timing = Arc::new(EncodeTiming::default());
        encode_timing.attach(&video.encode_sink, &video.src);

        let id = uuid::Uuid::new_v4().simple().to_string();
        if let Some(reason) = audio_unavailable.get() {
            info!("Session {id}: streaming without audio: {reason}");
        }
        let benchmark = crate::video_benchmark::VideoBenchmark::open(&id);
        if let Some(benchmark) = &benchmark {
            benchmark.attach(&video.capture_src, &video.encode_sink, &video.src);
        }
        let cursor_capture = Arc::new(Mutex::new(video.capture.clone()));
        let cursor_target = cursor_capture.clone();
        let input = InputChannel::connect(&webrtc, &id, capture_config, move |visible| {
            platform::show_cursor(
                &cursor_target
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner),
                visible,
            );
        });
        if let Err(reason) = &input {
            info!("Session {id}: streaming without input: {reason}");
        }

        let session = Arc::new(Self {
            id,
            capture: Mutex::new(Some(capture)),
            touch_supported: input.as_ref().is_ok_and(|input| input.touch_supported()),
            input,
            audio_requested: find_opus_payload_type(offer_sdp).is_some(),
            audio_unavailable,
            named_audio: Mutex::new(named_audio),
            source_size: Arc::new(OnceLock::new()),
            parse_sink,
            encoders,
            video: Mutex::new(video),
            cursor_capture,
            retired_video: Mutex::new(None),
            encode_timing,
            benchmark,
            pipeline,
            webrtc,
            relayed: turn_url.is_some(),
            settings: Arc::new(Mutex::new(StreamSettings {
                width: 0,
                height: 0,
                framerate: config.default_fps,
                bitrate_kbps: config.default_bitrate_kbps,
                encoder: encoder.into(),
            })),
            updating: Mutex::new(()),
            end_reason: Arc::new(OnceLock::new()),
            on_ended: Arc::new(on_ended),
            stopped: AtomicBool::new(false),
            stop_monitor: Mutex::new(None),
        });
        let owner = StreamSession::own(session.clone());
        match session.begin(
            offer_sdp,
            capture_config.map(CaptureConfig::resolution),
            &owner,
            cancelled,
        ) {
            Ok(answer) => Ok((owner, answer)),
            Err(error) => {
                owner.stop();
                match (capture_config, error) {
                    (Some(config), StartError::Failed(message)) => Err(failed(format!(
                        "PipeWire node \"{}\": {message}",
                        config.pipewire_node
                    ))),
                    (_, error) => Err(error),
                }
            }
        }
    }

    fn begin(
        self: &Arc<Self>,
        offer_sdp: &str,
        expected_source: Option<Resolution>,
        owner: &Arc<StreamSession>,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<String, StartError> {
        self.watch_bus(owner);
        // A failure posts an error on the bus, which the waits in answer() report.
        let _ = self.pipeline.set_state(gst::State::Playing);
        let answer = self.answer(offer_sdp, expected_source, cancelled)?;

        // answer() waits for the first frame, so the output caps are known by now.
        let _ = self.source_size.set(caps_size(
            &self
                .video
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner)
                .capture_src,
        ));
        let size = caps_size(
            &self
                .video
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner)
                .output_src,
        );
        let mut settings = self
            .settings
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        settings.width = size.width;
        settings.height = size.height;
        drop(settings);

        self.monitor_connection(owner);
        Ok(answer)
    }

    /// The stream's current settings.
    pub fn settings(&self) -> StreamSettings {
        self.settings
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone()
    }

    /// The captured desktop's resolution.
    pub fn source_resolution(&self) -> Resolution {
        self.source_size.get().copied().unwrap_or_else(|| {
            caps_size(
                &self
                    .video
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .capture_src,
            )
        })
    }

    /// Why input cannot be injected, or None while it is available.
    pub fn input_unavailable(&self) -> Option<String> {
        match &self.input {
            Ok(input) => input.unavailable_reason(),
            Err(reason) => Some(reason.clone()),
        }
    }

    /// Applies the given settings while streaming. Missing fields keep their current value.
    pub fn update(
        self: &Arc<Self>,
        update: &StreamSettingsUpdate,
        config: &StreamConfig,
    ) -> Result<(), UpdateError> {
        let _updating = self
            .updating
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        // ViewerSessions doesn't hold its lock while updating, so the session may have been
        // stopped since it was found, e.g. by DELETE or an earlier failed switch.
        if self.stopped.load(Ordering::SeqCst) {
            return Err(UpdateError::Stopped);
        }
        let current = self.settings();
        let encoders = &self.encoders;
        let plan = plan_update(
            &current,
            update,
            self.source_resolution(),
            config,
            |id| encoders.is_available(id).then(|| encoders.limits(id)),
            |id| encoders.label(id).into(),
        )?;
        let next = plan.next;
        if next == current {
            return Ok(());
        }
        let encoder_changed = next.encoder != current.encoder;
        // Changing cadence does not require a new capture source. Reopening PipeWire
        // also renegotiates its buffer pool while the producer may still own frames.
        // Keep source and encoder ownership stable and renegotiate through videorate.
        if encoder_changed {
            self.swap_video(&next)?;
        } else {
            let capture = self
                .capture
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            let capture = capture.as_ref().ok_or(UpdateError::Stopped)?;
            if next.framerate != current.framerate {
                capture.set_framerate(&self.pipeline, next.framerate)?;
            }
            if next.size() != current.size() || next.framerate != current.framerate {
                let encoder = encoders.describe(&next.encoder, next.bitrate_kbps);
                capture.set_output_caps(
                    &self
                        .video
                        .lock()
                        .unwrap_or_else(std::sync::PoisonError::into_inner)
                        .bin,
                    &encoder,
                    Some(next.size()),
                    next.framerate,
                )?;
            }
            if next.bitrate_kbps != current.bitrate_kbps {
                self.video
                    .lock()
                    .unwrap()
                    .encoder
                    .set_property("bitrate", next.bitrate_kbps as u32);
            }
        }

        info!("Session {} settings changed to {next:?}", self.id);
        *self
            .settings
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = next;
        Ok(())
    }

    #[cfg(target_os = "linux")]
    fn swap_video(&self, settings: &StreamSettings) -> Result<(), UpdateError> {
        let description = self
            .encoders
            .describe(&settings.encoder, settings.bitrate_kbps);
        let attempt = (|| {
            let next = {
                let capture = self
                    .capture
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner);
                let capture = capture.as_ref().ok_or("Capture stopped")?;
                VideoBin::create(
                    capture,
                    &description,
                    Some(settings.size()),
                    settings.framerate,
                )?
            };
            self.replace_video(next)
        })();
        let result = attempt.or_else(|error| {
            let next = {
                let capture = self.capture.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                let capture = capture.as_ref().ok_or("Capture stopped")?;
                if !capture.fallback_to_cpu(&description) {
                    return Err(error);
                }
                warn!(%error, session = %self.id, "GPU video change failed; retrying system-memory preprocessing with the same encoder");
                VideoBin::create(capture, &description, Some(settings.size()), settings.framerate)?
            };
            self.replace_video(next)
        });
        if let Err(error) = result {
            error!("Session {}: {error}", self.id);
            platform::exit_on_driver_mismatch();
            self.end(EndReason::CaptureFailed);
            return Err(UpdateError::Failed(error));
        }
        Ok(())
    }

    #[cfg(windows)]
    fn swap_video(self: &Arc<Self>, settings: &StreamSettings) -> Result<(), UpdateError> {
        let next = gst::parse::bin_from_description(
            &self
                .encoders
                .describe(&settings.encoder, settings.bitrate_kbps),
            true,
        )
        .map_err(|error| error.to_string())?;
        next.set_property("name", "encoding");
        let next = Mutex::new(Some(next));
        let (sender, received) = mpsc::sync_channel(1);
        let session = Arc::downgrade(self);
        // Windows retains its capture/preprocessing branch and exchanges only the encoder,
        // as before. Its source thread stays blocked until the new encoder is linked.
        self.video
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .output_src
            .add_probe(gst::PadProbeType::BLOCK_DOWNSTREAM, move |_, _| {
                if let Some(session) = session.upgrade()
                    && let Some(next) = next
                        .lock()
                        .unwrap_or_else(std::sync::PoisonError::into_inner)
                        .take()
                    && !session.stopped.load(Ordering::SeqCst)
                {
                    let _ = sender.send(session.replace_windows_encoder(next));
                }
                gst::PadProbeReturn::Remove
            });
        match received.recv_timeout(SETUP_TIMEOUT) {
            Ok(Ok(())) => {
                let capture = self
                    .capture
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner);
                let capture = capture.as_ref().ok_or(UpdateError::Stopped)?;
                capture.set_output_caps(
                    &self
                        .video
                        .lock()
                        .unwrap_or_else(std::sync::PoisonError::into_inner)
                        .bin,
                    &self
                        .encoders
                        .describe(&settings.encoder, settings.bitrate_kbps),
                    Some(settings.size()),
                    settings.framerate,
                )?;
                Ok(())
            }
            result => {
                let error = result
                    .ok()
                    .and_then(Result::err)
                    .unwrap_or_else(|| "The encoder switch timed out".into());
                self.end(EndReason::CaptureFailed);
                Err(UpdateError::Failed(error))
            }
        }
    }

    #[cfg(windows)]
    fn replace_windows_encoder(&self, next: gst::Bin) -> Result<(), String> {
        let mut video = self
            .video
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let previous = std::mem::replace(&mut video.encoding, next);
        let input = static_pad(&by_name(&video.bin, "encode_input")?, "src")?;
        let _ = input.unlink(&static_pad(&previous, "sink")?);
        let output = video
            .src
            .downcast_ref::<gst::GhostPad>()
            .ok_or("Video output is not a ghost pad")?;
        output
            .set_target(None::<&gst::Pad>)
            .map_err(|error| error.to_string())?;
        previous
            .set_state(gst::State::Null)
            .map_err(|error| error.to_string())?;
        video
            .bin
            .remove(&previous)
            .map_err(|error| error.to_string())?;
        video
            .bin
            .add(&video.encoding)
            .map_err(|error| error.to_string())?;
        input
            .link(&static_pad(&video.encoding, "sink")?)
            .map_err(|error| error.to_string())?;
        output
            .set_target(Some(&static_pad(&video.encoding, "src")?))
            .map_err(|error| error.to_string())?;
        video.encoder = by_name(&video.encoding, "encoder")?;
        video
            .encoding
            .sync_state_with_parent()
            .map_err(|error| error.to_string())?;
        Ok(())
    }

    // Source elements own streaming threads. Stop them from the caller, never inside a pad probe.
    fn replace_video(&self, next: VideoBin) -> Result<(), String> {
        debug!(session = %self.id, "Replacing the video branch");
        let mut current = self
            .video
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let previous = std::mem::replace(&mut *current, next);
        *self
            .retired_video
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(previous.bin.clone());
        let _ = previous.src.unlink(&self.parse_sink);
        previous
            .bin
            .set_state(gst::State::Null)
            .map_err(|error| error.to_string())?;
        debug!(session = %self.id, "Stopped the previous video branch");
        self.pipeline
            .remove(&previous.bin)
            .map_err(|error| error.to_string())?;
        self.pipeline
            .add(&current.bin)
            .map_err(|error| error.to_string())?;
        self.encode_timing
            .attach(&current.encode_sink, &current.src);
        if let Some(benchmark) = &self.benchmark {
            benchmark.attach(&current.capture_src, &current.encode_sink, &current.src);
        }
        *self
            .cursor_capture
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = current.capture.clone();
        current
            .src
            .link(&self.parse_sink)
            .map_err(|error| error.to_string())?;
        let (sender, received) = mpsc::sync_channel(1);
        current
            .src
            .add_probe(gst::PadProbeType::BUFFER, move |_, _| {
                let _ = sender.try_send(());
                gst::PadProbeReturn::Remove
            });
        let bin = current.bin.clone();
        drop(current);
        bin.sync_state_with_parent()
            .map_err(|error| error.to_string())?;
        debug!(session = %self.id, "Started the replacement video branch");
        let result = received
            .recv_timeout(SETUP_TIMEOUT)
            .map_err(|_| "The replacement video path produced no H.264 frames".to_owned());
        self.retired_video
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .take();
        result
    }

    fn fallback_video(&self, reason: &str) -> Result<bool, String> {
        let settings = self.settings();
        let description = self
            .encoders
            .describe(&settings.encoder, settings.bitrate_kbps);
        let next = {
            let capture = self
                .capture
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            let capture = capture.as_ref().ok_or("Capture stopped")?;
            if !capture.fallback_to_cpu(&description) {
                return Ok(false);
            }
            warn!(session = %self.id, reason, "GPU preprocessing failed; retrying system-memory preprocessing with the same encoder");
            let size = if settings.width > 0 {
                Some(settings.size())
            } else {
                capture.size()
            };
            VideoBin::create(capture, &description, size, settings.framerate)?
        };
        warn!(
            "Session {}: retrying video with system-memory preprocessing",
            self.id
        );
        self.replace_video(next)?;
        Ok(true)
    }

    /// Why the session ended, or None while it runs.
    pub fn end_reason(&self) -> Option<EndReason> {
        self.end_reason.get().copied()
    }

    /// Stops streaming and releases the capture. Does nothing the second time.
    pub fn stop(&self) {
        if self.stopped.swap(true, Ordering::SeqCst) {
            return;
        }
        self.stop_monitor
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .take();
        // Cancellation may happen before ICE connects. Flush transport before
        // unlinking or deactivating any source pads: their in-flight pushes can
        // otherwise wait on WebRTC queues while teardown waits on their stream locks.
        self.webrtc.send_event(gst::event::FlushStart::new());
        {
            // Serialize pipeline shutdown with changes to the optional audio branch.
            let mut audio = self
                .named_audio
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            if let Some(audio) = audio.as_mut() {
                audio.stop(&self.webrtc);
            }
            // An unconnected transport can block audio's in-flight push. Its locked
            // bin stops on its own worker, but that worker cannot finish until the
            // parent transport has stopped accepting data. Stop transport before join.
            let _ = self.pipeline.set_state(gst::State::Null);
            if let Some(audio) = audio.as_mut() {
                audio.join();
            }
        }
        if let Ok(input) = &self.input {
            input.stop();
        }
        self.capture
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .take();
        if let Some(bus) = self.pipeline.bus() {
            bus.set_flushing(true);
        }
        if let Some(benchmark) = &self.benchmark {
            benchmark.finish();
        }
    }

    fn answer(
        &self,
        offer_sdp: &str,
        expected_source: Option<Resolution>,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<String, StartError> {
        // Until the first frame arrives our video pad has no caps, and webrtcbin can't match it
        // to the offer; it would answer with an unrelated, inactive transceiver.
        let video_pad = static_pad(&self.webrtc, "sink_0")?;
        // Enable repair without increasing jitter-buffer latency or adding frame queues.
        let transceiver =
            video_pad.property::<gstreamer_webrtc::WebRTCRTPTransceiver>("transceiver");
        transceiver.set_property("do-nack", true);
        self.wait_until(
            || video_pad.current_caps().is_some(),
            "No video from the capture pipeline.",
            cancelled,
        )?;
        if let Some(expected) = expected_source {
            let actual = self.source_resolution();
            if expected != actual {
                return Err(failed(format!(
                    "Expected {}×{} video but received {}×{}.",
                    expected.width, expected.height, actual.width, actual.height,
                )));
            }
        }

        self.start_named_audio();

        answer_offer(&self.webrtc, offer_sdp, self.relayed, &|| {
            cancelled() || self.end_reason().is_some()
        })
    }

    fn start_named_audio(&self) {
        let deadline = Instant::now() + AUDIO_TIMEOUT;
        let pad = {
            let mut audio = self
                .named_audio
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            let Some(audio) = audio.as_mut() else {
                return;
            };
            match audio.start(&self.pipeline, &self.webrtc) {
                Ok(pad) => pad,
                Err(reason) => {
                    self.disable_named_audio(audio, reason);
                    return;
                }
            }
        };

        loop {
            {
                let mut audio = self
                    .named_audio
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner);
                if self.audio_unavailable.get().is_some() || self.end_reason().is_some() {
                    return;
                }
                let Some(audio) = audio.as_mut() else {
                    return;
                };
                if audio.ready(&pad) {
                    audio.keep_pad = true;
                    return;
                }
                if Instant::now() >= deadline {
                    self.disable_named_audio(audio, "Timed out waiting for Opus audio");
                    return;
                }
            }
            thread::sleep(Duration::from_millis(10));
        }
    }

    fn disable_named_audio(&self, audio: &mut NamedAudio, reason: impl std::fmt::Display) {
        let reason = format!("PipeWire audio sink \"{}\": {reason}", audio.name);
        if self.audio_unavailable.set(reason.clone()).is_ok() {
            warn!("Session {}: streaming without audio: {reason}", self.id);
            audio.stop(&self.webrtc);
        }
    }

    fn wait_until(
        &self,
        condition: impl Fn() -> bool,
        timeout_message: &str,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<(), StartError> {
        let deadline = Instant::now() + SETUP_TIMEOUT;
        while !condition() {
            if cancelled() {
                return Err(failed("Session setup cancelled"));
            }
            // Fail with the pipeline's own error instead of waiting out the timeout.
            if let Some(reason) = self.end_reason() {
                return Err(failed(format!("Session ended: {reason:?}")));
            }
            if Instant::now() > deadline {
                return Err(failed(timeout_message));
            }
            thread::sleep(Duration::from_millis(10));
        }
        Ok(())
    }

    fn watch_bus(self: &Arc<Self>, owner: &Arc<StreamSession>) {
        let bus = self.pipeline.bus().expect("a pipeline has a bus");
        let session = Arc::downgrade(owner);
        thread::Builder::new()
            .name(format!("bus {}", self.id))
            .spawn(move || {
                loop {
                    let Some(session) = session.upgrade() else {
                        return;
                    };
                    let media = session
                        .media
                        .read()
                        .unwrap_or_else(std::sync::PoisonError::into_inner);
                    let Some(session) = media.as_ref() else {
                        return;
                    };
                    if session.stopped.load(Ordering::SeqCst) {
                        return;
                    }
                    // A bus message retains its source element. Acquire it only inside
                    // the media lease so teardown cannot race a queued local message.
                    let message = bus.timed_pop_filtered(
                        gst::ClockTime::from_mseconds(200),
                        &[gst::MessageType::Error, gst::MessageType::Warning],
                    );
                    if let Some(message) = message
                        && !session.handle_bus_message(&message)
                    {
                        return;
                    }
                }
            })
            .expect("could not start the bus thread");
    }

    // Returns false once the session has ended.
    fn handle_bus_message(&self, message: &gst::Message) -> bool {
        let source = message
            .src()
            .map_or_else(String::new, |source| source.name().to_string());
        if let Some(retired) = self
            .retired_video
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .as_ref()
            && message
                .src()
                .is_some_and(|source| source.has_as_ancestor(retired))
        {
            return true;
        }
        if message.src().is_some_and(|source| {
            source != self.pipeline.upcast_ref::<gst::Object>()
                && !source.has_as_ancestor(&self.pipeline)
        }) {
            return true;
        }
        // The message structure holds both the error text and the debug details.
        let details = message
            .structure()
            .map_or_else(String::new, |structure| structure.to_string());
        match message.view() {
            // SCTP carries the input channel; its association fails when the viewer closes the
            // connection. The video keeps going, and the connection monitor ends the session.
            gst::MessageView::Error(_) if source.starts_with("sctp") => {
                if let Ok(input) = &self.input {
                    input.closed(&format!("failed: {source} association ended"));
                }
                true
            }
            gst::MessageView::Warning(warning) => {
                // A frame rate change makes d3d11convert fail to renegotiate with the old input
                // caps until the capture source renegotiates upstream. It's expected and
                // recovers at once.
                let debug = warning.debug().unwrap_or_default();
                if debug.contains("gst_base_transform_reconfigure")
                    && debug.contains("not negotiated")
                {
                    debug!("Session {} renegotiating after a settings change", self.id);
                } else {
                    warn!(
                        "Session {} pipeline warning from {source}: {details}",
                        self.id
                    );
                }
                true
            }
            gst::MessageView::Error(pipeline_error) => {
                platform::exit_on_driver_mismatch();
                let error = pipeline_error.error();
                if let Some(audio) = self
                    .named_audio
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .as_mut()
                    && message.src().is_some_and(|source| audio.owns(source))
                {
                    self.disable_named_audio(audio, &error);
                    return true;
                }
                let video_error = message.src().is_some_and(|source| {
                    source.has_as_ancestor(
                        &self
                            .video
                            .lock()
                            .unwrap_or_else(std::sync::PoisonError::into_inner)
                            .bin,
                    )
                });
                if video_error {
                    let _updating = self
                        .updating
                        .lock()
                        .unwrap_or_else(std::sync::PoisonError::into_inner);
                    // A settings change may already have retired this branch while the
                    // bus thread waited for the update lock.
                    if !message.src().is_some_and(|source| {
                        source.has_as_ancestor(
                            &self
                                .video
                                .lock()
                                .unwrap_or_else(std::sync::PoisonError::into_inner)
                                .bin,
                        )
                    }) {
                        return true;
                    }
                    if self.stopped.load(Ordering::SeqCst) {
                        return false;
                    }
                    match self.fallback_video(&format!("{source}: {details}")) {
                        Ok(true) => return true,
                        Ok(false) => (),
                        Err(error) => warn!(%error, "System-memory video retry failed"),
                    }
                }
                let message = error;
                error!(
                    "Session {} pipeline error from {source}: {message} ({details})",
                    self.id
                );
                self.end(EndReason::CaptureFailed);
                false
            }
            _ => true,
        }
    }

    fn monitor_connection(self: &Arc<Self>, owner: &Arc<StreamSession>) {
        let (stop_sender, stop) = mpsc::channel::<()>();
        *self
            .stop_monitor
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(stop_sender);
        let session = Arc::downgrade(owner);
        let mut connect_deadline = Some(Instant::now() + CONNECT_TIMEOUT);
        let mut disconnected_since = None;
        thread::Builder::new()
            .name(format!("connection {}", self.id))
            .spawn(move || {
                // Checks every second until stop() drops the sender.
                while let Err(RecvTimeoutError::Timeout) = stop.recv_timeout(Duration::from_secs(1))
                {
                    let Some(session) = session.upgrade() else {
                        return;
                    };
                    let media = session
                        .media
                        .read()
                        .unwrap_or_else(std::sync::PoisonError::into_inner);
                    let Some(session) = media.as_ref() else {
                        return;
                    };
                    if !session.check_connection(&mut connect_deadline, &mut disconnected_since) {
                        return;
                    }
                }
            })
            .expect("could not start the connection monitor");
    }

    // Returns false once the session has ended.
    fn check_connection(
        &self,
        connect_deadline: &mut Option<Instant>,
        disconnected_since: &mut Option<Instant>,
    ) -> bool {
        use WebRTCPeerConnectionState::{Closed, Connected, Disconnected, Failed};

        let state = self
            .webrtc
            .property::<WebRTCPeerConnectionState>("connection-state");
        if state == Connected {
            *connect_deadline = None;
        }
        if state == Disconnected {
            disconnected_since.get_or_insert_with(Instant::now);
        } else {
            *disconnected_since = None;
        }

        let never_connected = connect_deadline.is_some_and(|deadline| Instant::now() > deadline);
        let lost_too_long =
            disconnected_since.is_some_and(|since| since.elapsed() > DISCONNECT_GRACE);
        if !(matches!(state, Failed | Closed) || lost_too_long || never_connected) {
            return true;
        }
        let reason = if never_connected {
            format!("Viewer did not connect (connection {state:?})")
        } else {
            format!("Connection {state:?}")
        };
        info!("Session {} ended: {reason}", self.id);
        self.end(EndReason::ConnectionLost);
        false
    }

    // The session can end during setup, before ViewerSessions makes it current. Recording the
    // reason first lets setup and ViewerSessions see it either way.
    fn end(&self, reason: EndReason) {
        if self.end_reason.set(reason).is_err() {
            return;
        }
        if !self.stopped.load(Ordering::SeqCst) {
            // Completion may originate while an operation holds a media lease. Never
            // reenter the owner or tear down GStreamer from that callback thread.
            let ended = self.on_ended.clone();
            let id = self.id.clone();
            thread::spawn(move || ended(&id, reason));
        }
    }
}

impl Drop for SessionMedia {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(all(test, target_os = "linux"))]
mod rate_tests {
    use super::*;

    #[test]
    fn rate_updates_and_stop_release_media_while_session_is_retained() {
        gst::init().unwrap();
        let pipeline = gst::Pipeline::new();
        let bin = gst::parse::bin_from_description(
            "appsrc name=capture is-live=true format=time caps=video/x-raw,format=BGRx,width=320,height=240,framerate=0/1 ! videorate drop-only=true skip-to-first=true ! capsfilter name=rate caps-change-mode=delayed caps=video/x-raw,framerate=60/1 ! videoconvert ! capsfilter name=output caps=video/x-raw,format=NV12 ! identity name=encode_input ! x264enc name=encoder tune=zerolatency speed-preset=ultrafast", true
        ).unwrap();
        let source = by_name(&bin, "capture").unwrap();
        let encoder = by_name(&bin, "encoder").unwrap();
        let src = static_pad(&bin, "src").unwrap();
        let video = VideoBin {
            capture: source.clone(),
            capture_src: static_pad(&source, "src").unwrap(),
            encode_sink: static_pad(&by_name(&bin, "encode_input").unwrap(), "sink").unwrap(),
            output_src: static_pad(&by_name(&bin, "output").unwrap(), "src").unwrap(),
            encoder: encoder.clone(),
            src: src.clone(),
            bin: bin.clone(),
        };
        let sink = gst::ElementFactory::make("fakesink")
            .name("test_transport")
            .property("sync", false)
            .property("async", false)
            .build()
            .unwrap();
        pipeline.add_many([bin.upcast_ref(), &sink]).unwrap();
        let parse_sink = static_pad(&sink, "sink").unwrap();
        src.link(&parse_sink).unwrap();
        let (send, frames) = mpsc::sync_channel(1000);
        parse_sink.add_probe(gst::PadProbeType::BUFFER, move |pad, _| {
            let fps = pad
                .current_caps()
                .unwrap()
                .structure(0)
                .unwrap()
                .get::<gst::Fraction>("framerate")
                .unwrap()
                .numer();
            let _ = send.try_send(fps);
            gst::PadProbeReturn::Ok
        });
        let config = StreamConfig::default();
        let session = Arc::new(SessionMedia {
            id: "rate-test".into(),
            pipeline,
            webrtc: sink,
            relayed: false,
            source_size: Arc::new(OnceLock::from(Resolution {
                width: 320,
                height: 240,
            })),
            parse_sink,
            encoders: EncoderCatalog::test_catalog(),
            video: Mutex::new(video),
            cursor_capture: Arc::new(Mutex::new(source.clone())),
            retired_video: Mutex::new(None),
            encode_timing: Arc::new(EncodeTiming::default()),
            benchmark: None,
            settings: Arc::new(Mutex::new(StreamSettings {
                width: 320,
                height: 240,
                framerate: 60,
                bitrate_kbps: 2000,
                encoder: "x264".into(),
            })),
            updating: Mutex::new(()),
            end_reason: Arc::new(OnceLock::new()),
            on_ended: Arc::new(|_, _| {}),
            stopped: AtomicBool::new(false),
            stop_monitor: Mutex::new(None),
            input: Err("No input in this pipeline test".into()),
            touch_supported: false,
            audio_unavailable: Arc::new(OnceLock::new()),
            named_audio: Mutex::new(None),
            capture: Mutex::new(Some(platform::Capture::test_capture())),
            audio_requested: false,
        });
        session.pipeline.set_state(gst::State::Playing).unwrap();
        let owner = StreamSession::own(session.clone());
        let mut frame = 0;
        for fps in [60, 30, 60] {
            owner
                .update(
                    &StreamSettingsUpdate {
                        framerate: Some(fps),
                        ..Default::default()
                    },
                    &config,
                )
                .unwrap();
            assert_eq!(
                session
                    .video
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .capture,
                source
            );
            assert_eq!(
                session
                    .video
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .encoder,
                encoder
            );
            while frames.try_recv().is_ok() {}
            for _ in 0..120 {
                let mut buffer = gst::Buffer::with_size(320 * 240 * 4).unwrap();
                buffer
                    .get_mut()
                    .unwrap()
                    .set_pts(gst::ClockTime::from_nseconds(frame * 1_000_000_000 / 60));
                frame += 1;
                assert_eq!(
                    source.emit_by_name::<gst::FlowReturn>("push-buffer", &[&buffer]),
                    gst::FlowReturn::Ok
                );
            }
            let deadline = Instant::now() + Duration::from_secs(2);
            loop {
                let observed = frames
                    .recv_timeout(deadline.saturating_duration_since(Instant::now()))
                    .unwrap();
                if observed == fps {
                    break;
                }
            }
            assert_eq!(session.settings().framerate, fps);
        }
        let (audio, drained) = NamedAudio::blocked_transport_for_test(&session.pipeline);
        *session
            .named_audio
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(audio);
        let weak_source = source.downgrade();
        drop(session);
        let lease = owner
            .media
            .read()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let stopping = owner.clone();
        let (done, stopped) = mpsc::sync_channel(1);
        let stop = thread::spawn(move || {
            stopping.stop();
            done.send(()).unwrap();
        });
        let deadline = Instant::now() + Duration::from_secs(2);
        while !owner.closing.load(Ordering::SeqCst) {
            assert!(Instant::now() < deadline);
            thread::yield_now();
        }
        assert!(matches!(
            stopped.recv_timeout(Duration::from_millis(25)),
            Err(RecvTimeoutError::Timeout)
        ));
        let late = owner.clone();
        let late_config = config.clone();
        let update =
            thread::spawn(move || late.update(&StreamSettingsUpdate::default(), &late_config));
        drop(lease);
        stopped.recv_timeout(Duration::from_secs(2)).unwrap();
        stop.join().unwrap();
        assert!(
            drained.load(Ordering::SeqCst),
            "Audio teardown waited before transport could flush"
        );
        assert!(matches!(update.join().unwrap(), Err(UpdateError::Stopped)));
        assert_eq!(source.current_state(), gst::State::Null);
        drop(source);
        drop(encoder);
        drop(bin);
        drop(src);
        assert!(
            weak_source.upgrade().is_none(),
            "Stopped retained session still owns capture"
        );
        assert!(matches!(
            owner.update(&StreamSettingsUpdate::default(), &config),
            Err(UpdateError::Stopped)
        ));
        owner.stop();
    }
}
