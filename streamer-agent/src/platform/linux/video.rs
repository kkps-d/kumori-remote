//! Capture memory and preprocessing are selected together with the encoder.

use gstreamer as gst;
use gstreamer::prelude::*;
use gstreamer_gl as gst_gl;
use gstreamer_gl::prelude::*;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use super::Capture;
use crate::pipeline::{
    H264_CONSTRAINED_BASELINE_CAPS, ProbeError, by_name, probe_first_buffer_cancellable, static_pad,
};
use crate::stream_settings::Resolution;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum VideoMode {
    #[default]
    Auto,
    Gpu,
    Cpu,
}

impl VideoMode {
    pub fn from_env() -> Result<Self, String> {
        match std::env::var("KUMORI_LINUX_VIDEO_PATH") {
            Ok(value) => Self::parse(&value),
            Err(std::env::VarError::NotPresent) => Ok(Self::Auto),
            Err(_) => Err("KUMORI_LINUX_VIDEO_PATH must be auto, gpu, or cpu".into()),
        }
    }

    fn parse(value: &str) -> Result<Self, String> {
        match value {
            "auto" => Ok(Self::Auto),
            "gpu" => Ok(Self::Gpu),
            "cpu" => Ok(Self::Cpu),
            _ => Err("KUMORI_LINUX_VIDEO_PATH must be auto, gpu, or cpu".into()),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum VideoPath {
    Cpu,
    Gl,
    Va(String),
}

impl VideoPath {
    pub fn name(&self) -> &'static str {
        match self {
            Self::Cpu => "system-memory",
            Self::Gl => "DMA-BUF/OpenGL",
            Self::Va(_) => "DMA-BUF/VA-API",
        }
    }

    pub fn is_gpu(&self) -> bool {
        !matches!(self, Self::Cpu)
    }

    pub fn output_caps(&self, size: Option<Resolution>) -> String {
        let memory = match self {
            Self::Cpu => "",
            Self::Gl => "(memory:GLMemory)",
            Self::Va(_) => "(memory:VAMemory)",
        };
        let size = size.map_or(String::new(), |size| {
            format!(",width={},height={}", size.width, size.height)
        });
        format!("video/x-raw{memory},format=NV12{size}")
    }

    pub fn processing(&self) -> String {
        match self {
            Self::Cpu => "videoconvert ! videoscale".into(),
            // Requiring RGBA 2D import excludes NVIDIA's unsupported linear per-plane path.
            // The capture producer negotiates a native modifier accepted by EGL.
            Self::Gl => "glupload ! video/x-raw(memory:GLMemory),format=RGBA,texture-target=2D ! \
                glcolorscale name=scale ! video/x-raw(memory:GLMemory),format=RGBA,texture-target=2D ! glcolorconvert"
                .into(),
            Self::Va(factory) => factory.clone(),
        }
    }

    pub fn gpu(capture: &Capture, encoder: &str) -> Result<Self, String> {
        let factory = encoder_factory(encoder);
        if factory.starts_with("nvh264") {
            for name in ["glupload", "glcolorconvert", "glcolorscale"] {
                if gst::ElementFactory::find(name).is_none() {
                    return Err(format!("The GPU capture path needs {name}"));
                }
            }
            return Ok(Self::Gl);
        }
        if factory.starts_with("va") && factory.contains("h264") {
            let gpu = capture.gpu().ok_or("Couldn't identify the capture GPU")?;
            let pattern = regex::Regex::new(r"^va(renderD\d+)?postproc$").unwrap();
            let factory = gst::Registry::get()
                .features(gst::ElementFactory::static_type())
                .into_iter()
                .filter_map(|feature| feature.downcast::<gst::ElementFactory>().ok())
                .find(|factory| pattern.is_match(&factory.name()) && super::runs_on(factory, &gpu))
                .ok_or("No VA postprocessor matched the capture GPU")?;
            return Ok(Self::Va(factory.name().to_string()));
        }
        Err("GPU preprocessing requires a supported hardware encoder".into())
    }

    fn configure(&self, bin: &gst::Bin, capture: &Capture) -> Result<(), String> {
        if matches!(self, Self::Gl) {
            let display = capture.gl_display()?;
            display.filter_gl_api(gst_gl::GLAPI::OPENGL3);
            let mut context = gst::Context::new("gst.gl.GLDisplay", true);
            context.get_mut().unwrap().set_gl_display(&display);
            bin.set_context(&context);
        }
        Ok(())
    }
}

pub fn encoder_factory(description: &str) -> &str {
    description.split_whitespace().next().unwrap_or("")
}

pub fn build(
    capture: &Capture,
    encoder: &str,
    size: Option<Resolution>,
    framerate: i32,
    path: &VideoPath,
) -> Result<gst::Bin, String> {
    let bin = gst::parse::bin_from_description(
        &capture.describe_video(encoder, size, framerate, path),
        true,
    )
    .map_err(|error| error.to_string())?;
    path.configure(&bin, capture)?;
    // A failed source can emit EOS after posting its bus error. Session recovery owns
    // this live branch's lifetime; EOS would permanently close the retained transport
    // before a replacement can feed it. Explicit session shutdown stops the pipeline.
    static_pad(&bin, "src")?.add_probe(gst::PadProbeType::EVENT_DOWNSTREAM, |_, info| {
        if info
            .event()
            .is_some_and(|event| event.type_() == gst::EventType::Eos)
        {
            gst::PadProbeReturn::Drop
        } else {
            gst::PadProbeReturn::Ok
        }
    });
    Ok(bin)
}

pub fn probe(
    capture: &Capture,
    encoder: &str,
    size: Resolution,
    framerate: i32,
    path: &VideoPath,
    cancelled: &dyn Fn() -> bool,
) -> Result<(), ProbeError> {
    let pipeline = gst::parse::launch(&format!(
        "h264parse name=probe_parse ! {H264_CONSTRAINED_BASELINE_CAPS} ! \
         fakesink name=probe sync=false"
    ))
    .map_err(|error| error.to_string())?
    .downcast::<gst::Pipeline>()
    .map_err(|_| "Invalid video probe pipeline")?;
    capture.configure_pipeline(&pipeline)?;
    let video = build(capture, encoder, Some(size), framerate, path)?;
    pipeline.add(&video).map_err(|error| error.to_string())?;
    static_pad(&video, "src")?
        .link(&static_pad(&by_name(&pipeline, "probe_parse")?, "sink")?)
        .map_err(|error| error.to_string())?;
    let result = (|| {
        let source = by_name(&pipeline, "capture")?;
        capture.attach(&source);
        let imported = Arc::new(AtomicBool::new(false));
        let gpu_input = Arc::new(AtomicBool::new(false));
        if path.is_gpu() {
            for (pad, valid, expected) in [
                (static_pad(&source, "src")?, imported.clone(), "dmabuf"),
                (
                    static_pad(&by_name(&pipeline, "encode_input")?, "sink")?,
                    gpu_input.clone(),
                    if matches!(path, VideoPath::Gl) {
                        "GLMemory"
                    } else {
                        "VAMemory"
                    },
                ),
            ] {
                pad.add_probe(gst::PadProbeType::BUFFER, move |_, info| {
                    if let Some(buffer) = info.buffer() {
                        let matches = buffer.n_memory() > 0
                            && (0..buffer.n_memory()).all(|index| {
                                buffer
                                    .peek_memory(index)
                                    .allocator()
                                    .is_some_and(|allocator| {
                                        allocator.memory_type().starts_with(expected)
                                    })
                            });
                        valid.store(matches, Ordering::Relaxed);
                    }
                    gst::PadProbeReturn::Remove
                });
            }
        }
        let pad = static_pad(&by_name(&pipeline, "probe")?, "sink")?;
        probe_first_buffer_cancellable(&pipeline, &pad, cancelled)?;
        if path.is_gpu()
            && (!imported.load(Ordering::Relaxed) || !gpu_input.load(Ordering::Relaxed))
        {
            return Err(
                "The video path did not retain DMA-BUF capture and GPU encoder input buffers"
                    .into(),
            );
        }
        Ok(())
    })();
    let _ = pipeline.set_state(gst::State::Null);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_misspelled_overrides_and_preserves_memory_features() {
        assert_eq!(VideoMode::parse("auto"), Ok(VideoMode::Auto));
        assert_eq!(VideoMode::parse("gpu"), Ok(VideoMode::Gpu));
        assert_eq!(VideoMode::parse("cpu"), Ok(VideoMode::Cpu));
        assert!(VideoMode::parse("GPU").is_err());
        let size = Some(Resolution {
            width: 1920,
            height: 1080,
        });
        assert_eq!(
            VideoPath::Gl.output_caps(size),
            "video/x-raw(memory:GLMemory),format=NV12,width=1920,height=1080"
        );
        assert!(
            VideoPath::Va("vapostproc".into())
                .output_caps(size)
                .contains("memory:VAMemory")
        );
        assert!(!VideoPath::Cpu.output_caps(size).contains("memory:"));
    }
}
