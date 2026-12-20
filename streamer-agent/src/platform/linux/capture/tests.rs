use std::sync::mpsc::sync_channel;

use super::*;
use crate::platform::{ENCODERS, output_caps};

fn named_capture(mode: VideoMode) -> Capture {
    Capture::new(
        CaptureSource::PipeWireNode(CaptureConfig {
            pipewire_node: "gamescope".into(),
            width_px: 320,
            height_px: 240,
            eis_socket: None,
            pipewire_cursor_socket: None,
            gaming_mouse: false,
            pipewire_audio_sink: None,
        }),
        mode,
    )
}

#[test]
fn retries_gpu_preprocessing_once_per_encoder_only_in_automatic_mode() {
    for mode in [VideoMode::Auto, VideoMode::Gpu, VideoMode::Cpu] {
        let capture = named_capture(mode);
        capture.paths.lock().unwrap().extend([
            ("nvh264enc".into(), VideoPath::Gl),
            ("vah264enc".into(), VideoPath::Va("vapostproc".into())),
        ]);
        assert_eq!(
            capture.fallback_to_cpu("nvh264enc name=encoder"),
            mode == VideoMode::Auto
        );
        assert!(!capture.fallback_to_cpu("nvh264enc name=encoder"));
        assert!(capture.path("vah264enc").is_gpu());
    }
}

#[test]
fn forced_gpu_rejects_a_software_encoder_before_opening_the_source() {
    gst::init().unwrap();
    let capture = named_capture(VideoMode::Gpu);
    let error = capture
        .probe_encoder("x264enc name=encoder", capture.size().unwrap(), 60, &|| {
            false
        })
        .unwrap_err();
    assert!(
        error
            .to_string()
            .contains("GPU preprocessing requires a supported hardware encoder")
    );
}

#[test]
fn named_keepalive_uses_running_time_and_shares_pixel_memory() {
    gst::init().unwrap();
    let source = gst::ElementFactory::make("identity").build().unwrap();
    let clock = gst::SystemClock::obtain();
    source.set_clock(Some(&clock)).unwrap();
    source.set_base_time(gst::ClockTime::ZERO);
    let mut original = gst::Buffer::with_size(16).unwrap();
    original
        .get_mut()
        .unwrap()
        .set_pts(gst::ClockTime::from_seconds(1_000_000));
    let mut preroll = original.clone();
    stamp_named_frame(&source, &mut preroll);
    assert_eq!(preroll.pts(), Some(gst::ClockTime::ZERO));

    source.set_base_time(clock.time() - gst::ClockTime::from_mseconds(500));
    let mut keepalive = original.clone();
    stamp_named_frame(&source, &mut keepalive);
    let time = keepalive.pts().unwrap();
    assert!(time >= gst::ClockTime::from_mseconds(500));
    assert!(time < gst::ClockTime::from_seconds(1));
    assert_eq!(keepalive.dts(), Some(time));
    assert_eq!(
        original.pts(),
        Some(gst::ClockTime::from_seconds(1_000_000))
    );
    assert_eq!(
        original.peek_memory(0).as_ptr(),
        keepalive.peek_memory(0).as_ptr()
    );
}

#[test]
#[ignore = "run separately with empty GST_PLUGIN_SYSTEM_PATH_1_0 and GST_PLUGIN_PATH_1_0"]
fn forced_gpu_explains_a_missing_gl_plugin_before_opening_the_source() {
    gst::init().unwrap();
    assert!(gst::ElementFactory::find("glupload").is_none());
    let capture = named_capture(VideoMode::Gpu);
    let error = capture
        .probe_encoder(
            "nvh264enc name=encoder",
            capture.size().unwrap(),
            60,
            &|| false,
        )
        .unwrap_err();
    assert!(error.to_string().contains("needs glupload"));
}

