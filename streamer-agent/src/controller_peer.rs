//! A controller companion negotiates only SCTP, independently of the viewer's capture pipeline.

use std::sync::Arc;
use std::time::{Duration, Instant};

use gstreamer as gst;
use gstreamer::prelude::*;
use gstreamer_sdp::SDPMessage;
use gstreamer_webrtc::{WebRTCDataChannel, WebRTCICETransportPolicy, WebRTCPeerConnectionState};
use uuid::Uuid;

use crate::input::InputChannel;
use crate::stream_session::{StartError, answer_offer, failed, has_relay_candidate};

pub(crate) fn validate_offer(sdp: &str, turn_url: Option<&str>) -> Result<(), StartError> {
    let offer = SDPMessage::parse_buffer(sdp.as_bytes())
        .map_err(|_| StartError::InvalidOffer("Invalid controller SDP.".into()))?;
    if offer.medias_len() != 1
        || !offer.media(0).is_some_and(|media| {
            media.media() == Some("application")
                && media.proto() == Some("UDP/DTLS/SCTP")
                && media.formats().eq(["webrtc-datachannel"])
                && media.port() != 0
        })
    {
        return Err(StartError::InvalidOffer(
            "Expected one controller data channel and no media tracks.".into(),
        ));
    }
    if let Some(turn_url) = turn_url {
        crate::turn_url::validate(turn_url)
            .map_err(|message| StartError::InvalidOffer(message.into()))?;
        if !has_relay_candidate(sdp) {
            return Err(StartError::InvalidOffer(
                "Expected a relay candidate.".into(),
            ));
        }
    }
    Ok(())
}

struct ControllerPipeline(gst::Pipeline);

impl Drop for ControllerPipeline {
    fn drop(&mut self) {
        let _ = self.0.set_state(gst::State::Null);
    }
}

pub(crate) fn start(
    input: &Arc<InputChannel>,
    id: Uuid,
    sdp: &str,
    turn_url: Option<&str>,
    connected: impl Fn() -> bool,
) -> Result<String, StartError> {
    let pipeline = ControllerPipeline(gst::Pipeline::new());
    let webrtc = gst::ElementFactory::make("webrtcbin")
        .build()
        .map_err(failed)?;
    if let Some(turn_url) = turn_url {
        webrtc.set_property("ice-transport-policy", WebRTCICETransportPolicy::Relay);
        if !webrtc.emit_by_name::<bool>("add-turn-server", &[&turn_url]) {
            return Err(failed("Could not configure the controller TURN server."));
        }
    }
    let owner = Arc::downgrade(input);
    webrtc.connect("on-data-channel", false, move |values| {
        if let Ok(channel) = values[1].get::<WebRTCDataChannel>() {
            if let Some(input) = owner.upgrade() {
                input.attach_companion(id, &channel);
            } else {
                channel.close();
            }
        }
        None
    });
    pipeline.0.add(&webrtc).map_err(failed)?;
    pipeline.0.set_state(gst::State::Playing).map_err(failed)?;
    let cancelled = || !connected() || !input.companion_reserved(id);
    let answer = answer_offer(&webrtc, sdp, turn_url.is_some(), &cancelled)?;
    if cancelled() {
        return Err(failed("Controller setup cancelled."));
    }

    // Stop from outside GStreamer's callbacks, which may run on the transport's own thread.
    let owner = Arc::downgrade(input);
    std::thread::Builder::new()
        .name("controller-peer".into())
        .spawn(move || {
            let _pipeline = pipeline;
            let connect_deadline = Instant::now() + Duration::from_secs(15);
            while let Some(input) = owner.upgrade() {
                let failed = matches!(
                    webrtc.property::<WebRTCPeerConnectionState>("connection-state"),
                    WebRTCPeerConnectionState::Failed | WebRTCPeerConnectionState::Closed
                );
                if failed || !input.companion_alive(id, connect_deadline) {
                    input.release_companion(Some(id));
                    break;
                }
                drop(input);
                std::thread::sleep(Duration::from_millis(100));
            }
        })
        .map_err(failed)?;
    Ok(answer)
}

#[cfg(test)]
#[test]
fn companion_offer_accepts_only_a_single_data_transport() {
    gst::init().unwrap();
    let offer = concat!(
        "v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n",
        "m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n",
        "c=IN IP4 0.0.0.0\r\na=sctp-port:5000\r\n",
    );
    assert!(validate_offer(offer, None).is_ok());
    assert!(validate_offer(&format!("{offer}m=video 9 UDP/TLS/RTP/SAVPF 96\r\n"), None).is_err());
    let turn = "turn://test:password@127.0.0.1:3478";
    assert!(validate_offer(offer, Some(turn)).is_err());
    let relayed = format!("{offer}a=candidate:1 1 UDP 1 127.0.0.1 3478 typ relay\r\n");
    assert!(validate_offer(&relayed, Some(turn)).is_ok());
}
