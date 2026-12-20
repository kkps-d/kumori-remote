//! The capture → encode → webrtcbin pipeline's description, its video bin, and helpers for
//! finding its elements and pads.

use gstreamer as gst;
use gstreamer::prelude::*;

use crate::platform;
use crate::sdp::H264Codec;
use crate::stream_settings::Resolution;

/// A replaceable capture, preprocessing and encoding branch. Its output is H.264.
pub struct VideoBin {
    pub bin: gst::Bin,
    pub src: gst::Pad,
    pub capture: gst::Element,
    pub capture_src: gst::Pad,
    pub output_src: gst::Pad,
    pub encode_sink: gst::Pad,
    pub encoder: gst::Element,
    #[cfg(windows)]
    pub encoding: gst::Bin,
}

impl VideoBin {
    pub fn create(
        capture: &platform::Capture,
        encoder: &str,
        size: Option<Resolution>,
        framerate: i32,
    ) -> Result<Self, String> {
        let bin = capture.build_video(encoder, size, framerate)?;
        let source = by_name(&bin, "capture")?;
        capture.attach(&source);
        Ok(Self {
            src: static_pad(&bin, "src")?,
            capture_src: static_pad(&source, "src")?,
            output_src: static_pad(&by_name(&bin, "output")?, "src")?,
            encode_sink: static_pad(&by_name(&bin, "encode_input")?, "sink")?,
            encoder: by_name(&bin, "encoder")?,
            #[cfg(windows)]
            encoding: by_name(&bin, "encoding")?
                .downcast::<gst::Bin>()
                .map_err(|_| "Invalid encoder bin")?,
            capture: source,
            bin,
        })
    }
}

pub(crate) const H264_CONSTRAINED_BASELINE_CAPS: &str =
    "video/x-h264,profile=(string)constrained-baseline";

#[cfg(target_os = "linux")]
#[cfg(test)]
pub fn probe_encoder(encoder: &str, size: Resolution, framerate: i32) -> Result<(), String> {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};

    let caps = platform::output_caps(Some(size), framerate);
    let pipeline = gst::parse::launch(&format!(
        "videotestsrc num-buffers=4 ! {caps},framerate={framerate}/1 ! {encoder} ! \
         h264parse ! {H264_CONSTRAINED_BASELINE_CAPS} ! fakesink name=probe_sink sync=false"
    ))
    .map_err(|error| error.to_string())?
    .downcast::<gst::Pipeline>()
    .map_err(|_| "Invalid encoder probe pipeline")?;
    let received = Arc::new(AtomicBool::new(false));
    let saw_buffer = received.clone();
    static_pad(&by_name(&pipeline, "probe_sink")?, "sink")?.add_probe(
        gst::PadProbeType::BUFFER,
        move |_, _| {
            saw_buffer.store(true, Ordering::Relaxed);
            gst::PadProbeReturn::Remove
        },
    );
    let bus = pipeline
        .bus()
        .ok_or("No bus on the encoder probe pipeline")?;
    let started = pipeline.set_state(gst::State::Playing).is_ok();
    let timeout = if started {
        gst::ClockTime::from_seconds(2)
    } else {
        gst::ClockTime::ZERO
    };
    let message =
        bus.timed_pop_filtered(timeout, &[gst::MessageType::Eos, gst::MessageType::Error]);
    let stopped = pipeline.set_state(gst::State::Null);
    match message.as_ref().map(|message| message.view()) {
        Some(gst::MessageView::Error(error)) => Err(error.error().to_string()),
        Some(gst::MessageView::Eos(_)) if received.load(Ordering::Relaxed) => {
            stopped.map(|_| ()).map_err(|error| error.to_string())
        }
        Some(gst::MessageView::Eos(_)) => Err("The encoder produced no H.264 frames".into()),
        _ if !started => Err("The encoder probe could not start".into()),
        _ => Err("The encoder probe timed out".into()),
    }
}