#[test]
fn limits_variable_rate_buffers_when_capture_starts_late_in_the_session() {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};
    gst::init().unwrap();
    let pipeline = gst::parse::launch(&format!(
        "appsrc name=source format=time caps=video/x-raw,format=BGRx,width=2,height=2,framerate=0/1 ! \
         {} ! fakesink name=sink sync=false", rate_description(60, false)
    )).unwrap().downcast::<gst::Pipeline>().unwrap();
    let count = Arc::new(AtomicUsize::new(0));
    let received = count.clone();
    pipeline
        .by_name("sink")
        .unwrap()
        .static_pad("sink")
        .unwrap()
        .add_probe(gst::PadProbeType::BUFFER, move |_, info| {
            assert!(info.buffer().unwrap().pts().unwrap() >= gst::ClockTime::from_seconds(10));
            received.fetch_add(1, Ordering::Relaxed);
            gst::PadProbeReturn::Ok
        });
    pipeline.set_state(gst::State::Playing).unwrap();
    let source = pipeline.by_name("source").unwrap();
    for frame in 0..120 {
        let mut buffer = gst::Buffer::with_size(16).unwrap();
        buffer
            .get_mut()
            .unwrap()
            .set_pts(gst::ClockTime::from_nseconds(
                10_000_000_000 + frame * 1_000_000_000 / 120,
            ));
        assert_eq!(
            source.emit_by_name::<gst::FlowReturn>("push-buffer", &[&buffer]),
            gst::FlowReturn::Ok
        );
    }
    assert_eq!(
        source.emit_by_name::<gst::FlowReturn>("end-of-stream", &[]),
        gst::FlowReturn::Ok
    );
    let message = pipeline
        .bus()
        .unwrap()
        .timed_pop_filtered(
            gst::ClockTime::from_seconds(2),
            &[gst::MessageType::Eos, gst::MessageType::Error],
        )
        .unwrap();
    pipeline.set_state(gst::State::Null).unwrap();
    assert_eq!(message.type_(), gst::MessageType::Eos);
    assert_eq!(count.load(Ordering::Relaxed), 60);
}

#[test]
#[ignore = "requires an EGL device and the GStreamer GL runtime plugin"]
fn gpu_scaler_leaves_native_passthrough_and_can_return_to_it() {
    use gl::prelude::*;
    use gstreamer_gl as gl;
    gst::init().unwrap();
    let capture = named_capture(VideoMode::Gpu);
    capture
        .paths
        .lock()
        .unwrap()
        .insert("nvh264enc".into(), VideoPath::Gl);
    let pipeline = gst::parse::launch(
        "gltestsrc is-live=true ! video/x-raw(memory:GLMemory),width=320,height=240,framerate=60/1 ! \
         glcolorscale name=scale ! video/x-raw(memory:GLMemory),format=RGBA ! glcolorconvert ! \
         capsfilter name=output caps=video/x-raw(memory:GLMemory),format=NV12,width=320,height=240 ! \
         fakesink name=sink sync=false"
    ).unwrap().downcast::<gst::Pipeline>().unwrap();
    let display = gl::GLDisplay::with_type(gl::GLDisplayType::EGL_DEVICE).unwrap();
    display.filter_gl_api(gl::GLAPI::OPENGL3);
    let mut context = gst::Context::new("gst.gl.GLDisplay", true);
    context.get_mut().unwrap().set_gl_display(&display);
    pipeline.set_context(&context);
    let (sender, frames) = std::sync::mpsc::channel();
    pipeline
        .by_name("sink")
        .unwrap()
        .static_pad("sink")
        .unwrap()
        .add_probe(gst::PadProbeType::BUFFER, move |pad, _| {
            let _ = sender.send(crate::pipeline::caps_size(pad));
            gst::PadProbeReturn::Ok
        });
    pipeline.set_state(gst::State::Playing).unwrap();
    assert_eq!(
        frames.recv_timeout(Duration::from_secs(2)).unwrap().width,
        320
    );
    for width in [160, 320, 640, 320] {
        capture
            .set_output_caps(
                pipeline.upcast_ref(),
                "nvh264enc",
                Some(Resolution {
                    width,
                    height: width * 3 / 4,
                }),
                60,
            )
            .unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        loop {
            let frame = frames
                .recv_timeout(deadline.saturating_duration_since(std::time::Instant::now()))
                .unwrap();
            if frame.width == width {
                assert_eq!(frame.height, width * 3 / 4);
                break;
            }
        }
    }
    pipeline.set_state(gst::State::Null).unwrap();
}

#[test]
#[ignore = "requires the GStreamer x264 runtime plugin"]
fn changes_live_caps_with_a_frame_at_videorate_output() {
    gst::init().unwrap();
    for (old_fps, new_fps) in [(30, 15), (15, 60)] {
        for width in [320, 160] {
            check_live_caps(old_fps, new_fps, width);
        }
    }
}

