//! Discovers H.264 encoder factories and selects the ones the capture can use.

use std::collections::HashMap;
use std::sync::Arc;

use gstreamer as gst;
use gstreamer::prelude::*;
use regex::Regex;
use tracing::debug;
use tracing::info;

use crate::pipeline::ProbeError;
use crate::platform::{self, EncoderDefinition};
use crate::stream_settings::initial_size;
use crate::stream_settings::{SizeLimits, StreamConfig};

/// An encoder the viewer can pick, and why it can't be used if it isn't available.
#[derive(Debug, Clone)]
pub struct EncoderOption {
    pub id: &'static str,
    pub label: &'static str,
    pub available: bool,
    pub unresolved: bool,
    pub unavailable_reason: Option<String>,
}

struct Available {
    factory: String,
    limits: SizeLimits,
}

pub struct EncoderCatalog {
    available: HashMap<&'static str, Available>,
    options: Vec<EncoderOption>,
    default: Option<&'static str>,
    waiting_for_frames: bool,
}

struct EncoderCandidates {
    definition: &'static EncoderDefinition,
    factories: Vec<gst::ElementFactory>,
}

pub struct EncoderInventory {
    candidates: Vec<EncoderCandidates>,
}

impl EncoderInventory {
    /// Reads the GStreamer registry once at startup.
    pub fn discover() -> Result<Self, String> {
        let installed: Vec<gst::ElementFactory> = gst::Registry::get()
            .features(gst::ElementFactory::static_type())
            .into_iter()
            .filter_map(|feature| feature.downcast().ok())
            .collect();

        let mut candidates = Vec::new();
        for definition in platform::ENCODERS {
            let pattern = Regex::new(definition.factory_pattern).unwrap();
            let mut factories: Vec<_> = installed
                .iter()
                .filter(|factory| {
                    pattern.is_match(&factory.name()) && is_hardware(factory) == definition.on_gpu
                })
                .cloned()
                .collect();
            // The unsuffixed factory (the first adapter) before the deviceN ones.
            factories.sort_by_key(|factory| (factory.name().len(), factory.name()));
            candidates.push(EncoderCandidates {
                definition,
                factories,
            });
        }

        let installed = candidates
            .iter()
            .flat_map(|group| {
                group
                    .factories
                    .iter()
                    .map(|factory| factory.name().to_string())
            })
            .collect::<Vec<_>>();
        info!(
            "Installed H.264 encoder factories: {}",
            installed.join(", ")
        );
        Ok(Self { candidates })
    }

    pub fn for_capture(
        &self,
        capture: &platform::Capture,
        config: &StreamConfig,
    ) -> Result<Arc<EncoderCatalog>, String> {
        self.for_capture_cancellable(capture, config, &|| false)
    }
    pub fn for_capture_cancellable(
        &self,
        capture: &platform::Capture,
        config: &StreamConfig,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<Arc<EncoderCatalog>, String> {
        let gpu = capture.gpu();
        EncoderCatalog::select(
            &self.candidates,
            gpu.as_ref(),
            |definition, factory, limits| {
                if cancelled() {
                    return Err(ProbeError::Failed("Encoder setup cancelled".into()));
                }
                let source = capture.size().ok_or(ProbeError::NoData)?;
                let size = initial_size(limits, config.max_size(), Some(source)).unwrap_or(source);
                let description =
                    (definition.describe)(factory.name().as_str(), config.default_bitrate_kbps);
                let checked = platform::probe_encoder(
                    capture,
                    &description,
                    size,
                    config.default_fps,
                    cancelled,
                );
                checked.map_err(|error| {
                    debug!(factory = %factory.name(), %error, "Encoder startup check failed");
                    match error {
                        ProbeError::NoData => ProbeError::NoData,
                        ProbeError::Failed(message) => ProbeError::Failed(format!(
                            "The encoder failed its startup check: {message}"
                        )),
                    }
                })
            },
        )
        .map(Arc::new)
    }
}

impl EncoderCatalog {
    fn select(
        candidates: &[EncoderCandidates],
        gpu: Option<&platform::DisplayGpu>,
        verify: impl Fn(&EncoderDefinition, &gst::ElementFactory, SizeLimits) -> Result<(), ProbeError>,
    ) -> Result<Self, String> {
        Self::select_with(
            candidates,
            gpu.map(|gpu| gpu.description.as_str()),
            |definition, factory, limits| {
                if !definition.on_gpu {
                    return Some(verify(definition, factory, limits));
                }
                let gpu = gpu?;
                platform::runs_on(factory, gpu).then(|| verify(definition, factory, limits))
            },
        )
    }