// webrtcbin matches our stream to the offer by intersecting RTP caps exactly, so the payload
// type and profile-level-id must be the browser's. Desktop resolutions need a higher H.264 level
// than browsers offer; they accept it (level-asymmetry-allowed=1), so capssetter just relabels
// the caps. The stream must actually be constrained-baseline to match that offer, even with a
// rewritten profile-level-id. Startup probes use the same constraint. A replaceable video bin
// supplies H.264 without replacing audio or webrtcbin.
pub fn pipeline_description(codec: &H264Codec, opus_payload_type: Option<u32>) -> String {
    let audio = opus_payload_type.map_or(String::new(), |payload_type| {
        format!(
            "  {} ! webrtc.",
            audio_rtp_description(&platform::audio_capture(), payload_type)
        )
    });
    // Encoders may rebase PTS (x264 uses a large offset). Normalize segments before
    // bundled RTP shares a clock synchronizer with audio; encoder timing stays upstream.
    let timeline = if cfg!(target_os = "linux") {
        "identity name=video_timeline single-segment=true ! "
    } else {
        ""
    };
    format!(
        "{timeline}h264parse name=parse ! {H264_CONSTRAINED_BASELINE_CAPS} ! \
         rtph264pay pt={payload_type} config-interval=-1 aggregate-mode=zero-latency ! \
         capssetter caps=\"application/x-rtp,profile-level-id=(string){profile_level_id}\" ! \
         webrtcbin name=webrtc bundle-policy=max-bundle{audio}",
        payload_type = codec.payload_type,
        profile_level_id = codec.profile_level_id,
    )
}

// Like video, the RTP caps use the browser's payload type.
pub fn audio_rtp_description(capture: &str, payload_type: u32) -> String {
    format!(
        "{capture} ! audioconvert ! audioresample ! audio/x-raw,rate=48000,channels=2 ! \
         opusenc bitrate=128000 frame-size=10 ! rtpopuspay pt={payload_type}"
    )
}

/// The size in a pad's caps, or 0×0 before the first frame.
pub fn caps_size(pad: &gst::Pad) -> Resolution {
    let caps = pad.current_caps();
    let structure = caps.as_ref().and_then(|caps| caps.structure(0));
    let field = |name| {
        structure
            .and_then(|structure| structure.get::<i32>(name).ok())
            .unwrap_or(0)
    };
    Resolution {
        width: field("width"),
        height: field("height"),
    }
}

pub fn by_name(bin: &impl IsA<gst::Bin>, name: &str) -> Result<gst::Element, String> {
    bin.by_name(name)
        .ok_or_else(|| format!("Element {name} not found."))
}

pub fn static_pad(element: &impl IsA<gst::Element>, name: &str) -> Result<gst::Pad, String> {
    element
        .static_pad(name)
        .ok_or_else(|| format!("Pad {name} not found."))
}

#[cfg(all(test, target_os = "linux"))]
#[test]
#[ignore = "requires the GStreamer x264 and H.264 parser runtime plugins"]
fn encoder_probe_requires_constrained_baseline_h264_output() {
    gst::init().unwrap();
    let size = Resolution {
        width: 320,
        height: 240,
    };
    let description = "x264enc tune=zerolatency speed-preset=ultrafast bitrate=1000";
    probe_encoder(description, size, 30).unwrap();
    let drops_input = format!("valve drop=true drop-mode=transform-to-gap ! {description}");
    assert!(probe_encoder(&drops_input, size, 30).is_err());
}

#[derive(Debug, Clone)]
pub enum ProbeError {
    NoData,
    Failed(String),
}

impl From<String> for ProbeError {
    fn from(message: String) -> Self {
        Self::Failed(message)
    }
}
impl From<&str> for ProbeError {
    fn from(message: &str) -> Self {
        Self::Failed(message.into())
    }
}
impl std::fmt::Display for ProbeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NoData => f.write_str("Capture is not producing frames yet"),
            Self::Failed(message) => f.write_str(message),
        }
    }
}