fn check_live_caps(old_fps: i32, new_fps: i32, width: i32) {
    let initial_size = Resolution {
        width: 320,
        height: 240,
    };
    let size = Resolution {
        width,
        height: width * 3 / 4,
    };
    let encoder = ENCODERS
        .iter()
        .find(|encoder| encoder.id == "x264")
        .unwrap();
    let pipeline = gst::parse::launch(&format!(
        "videotestsrc is-live=true ! video/x-raw,width=320,height=240,framerate=144/1 ! \
         {} ! capsfilter name=output caps={} ! {} ! fakesink name=sink sync=false",
        video_processing(old_fps),
        output_caps(Some(initial_size), old_fps),
        (encoder.describe)("x264enc", 2000),
    ))
    .unwrap()
    .downcast::<gst::Pipeline>()
    .unwrap();
    let rate = pipeline.by_name("rate").unwrap();
    let output = pipeline.by_name("output").unwrap();
    let videorate_src = rate.static_pad("sink").unwrap().peer().unwrap();
    videorate_src
        .parent_element()
        .unwrap()
        .static_pad("sink")
        .unwrap()
        .add_probe(gst::PadProbeType::EVENT_UPSTREAM, |_, info| {
            if info.event().unwrap().type_() == gst::EventType::Reconfigure {
                gst::PadProbeReturn::Drop
            } else {
                gst::PadProbeReturn::Ok
            }
        });

    let (encoded, frames) = sync_channel(3);
    let new_framerate = gst::Fraction::new(new_fps, 1);
    let encoded_pad = pipeline
        .by_name("sink")
        .unwrap()
        .static_pad("sink")
        .unwrap();
    encoded_pad.add_probe(gst::PadProbeType::BUFFER, move |pad, _| {
        let caps = pad.current_caps().unwrap();
        let caps = caps.structure(0).unwrap();
        if caps.get::<gst::Fraction>("framerate") == Ok(new_framerate)
            && caps.get::<i32>("width") == Ok(size.width)
            && caps.get::<i32>("height") == Ok(size.height)
        {
            let _ = encoded.try_send(());
        }
        gst::PadProbeReturn::Ok
    });

    let timeout = Duration::from_secs(2);
    pipeline.set_state(gst::State::Playing).unwrap();
    assert_eq!(
        pipeline.state(gst::ClockTime::from_seconds(2)).1,
        gst::State::Playing
    );

    let (held, in_flight) = sync_channel(1);
    let probe = videorate_src
        .add_probe(
            gst::PadProbeType::BLOCK | gst::PadProbeType::BUFFER,
            move |_, _| {
                let _ = held.try_send(());
                gst::PadProbeReturn::Ok
            },
        )
        .unwrap();
    in_flight.recv_timeout(timeout).unwrap();
    // A frame-rate update also rewrites output caps when the resolution stays the same.
    rate.set_property(
        "caps",
        gst::Caps::from_str(&rate_caps(new_fps, false)).unwrap(),
    );
    output.set_property(
        "caps",
        gst::Caps::from_str(&output_caps(Some(size), new_fps)).unwrap(),
    );
    videorate_src.remove_probe(probe);

    let continued = (0..3).all(|_| frames.recv_timeout(timeout).is_ok());
    let error = pipeline
        .bus()
        .unwrap()
        .timed_pop_filtered(gst::ClockTime::ZERO, &[gst::MessageType::Error]);
    let caps = output.static_pad("src").unwrap().current_caps().unwrap();
    pipeline.set_state(gst::State::Null).unwrap();

    let trial = format!(
        "{old_fps} → {new_fps} fps at {}×{}",
        size.width, size.height
    );
    assert!(error.is_none(), "{trial}: {error:?}");
    assert!(
        continued,
        "{trial}: expected three encoded frames at the new caps"
    );
    let caps = caps.structure(0).unwrap();
    assert_eq!(
        caps.get::<gst::Fraction>("framerate").unwrap(),
        new_framerate
    );
    assert_eq!(caps.get::<i32>("width").unwrap(), size.width);
    assert_eq!(caps.get::<i32>("height").unwrap(), size.height);
}

#[test]
fn authorization_deadline_drops_a_stalled_request_and_keeps_successful_results() {
    use std::sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    };
    struct PendingAuthorization(Arc<AtomicBool>);
    impl std::future::Future for PendingAuthorization {
        type Output = ();
        fn poll(
            self: std::pin::Pin<&mut Self>,
            _: &mut std::task::Context<'_>,
        ) -> std::task::Poll<()> {
            std::task::Poll::Pending
        }
    }
    impl Drop for PendingAuthorization {
        fn drop(&mut self) {
            self.0.store(true, Ordering::SeqCst);
        }
    }
    let dropped = Arc::new(AtomicBool::new(false));
    let result = block_on(authorization_before_deadline(
        PendingAuthorization(dropped.clone()),
        future::ready(()),
    ));
    assert!(result.is_none());
    assert!(dropped.load(Ordering::SeqCst));
    assert_eq!(CONSENT_TIMEOUT, Duration::from_secs(60));
    assert_eq!(
        block_on(authorization_before_deadline(
            future::ready(42),
            future::pending::<()>()
        )),
        Some(42)
    );
}