    // For a hardware factory, a missing check result means it didn't match the capture GPU.
    fn select_with(
        candidates: &[EncoderCandidates],
        gpu: Option<&str>,
        check: impl Fn(
            &EncoderDefinition,
            &gst::ElementFactory,
            SizeLimits,
        ) -> Option<Result<(), ProbeError>>,
    ) -> Result<Self, String> {
        let mut available = HashMap::new();
        let mut options = Vec::new();
        let mut waiting_for_frames = false;
        for &EncoderCandidates {
            definition,
            ref factories,
        } in candidates
        {
            // Once NVENC has run, running any Media Foundation encoder (hardware or software)
            // makes every later NVENC session in this process fail with
            // NV_ENC_ERR_INVALID_VERSION, so they're only offered when NVENC isn't.
            if definition.id.starts_with("mf") && available.contains_key("nvenc") {
                options.push(option(
                    definition,
                    Some("Off because it breaks NVENC until the agent restarts".into()),
                ));
                continue;
            }

            if factories.is_empty() {
                options.push(option(definition, Some("Not installed".into())));
                continue;
            }
            let mut failure = None;
            let mut transient = false;
            for factory in factories {
                let limits = size_limits(factory);
                match check(definition, factory, limits) {
                    Some(Ok(())) => (),
                    Some(Err(reason)) => {
                        transient |= matches!(reason, ProbeError::NoData);
                        failure = Some(reason.to_string());
                        continue;
                    }
                    None => continue,
                }
                available.insert(
                    definition.id,
                    Available {
                        factory: factory.name().to_string(),
                        limits,
                    },
                );
                break;
            }
            if available.contains_key(definition.id) {
                options.push(option(definition, None));
            } else {
                waiting_for_frames |= transient;
                let unresolved =
                    transient || (failure.is_none() && gpu.is_none() && definition.on_gpu);
                let reason = failure.unwrap_or_else(|| match gpu {
                    Some(gpu) => format!("No encoder matched the capture GPU ({gpu})"),
                    None => "Couldn't identify the capture GPU".into(),
                });
                let mut unavailable = option(definition, Some(reason));
                unavailable.unresolved = unresolved;
                options.push(unavailable);
            }
        }

        let default = options
            .iter()
            .find(|option| option.available)
            .map(|option| option.id);
        let found: Vec<_> = options
            .iter()
            .filter_map(|option| {
                let encoder = available.get(option.id)?;
                Some(format!(
                    "{} ({}, {})",
                    option.id, encoder.factory, encoder.limits
                ))
            })
            .collect();
        let gpu = gpu.unwrap_or("unknown");
        info!("Capture GPU: {gpu}. Encoders: {}", found.join(", "));
        Ok(Self {
            available,
            options,
            default,
            waiting_for_frames,
        })
    }

    pub fn waiting_for_frames(&self) -> bool {
        self.waiting_for_frames
    }

    pub fn options(&self) -> &[EncoderOption] {
        &self.options
    }

    #[cfg(all(test, target_os = "linux"))]
    pub(crate) fn test_catalog() -> Arc<Self> {
        Arc::new(Self {
            available: HashMap::from([(
                "x264",
                Available {
                    factory: "x264enc".into(),
                    limits: SizeLimits {
                        min_width: 64,
                        min_height: 64,
                        max_width: 4096,
                        max_height: 4096,
                    },
                },
            )]),
            options: Vec::new(),
            default: Some("x264"),
            waiting_for_frames: false,
        })
    }

    /// The highest-priority available encoder.
    pub fn default(&self) -> Option<&'static str> {
        self.default
    }

    pub fn is_available(&self, id: &str) -> bool {
        self.available.contains_key(id)
    }

    pub fn label(&self, id: &str) -> &'static str {
        definition(id).label
    }

    /// The frame sizes an available encoder accepts.
    pub fn limits(&self, id: &str) -> SizeLimits {
        self.available[id].limits
    }

    /// The encoder segment for `gst::parse::bin_from_description`.
    pub fn describe(&self, id: &str, bitrate_kbps: i32) -> String {
        (definition(id).describe)(&self.available[id].factory, bitrate_kbps)
    }
}

fn definition(id: &str) -> &'static EncoderDefinition {
    platform::ENCODERS
        .iter()
        .find(|definition| definition.id == id)
        .unwrap()
}

fn option(definition: &EncoderDefinition, unavailable_reason: Option<String>) -> EncoderOption {
    EncoderOption {
        id: definition.id,
        label: definition.label,
        available: unavailable_reason.is_none(),
        unresolved: false,
        unavailable_reason,
    }
}

fn is_hardware(factory: &gst::ElementFactory) -> bool {
    factory.klass().contains("Hardware")
}

