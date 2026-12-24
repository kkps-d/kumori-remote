//! Cached device capabilities. Resource ownership and serialization belong to ViewerSessions.

use std::sync::Mutex;

use gstreamer as gst;
use gstreamer::prelude::*;
use serde::Serialize;
use tracing::warn;

use crate::config::CaptureConfig;
use crate::encoders::{EncoderInventory, EncoderOption};
use crate::input::InputChannel;
use crate::pipeline::{by_name, static_pad};
use crate::platform;
use crate::stream_settings::{Resolution, StreamConfig};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CapabilityEncoder {
    id: &'static str,
    label: &'static str,
    available: Option<bool>,
    unavailable_reason: Option<String>,
}

impl From<&EncoderOption> for CapabilityEncoder {
    fn from(option: &EncoderOption) -> Self {
        Self {
            id: option.id,
            label: option.label,
            available: (!option.unresolved).then_some(option.available),
            unavailable_reason: if option.unresolved {
                None
            } else {
                option.unavailable_reason.clone()
            },
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Codecs {
    video: [&'static str; 1],
    audio: [&'static str; 1],
}

#[derive(Debug, Clone, Serialize)]
pub struct ResolutionCeiling {
    width: Option<i32>,
    height: Option<i32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfiguredLimits {
    max_resolution: ResolutionCeiling,
    framerate: i32,
    bitrate_kbps: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Defaults {
    framerate: i32,
    bitrate_kbps: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    protocol_version: u8,
    codecs: Codecs,
    input_messages: [&'static str; 10],
    configured_limits: ConfiguredLimits,
    defaults: Defaults,
    session_events: &'static str,
    pub source: Option<Resolution>,
    pub encoders: Option<Vec<CapabilityEncoder>>,
    pub audio_available: Option<bool>,
    pub input_available: Option<bool>,
    pub touch_supported: Option<bool>,
    pub gamepad_supported: Option<bool>,
    pub audio_unavailable_reason: Option<String>,
    pub input_unavailable_reason: Option<String>,
}

impl Capabilities {
    pub fn unresolved(&self) -> bool {
        self.source.is_none()
            || self.encoders_unresolved()
            || self.audio_available.is_none()
            || self.input_available.is_none()
            || self.touch_supported.is_none()
    }

    fn encoders_unresolved(&self) -> bool {
        self.encoders
            .as_ref()
            .is_none_or(|encoders| encoders.iter().any(|encoder| encoder.available.is_none()))
    }

    pub fn observe_video(&mut self, source: Resolution, encoders: &[EncoderOption]) {
        self.source = Some(source);
        self.encoders = Some(encoders.iter().map(CapabilityEncoder::from).collect());
    }

    fn resolve_encoders(&mut self, options: &[EncoderOption]) {
        let checked: Vec<_> = options.iter().map(CapabilityEncoder::from).collect();
        if let Some(cached) = self.encoders.as_mut() {
            for encoder in cached
                .iter_mut()
                .filter(|encoder| encoder.available.is_none())
            {
                if let Some(checked) = checked.iter().find(|checked| checked.id == encoder.id) {
                    *encoder = checked.clone();
                }
            }
        } else {
            self.encoders = Some(checked);
        }
    }

    pub fn observe_input(&mut self, reason: Option<String>, touch: bool) {
        self.input_available = Some(reason.is_none());
        self.input_unavailable_reason = reason;
        self.touch_supported = Some(touch);
    }
}

pub struct CapabilityService {
    snapshot: Mutex<(u64, Capabilities)>,
}

impl CapabilityService {
    pub fn new(config: &StreamConfig) -> Self {
        Self {
            snapshot: Mutex::new((
                0,
                Capabilities {
                    protocol_version: 1,
                    codecs: Codecs {
                        video: ["H264"],
                        audio: ["opus"],
                    },
                    input_messages: [
                        "move",
                        "moveBy",
                        "button",
                        "wheel",
                        "key",
                        "touch",
                        "releaseAll",
                        "cursor",
                        "gamepad",
                        "gamepadProfile",
                    ],
                    configured_limits: ConfiguredLimits {
                        max_resolution: ResolutionCeiling {
                            width: config.max_res_w_px,
                            height: config.max_res_h_px,
                        },
                        framerate: config.max_fps,
                        bitrate_kbps: config.max_bitrate_kbps,
                    },
                    defaults: Defaults {
                        framerate: config.default_fps,
                        bitrate_kbps: config.default_bitrate_kbps,
                    },
                    session_events: "sse",
                    source: None,
                    encoders: None,
                    audio_available: None,
                    input_available: None,
                    touch_supported: None,
                    gamepad_supported: None,
                    audio_unavailable_reason: None,
                    input_unavailable_reason: None,
                },
            )),
        }
    }

    pub fn snapshot(&self) -> Capabilities {
        self.snapshot.lock().unwrap().1.clone()
    }
    pub fn revision(&self) -> u64 {
        self.snapshot.lock().unwrap().0
    }

    pub fn update(&self, update: impl FnOnce(&mut Capabilities)) {
        let mut cached = self.snapshot.lock().unwrap();
        update(&mut cached.1);
        cached.0 += 1;
    }

    // Called with the setup gate held, while no stream owns capture resources.
    pub fn probe(
        &self,
        inventory: &EncoderInventory,
        config: &StreamConfig,
        capture_config: Option<&CaptureConfig>,
    ) {
        let mut snapshot = self.snapshot();
        snapshot.gamepad_supported = Some(crate::input::gamepad::GamepadBridge::supported());
        if snapshot.input_available.is_none() || snapshot.touch_supported.is_none() {
            let (input, touch) = InputChannel::probe(capture_config);
            snapshot.observe_input(input.err(), touch);
        }
        if snapshot.audio_available.is_none() {
            let reason = probe_audio(capture_config).err();
            snapshot.audio_available = Some(reason.is_none());
            snapshot.audio_unavailable_reason = reason;
        }
        // Store independent checks before a possibly unanswered authorization dialog.
        self.update(|cached| *cached = snapshot.clone());
        if snapshot.source.is_none() || snapshot.encoders_unresolved() {
            match platform::Capture::open(capture_config) {
                Ok(capture) => {
                    if snapshot.source.is_none() {
                        match probe_capture(&capture, config.default_fps) {
                            Ok(source) => snapshot.source = Some(source),
                            Err(error) => warn!("Capture capability check: {error}"),
                        }
                    }
                    match inventory.for_capture(&capture, config) {
                        Ok(encoders) => snapshot.resolve_encoders(encoders.options()),
                        Err(error) => warn!("Encoder capability check: {error}"),
                    }
                }
                // Failed authorization leaves capture-dependent information unresolved.
                Err(error) => warn!("Capture capability check: {error}"),
            }
        }
        self.update(|cached| *cached = snapshot);
    }
}

fn probe_capture(capture: &platform::Capture, framerate: i32) -> Result<Resolution, String> {
    let pipeline = gst::parse::launch(&format!(
        "{} ! fakesink name=probe sync=false",
        capture.description(framerate)
    ))
    .map_err(|error| error.to_string())?
    .downcast::<gst::Pipeline>()
    .map_err(|_| "Invalid capture probe")?;
    let source = by_name(&pipeline, "capture")?;
    capture.attach(&source);
    let pad = static_pad(&source, "src")?;
    let result = crate::pipeline::probe_first_buffer(
        &pipeline,
        &static_pad(&by_name(&pipeline, "probe")?, "sink")?,
    );
    let size = pad.current_caps().and_then(|caps| {
        let structure = caps.structure(0)?;
        Some(Resolution {
            width: structure.get("width").ok()?,
            height: structure.get("height").ok()?,
        })
    });
    let _ = pipeline.set_state(gst::State::Null);
    result?;
    size.or_else(|| capture.size())
        .ok_or_else(|| "Capture size is unknown".into())
}

fn probe_audio(capture: Option<&CaptureConfig>) -> Result<(), String> {
    if let Some(reason) = platform::audio_unavailable() {
        return Err(reason.into());
    }
    let source = match capture {
        Some(config) => {
            let sink = config
                .pipewire_audio_sink
                .as_deref()
                .ok_or("Named PipeWire capture has no audio sink configured")?;
            let pipeline = gst::parse::launch(&format!(
                "{} ! fakesink name=probe sync=false",
                crate::pipeline::audio_rtp_description(crate::named_audio::SOURCE, 111)
            ))
            .map_err(|error| error.to_string())?
            .downcast::<gst::Pipeline>()
            .map_err(|_| "Invalid audio probe")?;
            by_name(&pipeline, "game_audio_source")?.set_property("target-object", sink);
            return finish_audio_probe(pipeline);
        }
        None => crate::pipeline::audio_rtp_description(&platform::audio_capture(), 111),
    };
    let pipeline = gst::parse::launch(&format!("{source} ! fakesink name=probe sync=false"))
        .map_err(|error| error.to_string())?
        .downcast::<gst::Pipeline>()
        .map_err(|_| "Invalid audio probe")?;
    finish_audio_probe(pipeline)
}

fn finish_audio_probe(pipeline: gst::Pipeline) -> Result<(), String> {
    let result = crate::pipeline::probe_first_buffer(
        &pipeline,
        &static_pad(&by_name(&pipeline, "probe")?, "sink")?,
    );
    let _ = pipeline.set_state(gst::State::Null);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transient_encoder_results_remain_unknown_until_a_successful_probe() {
        let mut snapshot = CapabilityService::new(&StreamConfig::default()).snapshot();
        snapshot.source = Some(Resolution {
            width: 1920,
            height: 1080,
        });
        let mut encoder = EncoderOption {
            id: "va",
            label: "VA-API",
            available: false,
            unresolved: true,
            unavailable_reason: Some("Waiting for frames".into()),
        };
        snapshot.resolve_encoders(&[encoder.clone()]);
        assert!(snapshot.encoders_unresolved());
        assert_eq!(snapshot.encoders.as_ref().unwrap()[0].available, None);
        encoder.available = true;
        encoder.unresolved = false;
        encoder.unavailable_reason = None;
        snapshot.resolve_encoders(&[encoder]);
        assert!(!snapshot.encoders_unresolved());
        assert_eq!(snapshot.encoders.as_ref().unwrap()[0].available, Some(true));
    }

    #[test]
    fn timeout_preserves_independent_results_and_unknown_video() {
        let service = CapabilityService::new(&StreamConfig::default());
        service.update(|snapshot| snapshot.observe_input(Some("Permission denied".into()), false));
        let snapshot = service.snapshot();
        assert!(snapshot.unresolved());
        assert!(snapshot.source.is_none());
        assert!(snapshot.encoders.is_none());
        assert_eq!(snapshot.input_available, Some(false));
        assert_eq!(
            snapshot.input_unavailable_reason.as_deref(),
            Some("Permission denied")
        );
        let value = serde_json::to_value(snapshot).unwrap();
        assert!(value["configuredLimits"]["maxResolution"]["width"].is_null());
        assert!(value["audioAvailable"].is_null());
        assert_eq!(value["protocolVersion"], 1);
    }
    #[test]
    fn unresolved_encoder_does_not_claim_unavailability() {
        let option = EncoderOption {
            id: "nvenc",
            label: "NVENC",
            available: false,
            unresolved: true,
            unavailable_reason: Some("GPU is unknown".into()),
        };
        let capability = CapabilityEncoder::from(&option);
        assert!(capability.available.is_none());
        assert!(capability.unavailable_reason.is_none());
        let service = CapabilityService::new(&StreamConfig::default());
        service.update(|snapshot| {
            snapshot.observe_video(
                Resolution {
                    width: 1920,
                    height: 1080,
                },
                &[option],
            )
        });
        assert!(service.snapshot().encoders_unresolved());
    }
    #[test]
    fn deferred_encoder_checks_preserve_known_results() {
        let service = CapabilityService::new(&StreamConfig::default());
        let known = EncoderOption {
            id: "x264",
            label: "x264",
            available: true,
            unresolved: false,
            unavailable_reason: None,
        };
        let pending = EncoderOption {
            id: "nvenc",
            label: "NVENC",
            available: false,
            unresolved: true,
            unavailable_reason: None,
        };
        service.update(|snapshot| {
            snapshot.observe_video(
                Resolution {
                    width: 1920,
                    height: 1080,
                },
                &[known.clone(), pending.clone()],
            )
        });
        let failed = EncoderOption {
            available: false,
            unavailable_reason: Some("Transient failure".into()),
            ..known
        };
        let resolved = EncoderOption {
            available: true,
            unresolved: false,
            ..pending
        };
        service.update(|snapshot| snapshot.resolve_encoders(&[failed, resolved]));
        let snapshot = service.snapshot();
        let encoders = snapshot.encoders.unwrap();
        assert!(
            encoders
                .iter()
                .all(|encoder| encoder.available == Some(true))
        );
        assert!(
            encoders
                .iter()
                .all(|encoder| encoder.unavailable_reason.is_none())
        );
    }
}
