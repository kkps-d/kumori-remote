//! Screen capture through the ScreenCast portal or a named PipeWire video node.

use std::collections::HashMap;
use std::io::Write;
use std::os::fd::{AsRawFd, OwnedFd};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::pin::pin;
use std::str::FromStr;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use ashpd::desktop::screencast::{CursorMode, Screencast, SelectSourcesOptions, SourceType};
use ashpd::desktop::{PersistMode, ResponseError, Session};
use ashpd::zbus::block_on;
use futures_util::future::{self, Either};
use gstreamer as gst;
use gstreamer::prelude::*;
use tracing::{debug, info, warn};

use super::video::{self, VideoMode, VideoPath};

use super::gpu::{DisplayGpu, find_capture_gpu};
use crate::config::CaptureConfig;
use crate::pipeline::ProbeError;
use crate::stream_settings::Resolution;

// GNOME sends frames only when the screen changes; pipewiresrc resends the last one this often
// so a static screen keeps streaming.
const KEEPALIVE_MS: u32 = 100;
// How long the person at the desktop has to answer GNOME's share dialog. The viewer's offer, and
// any viewer after it, wait meanwhile.
const CONSENT_TIMEOUT: Duration = Duration::from_secs(60);

/// The capture source, held for as long as the stream runs.
pub struct Capture {
    source: CaptureSource,
    mode: VideoMode,
    paths: Mutex<HashMap<String, VideoPath>>,
    gl_display: OnceLock<Result<gstreamer_gl::GLDisplay, String>>,
}

enum CaptureSource {
    Portal(PortalCapture),
    PipeWireNode(CaptureConfig),
}

/// Dropping the portal capture ends the session and GNOME's sharing indicator.
struct PortalCapture {
    session: Session<Screencast>,
    monitor: SharedMonitor,
}

struct SharedMonitor {
    // pipewiresrc connects with a duplicate of this PipeWire remote.
    remote: OwnedFd,
    node_id: u32,
    size: Option<Resolution>,
}

impl Capture {
    #[cfg(test)]
    pub(crate) fn test_capture() -> Self {
        Self::new(
            CaptureSource::PipeWireNode(CaptureConfig {
                pipewire_node: "unused-test-source".into(),
                width_px: 320,
                height_px: 240,
                eis_socket: None,
                pipewire_cursor_socket: None,
                gaming_mouse: false,
                pipewire_audio_sink: None,
            }),
            VideoMode::Cpu,
        )
    }

    pub fn configure_pipeline(&self, pipeline: &gst::Pipeline) -> Result<(), String> {
        // A replaced PipeWire source stops its clock; transport and audio need a stable one.
        pipeline.use_clock(Some(&gst::SystemClock::obtain()));
        if matches!(&self.source, CaptureSource::PipeWireNode(_)) {
            // Named capture is unpaced so its timestamp-less keepalive can be retimed.
            // Keep the transport live without waiting for a paused capture to preroll.
            // This source produces no buffers and does no periodic work.
            let live = gst::parse::bin_from_description(
                "appsrc is-live=true format=time ! fakesink async=false sync=false",
                false,
            )
            .map_err(|error| error.to_string())?;
            pipeline.add(&live).map_err(|error| error.to_string())?;
        }
        Ok(())
    }