// Read from the factory rather than an instance; see platform::runs_on. Hardware encoders
// report their GPU's limits here. Every sink structure (GPU or system memory) has the same ranges.
fn size_limits(factory: &gst::ElementFactory) -> SizeLimits {
    let caps = factory
        .static_pad_templates()
        .into_iter()
        .find(|template| template.direction() == gst::PadDirection::Sink)
        .map(|template| template.caps());
    let structure = caps.as_ref().and_then(|caps| caps.structure(0));
    let range = |field| {
        structure
            .and_then(|structure| structure.get::<gst::IntRange<i32>>(field).ok())
            .map_or((1, i32::MAX), |range| (range.min(), range.max()))
    };
    let (min_width, max_width) = range("width");
    let (min_height, max_height) = range("height");
    SizeLimits {
        min_width,
        max_width,
        min_height,
        max_height,
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    fn candidates() -> Vec<EncoderCandidates> {
        gst::init().unwrap();
        let factory = gst::ElementFactory::find("fakesink").unwrap();
        platform::ENCODERS
            .iter()
            .map(|definition| EncoderCandidates {
                definition,
                factories: vec![factory.clone()],
            })
            .collect()
    }

    #[test]
    fn prefers_nvenc_when_both_hardware_encoders_pass() {
        let catalog =
            EncoderCatalog::select_with(&candidates(), Some("gpu"), |_, _, _| Some(Ok(())))
                .unwrap();
        assert_eq!(catalog.default(), Some("nvenc"));
        assert!(catalog.is_available("va"));
        assert!(catalog.is_available("x264"));
    }

    #[test]
    fn tries_va_after_nvenc_fails_and_uses_x264_when_both_fail() {
        for va_passes in [true, false] {
            let catalog =
                EncoderCatalog::select_with(&candidates(), Some("gpu"), |definition, _, _| {
                    Some(
                        if !definition.on_gpu || (definition.id == "va" && va_passes) {
                            Ok(())
                        } else {
                            Err("Startup check failed".into())
                        },
                    )
                })
                .unwrap();
            assert_eq!(
                catalog.default(),
                Some(if va_passes { "va" } else { "x264" })
            );
            assert!(!catalog.is_available("nvenc"));
            assert_eq!(
                catalog.options()[0].unavailable_reason.as_deref(),
                Some("Startup check failed")
            );
        }
    }

    #[test]
    fn explains_unknown_gpu_and_wrong_device() {
        let candidates = candidates();
        let unknown = EncoderCatalog::select(&candidates, None, |_, _, _| Ok(())).unwrap();
        assert_eq!(unknown.default(), Some("x264"));
        assert_eq!(
            unknown.options()[0].unavailable_reason.as_deref(),
            Some("Couldn't identify the capture GPU")
        );

        let wrong = EncoderCatalog::select_with(&candidates, Some("gpu"), |definition, _, _| {
            (!definition.on_gpu).then_some(Ok(()))
        })
        .unwrap();
        assert_eq!(wrong.default(), Some("x264"));
        assert_eq!(
            wrong.options()[0].unavailable_reason.as_deref(),
            Some("No encoder matched the capture GPU (gpu)")
        );
    }
    #[test]
    fn no_frames_stays_unresolved_and_a_later_probe_can_succeed() {
        let candidates = candidates();
        let pending = EncoderCatalog::select_with(&candidates, Some("gpu"), |_, _, _| {
            Some(Err(ProbeError::NoData))
        })
        .unwrap();
        assert!(pending.waiting_for_frames());
        assert!(pending.options().iter().all(|option| option.unresolved));
        assert_eq!(pending.default(), None);
        let ready =
            EncoderCatalog::select_with(&candidates, Some("gpu"), |_, _, _| Some(Ok(()))).unwrap();
        assert!(!ready.waiting_for_frames());
        assert!(ready.is_available("va"));
        assert!(ready.options().iter().all(|option| !option.unresolved));
    }

    #[test]
    fn missing_factories_are_permanent() {
        let candidates = candidates()
            .into_iter()
            .map(|mut candidate| {
                candidate.factories.clear();
                candidate
            })
            .collect::<Vec<_>>();
        let catalog = EncoderCatalog::select_with(&candidates, Some("gpu"), |_, _, _| {
            panic!("absent factory was probed")
        })
        .unwrap();
        assert_eq!(catalog.default(), None);
        assert!(!catalog.waiting_for_frames());
        assert!(catalog.options().iter().all(|option| !option.unresolved));
    }

    #[test]
    fn reports_a_completed_inventory_even_when_every_encoder_fails() {
        let catalog = EncoderCatalog::select_with(&candidates(), Some("gpu"), |_, _, _| {
            Some(Err("Cannot encode".into()))
        })
        .unwrap();
        assert_eq!(catalog.default(), None);
        assert!(!catalog.waiting_for_frames());
        assert!(catalog.options().iter().all(|option| !option.unresolved));
        assert!(catalog.options().iter().all(|option| !option.available));
        assert!(
            catalog
                .options()
                .iter()
                .all(|option| option.unavailable_reason.is_some())
        );
    }
}