struct TestStateDirectory(std::path::PathBuf);

impl TestStateDirectory {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!("kumori-state-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&path).unwrap();
        Self(path)
    }

    fn write(&self, relative: &str, value: &str) {
        let path = self.0.join(relative);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, value).unwrap();
    }
}

impl Drop for TestStateDirectory {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn predecessor_authorization_is_not_read_or_copied() {
    let state = TestStateDirectory::new();
    state.write(
        "web-remote-desktop/screencast-restore-token",
        "saved-authorization",
    );
    assert!(read_restore_token(&state.0).is_none());
    assert!(!state.0.join("kumori").exists());
}

#[test]
fn reads_kumori_authorization() {
    let state = TestStateDirectory::new();
    state.write(RESTORE_TOKEN, "current-authorization");
    assert_eq!(
        read_restore_token(&state.0).as_deref(),
        Some("current-authorization")
    );
}

#[test]
fn missing_restore_tokens_do_not_create_state() {
    let state = TestStateDirectory::new();
    assert!(read_restore_token(&state.0).is_none());
    assert!(!state.0.join("kumori").exists());
}

#[test]
fn rate_change_waits_for_an_in_flight_limited_frame() {
    gst::init().unwrap();
    let pipeline = gst::parse::launch(&format!(
        "videotestsrc is-live=true ! video/x-raw,format=BGRx,width=2,height=2,framerate=60/1 ! {} ! fakesink name=sink sync=false async=false",
        rate_description(60, false)
    )).unwrap().downcast::<gst::Pipeline>().unwrap();
    let rate = pipeline.by_name("rate").unwrap();
    let limited = rate.static_pad("sink").unwrap().peer().unwrap();
    let input = limited
        .parent_element()
        .unwrap()
        .static_pad("sink")
        .unwrap();
    input.add_probe(gst::PadProbeType::EVENT_UPSTREAM, |_, info| {
        if info
            .event()
            .is_some_and(|event| event.type_() == gst::EventType::Reconfigure)
        {
            gst::PadProbeReturn::Drop
        } else {
            gst::PadProbeReturn::Ok
        }
    });
    let (held, waiting) = sync_channel(1);
    let probe = limited
        .add_probe(
            gst::PadProbeType::BLOCK | gst::PadProbeType::BUFFER,
            move |_, _| {
                let _ = held.try_send(());
                gst::PadProbeReturn::Ok
            },
        )
        .unwrap();
    let (send, frames) = sync_channel(1000);
    pipeline
        .by_name("sink")
        .unwrap()
        .static_pad("sink")
        .unwrap()
        .add_probe(gst::PadProbeType::BUFFER, move |pad, _| {
            let caps = pad.current_caps().unwrap();
            let fps = caps
                .structure(0)
                .unwrap()
                .get::<gst::Fraction>("framerate")
                .unwrap();
            let _ = send.try_send(fps.numer());
            gst::PadProbeReturn::Ok
        });
    pipeline.set_state(gst::State::Playing).unwrap();
    waiting.recv_timeout(Duration::from_secs(2)).unwrap();
    let (done, result) = sync_channel(1);
    let changing = pipeline.clone();
    let update = std::thread::spawn(move || {
        done.send(named_capture(VideoMode::Cpu).set_framerate(&changing, 30))
            .unwrap();
    });
    let premature = result.recv_timeout(Duration::from_millis(50));
    limited.remove_probe(probe);
    let applied = result.recv_timeout(Duration::from_secs(2));
    update.join().unwrap();
    let deadline = std::time::Instant::now() + Duration::from_secs(2);
    let changed = loop {
        match frames.recv_timeout(deadline.saturating_duration_since(std::time::Instant::now())) {
            Ok(30) => break true,
            Ok(_) => (),
            Err(_) => break false,
        }
    };
    pipeline.set_state(gst::State::Null).unwrap();
    assert!(matches!(
        premature,
        Err(std::sync::mpsc::RecvTimeoutError::Timeout)
    ));
    assert!(applied.unwrap().is_ok());
    assert!(
        changed,
        "No frames at the requested cadence after releasing the old frame"
    );
}