    /// Opens a named source or asks the portal to share a monitor. A portal request can block
    /// for up to `CONSENT_TIMEOUT`.
    pub fn open(config: Option<&CaptureConfig>) -> Result<Self, String> {
        Self::open_cancellable(config, &|| false)
    }
    pub fn open_cancellable(
        config: Option<&CaptureConfig>,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<Self, String> {
        if cancelled() {
            return Err("Capture setup cancelled".into());
        }
        let mode = VideoMode::from_env()?;
        if let Some(config) = config {
            if gst::ElementFactory::find("pipewiresrc").is_none() {
                return Err(format!(
                    "Could not capture PipeWire node \"{}\": GStreamer's PipeWire plugin is missing.",
                    config.pipewire_node
                ));
            }
            if !super::pipewire_socket().is_some_and(|socket| socket.exists()) {
                return Err(format!(
                    "Could not capture PipeWire node \"{}\": PipeWire isn't running in this session.",
                    config.pipewire_node
                ));
            }
            return Ok(Self::new(CaptureSource::PipeWireNode(config.clone()), mode));
        }

        // This executor is local to blocking setup, never the media processing path.
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .map_err(|e| e.to_string())?;
        runtime.block_on(async {
            let portal = Screencast::new().await.map_err(open_error)?;
            let session = portal
                .create_session(Default::default())
                .await
                .map_err(open_error)?;
            let shared =
                match authorization_before_deadline(share_monitor(&portal, &session), async {
                    let deadline = std::time::Instant::now() + CONSENT_TIMEOUT;
                    while !cancelled() && std::time::Instant::now() < deadline {
                        tokio::time::sleep(Duration::from_millis(20)).await;
                    }
                })
                .await
                {
                    Some(shared) => shared.map_err(open_error),
                    None if cancelled() => Err("Capture setup cancelled".to_owned()),
                    None => Err("Nobody answered the screen sharing dialog in time.".to_owned()),
                };
            match shared {
                Ok(monitor) => Ok(Self::new(
                    CaptureSource::Portal(PortalCapture { session, monitor }),
                    mode,
                )),
                // An ashpd Session doesn't close on drop. Closing also dismisses the dialog.
                Err(error) => {
                    let _ = session.close().await;
                    Err(error)
                }
            }
        })
    }

    /// The capture segment of the pipeline. When the user stops sharing, pipewiresrc posts an
    /// error, which ends the session.
    pub fn description(&self, framerate: i32) -> String {
        self.capture_description(framerate, &VideoPath::Cpu)
    }

    fn capture_description(&self, framerate: i32, path: &VideoPath) -> String {
        format!(
            "{} ! {}",
            self.source_description(framerate, path),
            path.processing()
        )
    }

    pub(super) fn source_description(&self, framerate: i32, path: &VideoPath) -> String {
        let source = match &self.source {
            CaptureSource::Portal(portal) => format!(
                "fd={} path={}",
                portal.monitor.remote.as_raw_fd(),
                portal.monitor.node_id
            ),
            CaptureSource::PipeWireNode(_) => concat!(
                "do-timestamp=true ",
                "stream-properties=\"props,stream.is-live=false,node.dont-fallback=true,node.dont-reconnect=true\""
            )
            .into(),
        };
        // Gamescope advertises a variable-rate stream. Fix the source caps so videorate's
        // downstream frame rate does not produce a fixed-rate request to PipeWire.
        let source_caps = match (&self.source, path.is_gpu()) {
            (CaptureSource::Portal(_), true) => "video/x-raw(memory:DMABuf),format=DMA_DRM ! ",
            (CaptureSource::PipeWireNode(_), true) => {
                "video/x-raw(memory:DMABuf),format=DMA_DRM,framerate=0/1 ! "
            }
            (CaptureSource::Portal(_), false) => "",
            (CaptureSource::PipeWireNode(_), false) => "video/x-raw,format=BGRx,framerate=0/1 ! ",
        };
        // Import, frame-rate limiting and static-screen keepalive can retain different
        // buffers concurrently. Request enough GPU buffers to avoid starving the producer.
        let buffers = if path.is_gpu() {
            "min-buffers=8 max-buffers=8"
        } else {
            ""
        };
        format!(
            "pipewiresrc {source} {buffers} name=capture keepalive-time={KEEPALIVE_MS} \
             on-disconnect=error ! {source_caps}{}",
            rate_description(framerate, path.is_gpu()),
        )
    }

    /// Changes the frame rate while streaming; videorate picks it up with the next frame.
    pub fn set_framerate(&self, pipeline: &gst::Pipeline, framerate: i32) -> Result<(), String> {
        let rate = pipeline.by_name("rate").ok_or("Element rate not found.")?;
        let caps = gst::Caps::from_str(&rate_caps(framerate, capture_uses_dmabuf(pipeline)))
            .map_err(|error| error.to_string())?;
        let limiter_input = rate
            .static_pad("sink")
            .and_then(|pad| pad.peer())
            .and_then(|pad| pad.parent_element())
            .and_then(|limiter| limiter.static_pad("sink"))
            .and_then(|pad| pad.peer())
            .ok_or("Frame-rate limiter input not found")?;
        let (idle, ready) = std::sync::mpsc::sync_channel(1);
        let probe = limiter_input
            .add_probe(gst::PadProbeType::IDLE, move |_, _| {
                let _ = idle.try_send(());
                gst::PadProbeReturn::Ok
            })
            .ok_or("Could not pause frame-rate limiter")?;
        let result = ready
            .recv_timeout(Duration::from_secs(2))
            .map_err(|_| "Frame-rate limiter did not become idle".to_owned());
        if result.is_ok() {
            // Delayed caps can continue accepting the old cadence indefinitely. Immediate
            // caps require a boundary before videorate, so an already limited old-rate
            // buffer cannot reach a filter that now rejects it.
            rate.set_property_from_str("caps-change-mode", "immediate");
            rate.set_property("caps", &caps);
        }
        limiter_input.remove_probe(probe);
        result
    }

    /// Takes the element named "capture" once the pipeline is built. A settings change sends a
    /// reconfigure event upstream, and pipewiresrc answers it by reconnecting its stream, after
    /// which GNOME sends no more frames. The elements after it adapt to any change, so it never
    /// needs to renegotiate. The event is dropped on the next element's sink pad, since
    /// arriving on pipewiresrc's pad already flags it for renegotiation.
    pub fn attach(&self, capture: &gst::Element) {
        if let CaptureSource::PipeWireNode(config) = &self.source {
            capture.set_property("target-object", config.pipewire_node.as_str());
            if let Some(pad) = capture.static_pad("src") {
                let source = capture.downgrade();
                // Gamescope omits frame timestamps. PipeWire 1.6 then gives keepalive
                // buffers absolute clock timestamps, which a live source waits on as
                // running time. Disable that source synchronizer and stamp arrivals;
                // WebRTC handles pacing. Making buffer metadata writable shares the
                // existing DMA-BUF memory and never maps or copies its pixels.
                pad.add_probe(gst::PadProbeType::BUFFER, move |_, info| {
                    if let Some(source) = source.upgrade()
                        && let Some(buffer) = info.buffer_mut()
                    {
                        stamp_named_frame(&source, buffer);
                    }
                    gst::PadProbeReturn::Ok
                });
            }
        }
        let Some(next_sink) = capture.static_pad("src").and_then(|src| src.peer()) else {
            return;
        };
        next_sink.add_probe(gst::PadProbeType::EVENT_UPSTREAM, |_, info| {
            match info.event() {
                Some(event) if event.type_() == gst::EventType::Reconfigure => {
                    gst::PadProbeReturn::Drop
                }
                _ => gst::PadProbeReturn::Ok,
            }
        });
    }

    /// The shared monitor's reported size or the configured size of a named node.
    pub fn size(&self) -> Option<Resolution> {
        match &self.source {
            CaptureSource::Portal(portal) => portal.monitor.size,
            CaptureSource::PipeWireNode(config) => Some(config.resolution()),
        }
    }

    fn new(source: CaptureSource, mode: VideoMode) -> Self {
        Self {
            source,
            mode,
            paths: Mutex::new(HashMap::new()),
            gl_display: OnceLock::new(),
        }
    }

    pub fn probe_encoder(
        &self,
        encoder: &str,
        size: Resolution,
        framerate: i32,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<(), ProbeError> {
        let mut path = VideoPath::Cpu;
        if self.mode != VideoMode::Cpu {
            let checked = VideoPath::gpu(self, encoder)
                .map_err(ProbeError::from)
                .and_then(|gpu_path| {
                    video::probe(self, encoder, size, framerate, &gpu_path, cancelled)?;
                    Ok(gpu_path)
                });
            match checked {
                Ok(gpu_path) => path = gpu_path,
                Err(error @ ProbeError::NoData) => return Err(error),
                Err(error) if self.mode == VideoMode::Gpu => return Err(error),
                Err(error) => {
                    info!(factory = video::encoder_factory(encoder), %error, "GPU preprocessing unavailable; checking system-memory path")
                }
            }
        }
        if !path.is_gpu() {
            video::probe(self, encoder, size, framerate, &path, cancelled)?;
        }
        info!(
            factory = video::encoder_factory(encoder),
            path = path.name(),
            "Validated video path"
        );
        self.paths
            .lock()
            .unwrap()
            .insert(video::encoder_factory(encoder).into(), path);
        Ok(())
    }

    fn path(&self, encoder: &str) -> VideoPath {
        self.paths
            .lock()
            .unwrap()
            .get(video::encoder_factory(encoder))
            .cloned()
            .unwrap_or(VideoPath::Cpu)
    }

    pub fn build_video(
        &self,
        encoder: &str,
        size: Option<Resolution>,
        framerate: i32,
    ) -> Result<gst::Bin, String> {
        video::build(self, encoder, size, framerate, &self.path(encoder))
    }

    pub fn describe_video(
        &self,
        encoder: &str,
        size: Option<Resolution>,
        framerate: i32,
        path: &VideoPath,
    ) -> String {
        let size = if path.is_gpu() {
            size.or_else(|| self.size())
        } else {
            size
        };
        format!(
            "{} ! capsfilter name=output caps={} ! identity name=encode_input ! {encoder}",
            self.capture_description(framerate, path),
            path.output_caps(size)
        )
    }

    pub fn set_output_caps(
        &self,
        bin: &gst::Bin,
        encoder: &str,
        size: Option<Resolution>,
        _framerate: i32,
    ) -> Result<(), String> {
        use gstreamer_gl::gst_base::prelude::*;
        let path = self.path(encoder);
        if matches!(path, VideoPath::Gl) {
            // GstGLFilter narrows its transform caps to the previous size while in
            // passthrough. Clear that state before asking glcolorscale for a new size.
            bin.by_name("scale")
                .and_then(|scale| {
                    scale
                        .downcast::<gstreamer_gl::gst_base::BaseTransform>()
                        .ok()
                })
                .ok_or("GL scaler not found")?
                .set_passthrough(false);
        }
        let caps =
            gst::Caps::from_str(&path.output_caps(size)).map_err(|error| error.to_string())?;
        bin.by_name("output")
            .ok_or("Video output not found")?
            .set_property("caps", &caps);
        Ok(())
    }

    pub fn fallback_to_cpu(&self, encoder: &str) -> bool {
        if self.mode != VideoMode::Auto || !self.path(encoder).is_gpu() {
            return false;
        }
        self.paths
            .lock()
            .unwrap()
            .insert(video::encoder_factory(encoder).into(), VideoPath::Cpu);
        true
    }

    pub fn gpu(&self) -> Option<DisplayGpu> {
        find_capture_gpu(matches!(&self.source, CaptureSource::Portal(_)))
    }

    pub(super) fn gl_display(&self) -> Result<gstreamer_gl::GLDisplay, String> {
        // EGL device displays wrap the same native EGLDisplay. Keep one GstGLDisplay alive
        // across branch replacements so disposing an old branch cannot terminate the new one.
        self.gl_display
            .get_or_init(|| {
                self.gpu()
                    .ok_or("Couldn't identify the capture GPU")?
                    .egl_display()
            })
            .clone()
    }
}

fn stamp_named_frame(source: &gst::Element, buffer: &mut gst::Buffer) {
    // Initial preroll has an absolute clock but no base time yet.
    // Do not anchor videorate to the machine's uptime.
    let time = source
        .base_time()
        .filter(|base| *base != gst::ClockTime::ZERO)
        .and_then(|_| source.current_running_time())
        .unwrap_or(gst::ClockTime::ZERO);
    let buffer = buffer.make_mut();
    buffer.set_pts(time);
    buffer.set_dts(time);
}

impl Drop for PortalCapture {
    fn drop(&mut self) {
        if let Err(error) = block_on(self.session.close()) {
            debug!("Could not close the screen cast session: {error}");
        }
    }
}

#[cfg(test)]
fn video_processing(framerate: i32) -> String {
    processing(framerate, &VideoPath::Cpu)
}

#[cfg(test)]
fn processing(framerate: i32, path: &VideoPath) -> String {
    format!(
        "{} ! {}",
        rate_description(framerate, path.is_gpu()),
        path.processing()
    )
}

fn rate_description(framerate: i32, dmabuf: bool) -> String {
    format!(
        "videorate drop-only=true skip-to-first=true ! capsfilter name=rate caps-change-mode=delayed caps={}",
        rate_caps(framerate, dmabuf)
    )
}

fn rate_caps(framerate: i32, dmabuf: bool) -> String {
    let memory = if dmabuf { "(memory:DMABuf)" } else { "" };
    format!("video/x-raw{memory},framerate={framerate}/1")
}

fn capture_uses_dmabuf(pipeline: &gst::Pipeline) -> bool {
    pipeline
        .by_name("capture")
        .and_then(|source| source.static_pad("src"))
        .and_then(|pad| pad.current_caps())
        .is_some_and(|caps| {
            caps.features(0)
                .is_some_and(|features| features.contains("memory:DMABuf"))
        })
}

async fn authorization_before_deadline<T, D>(
    authorization: impl std::future::Future<Output = T>,
    deadline: impl std::future::Future<Output = D>,
) -> Option<T> {
    match future::select(pin!(authorization), pin!(deadline)).await {
        Either::Left((result, _)) => Some(result),
        Either::Right(_) => None,
    }
}

fn open_error(error: ashpd::Error) -> String {
    match error {
        ashpd::Error::Response(ResponseError::Cancelled) => "Screen sharing was declined.".into(),
        error => format!("Could not start screen sharing: {error}"),
    }
}

async fn share_monitor(
    portal: &Screencast,
    session: &Session<Screencast>,
) -> ashpd::Result<SharedMonitor> {
    let saved_token = state_directory().and_then(|state| read_restore_token(&state));
    portal
        .select_sources(
            session,
            SelectSourcesOptions::default()
                .set_sources(SourceType::MONITOR)
                .set_multiple(false)
                .set_cursor_mode(CursorMode::EMBEDDED)
                .set_persist_mode(PersistMode::ExplicitlyRevoked)
                .set_restore_token(saved_token.as_deref().map(str::trim)),
        )
        .await?;
    let streams = portal
        .start(session, None, Default::default())
        .await?
        .response()?;
    if let Some(token) = streams.restore_token() {
        save_restore_token(token);
    }
    let stream = streams
        .streams()
        .first()
        .ok_or(ashpd::Error::Response(ResponseError::Other))?;
    let size = stream
        .size()
        .map(|(width, height)| Resolution { width, height });
    let node_id = stream.pipe_wire_node_id();
    let remote = portal
        .open_pipe_wire_remote(session, Default::default())
        .await?;
    Ok(SharedMonitor {
        remote,
        node_id,
        size,
    })
}

// The token lets later sessions, also after a restart, share the same monitor without the
// dialog. Each session returns a new one.
const RESTORE_TOKEN: &str = "kumori/streamer-agent/screencast-restore-token";

fn state_directory() -> Option<PathBuf> {
    std::env::var_os("XDG_STATE_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".local/state")))
}

fn read_restore_token(state: &Path) -> Option<String> {
    let path = state.join(RESTORE_TOKEN);
    match std::fs::read_to_string(&path) {
        Ok(token) => Some(token),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => {
            warn!(
                "Could not read screen cast restore token {}: {error}",
                path.display()
            );
            None
        }
    }
}

fn save_restore_token(token: &str) {
    let Some(state) = state_directory() else {
        return;
    };
    let path = state.join(RESTORE_TOKEN);
    let saved = path
        .parent()
        .map_or(Ok(()), std::fs::create_dir_all)
        .and_then(|()| {
            std::fs::OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .mode(0o600)
                .open(&path)
        })
        .and_then(|mut file| file.write_all(token.as_bytes()));
    if let Err(error) = saved {
        warn!(
            "Could not save the screen cast restore token to {}: {error}",
            path.display()
        );
    }
}

#[cfg(test)]
mod tests;