pub fn probe_first_buffer(pipeline: &gst::Pipeline, pad: &gst::Pad) -> Result<(), String> {
    probe_first_buffer_status(pipeline, pad).map_err(|error| error.to_string())
}

pub fn probe_first_buffer_status(
    pipeline: &gst::Pipeline,
    pad: &gst::Pad,
) -> Result<(), ProbeError> {
    probe_first_buffer_cancellable(pipeline, pad, &|| false)
}

pub fn probe_first_buffer_cancellable(
    pipeline: &gst::Pipeline,
    pad: &gst::Pad,
    cancelled: &dyn Fn() -> bool,
) -> Result<(), ProbeError> {
    if cancelled() {
        return Err(ProbeError::Failed("Encoder setup cancelled".into()));
    }
    let (sender, receiver) = std::sync::mpsc::channel();
    pad.add_probe(gst::PadProbeType::BUFFER, move |_, _| {
        let _ = sender.send(());
        gst::PadProbeReturn::Remove
    });
    if pipeline.set_state(gst::State::Playing).is_err() {
        let error = pipeline
            .bus()
            .and_then(|bus| bus.pop_filtered(&[gst::MessageType::Error]))
            .and_then(|message| match message.view() {
                gst::MessageView::Error(error) => Some(format!(
                    "{} ({})",
                    error.error(),
                    error.debug().unwrap_or_default()
                )),
                _ => None,
            });
        return Err(ProbeError::Failed(
            error.unwrap_or_else(|| "Probe could not start".into()),
        ));
    }
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
    loop {
        if cancelled() {
            return Err(ProbeError::Failed("Encoder setup cancelled".into()));
        }
        if let Some(message) = pipeline
            .bus()
            .and_then(|bus| bus.pop_filtered(&[gst::MessageType::Error]))
            && let gst::MessageView::Error(error) = message.view()
        {
            return Err(ProbeError::Failed(error.error().to_string()));
        }
        if std::time::Instant::now() >= deadline {
            return Err(ProbeError::NoData);
        }
        match receiver.recv_timeout(std::time::Duration::from_millis(10)) {
            Ok(()) => return Ok(()),
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => (),
            Err(_) => return Err(ProbeError::Failed("Encoder probe stopped".into())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_silent_probe_is_transient_but_a_pipeline_error_is_permanent() {
        gst::init().unwrap();
        for (description, transient) in [
            ("appsrc ! fakesink name=probe", true),
            (
                "videotestsrc ! identity error-after=1 ! fakesink name=probe",
                false,
            ),
        ] {
            let pipeline = gst::parse::launch(description)
                .unwrap()
                .downcast::<gst::Pipeline>()
                .unwrap();
            let result = probe_first_buffer_status(
                &pipeline,
                &static_pad(&by_name(&pipeline, "probe").unwrap(), "sink").unwrap(),
            );
            let _ = pipeline.set_state(gst::State::Null);
            assert_eq!(matches!(result, Err(ProbeError::NoData)), transient);
            assert!(result.is_err());
        }
    }

    #[test]
    fn transport_uses_the_offered_codec_and_platform_audio() {
        let codec = H264Codec {
            payload_type: 106,
            profile_level_id: "42e01f".into(),
        };
        let video = pipeline_description(&codec, None);
        assert!(video.contains(
            "h264parse name=parse ! video/x-h264,profile=(string)constrained-baseline !"
        ));
        assert_eq!(
            video.contains("single-segment=true"),
            cfg!(target_os = "linux")
        );
        assert!(video.contains("rtph264pay pt=106"));
        assert!(video.contains("profile-level-id=(string)42e01f"));
        let audio = pipeline_description(&codec, Some(111));
        assert!(audio.contains(&platform::audio_capture()));
        assert!(audio.contains("rtpopuspay pt=111"));
    }
    #[test]
    fn video_timeline_normalizes_rebased_encoder_timestamps() {
        gst::init().unwrap();
        let pipeline = gst::parse::launch(
            "appsrc name=source format=time handle-segment-change=true ! \
             identity single-segment=true ! fakesink name=sink sync=false",
        )
        .unwrap()
        .downcast::<gst::Pipeline>()
        .unwrap();
        let (sender, received) = std::sync::mpsc::channel();
        static_pad(&by_name(&pipeline, "sink").unwrap(), "sink")
            .unwrap()
            .add_probe(gst::PadProbeType::BUFFER, move |_, info| {
                let _ = sender.send(info.buffer().unwrap().pts());
                gst::PadProbeReturn::Ok
            });
        pipeline.set_state(gst::State::Playing).unwrap();
        let source = by_name(&pipeline, "source").unwrap();
        for (start, running_time) in [(0, 5), (3_600_000, 6), (0, 7)] {
            let mut segment = gst::FormattedSegment::<gst::ClockTime>::new();
            segment.set_start(gst::ClockTime::from_seconds(start));
            let mut buffer = gst::Buffer::with_size(1).unwrap();
            buffer
                .get_mut()
                .unwrap()
                .set_pts(gst::ClockTime::from_seconds(start + running_time));
            let sample = gst::Sample::builder()
                .buffer(&buffer)
                .segment(&segment)
                .build();
            assert_eq!(
                source.emit_by_name::<gst::FlowReturn>("push-sample", &[&sample]),
                gst::FlowReturn::Ok
            );
            assert_eq!(
                received
                    .recv_timeout(std::time::Duration::from_secs(2))
                    .unwrap(),
                Some(gst::ClockTime::from_seconds(running_time))
            );
        }
        pipeline.set_state(gst::State::Null).unwrap();
    }
}

#[cfg(test)]
mod cancellation_tests {
    use super::*;
    #[test]
    fn stalled_probe_observes_cancellation_before_its_frame_timeout() {
        use std::sync::Arc;
        use std::sync::atomic::{AtomicBool, Ordering};
        gst::init().unwrap();
        let pipeline = gst::parse::launch("appsrc ! fakesink name=probe")
            .unwrap()
            .downcast::<gst::Pipeline>()
            .unwrap();
        let pad = static_pad(&by_name(&pipeline, "probe").unwrap(), "sink").unwrap();
        let cancelled = Arc::new(AtomicBool::new(false));
        let signal = cancelled.clone();
        let stop = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(25));
            signal.store(true, Ordering::SeqCst);
        });
        let started = std::time::Instant::now();
        let result =
            probe_first_buffer_cancellable(&pipeline, &pad, &|| cancelled.load(Ordering::SeqCst));
        let elapsed = started.elapsed();
        let _ = pipeline.set_state(gst::State::Null);
        stop.join().unwrap();
        assert!(
            matches!(result, Err(ProbeError::Failed(message)) if message.contains("cancelled"))
        );
        assert!(
            elapsed < std::time::Duration::from_millis(500),
            "stalled probe did not cancel: {elapsed:?}"
        );
    }

    #[test]
    fn cancelled_probe_exits_before_starting_pipeline() {
        gst::init().unwrap();
        let pipeline = gst::parse::launch("videotestsrc is-live=true ! fakesink name=probe")
            .unwrap()
            .downcast::<gst::Pipeline>()
            .unwrap();
        let pad = static_pad(&by_name(&pipeline, "probe").unwrap(), "sink").unwrap();
        let started = std::time::Instant::now();
        assert!(matches!(
            probe_first_buffer_cancellable(&pipeline, &pad, &|| true),
            Err(ProbeError::Failed(_))
        ));
        assert!(started.elapsed() < std::time::Duration::from_millis(100));
        assert_eq!(pipeline.current_state(), gst::State::Null);
    }
}
