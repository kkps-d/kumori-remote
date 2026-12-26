//! Holds the single active viewer session. A new viewer replaces the current one.

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde::Serialize;
use tracing::info;

use crate::capabilities::{Capabilities, CapabilityService};
use crate::config::CaptureConfig;
use crate::encode_timing::EncodingStats;
use crate::encoders::EncoderInventory;
use crate::sdp;
use crate::session_lifecycle::{EndReason, EndedSession, SessionRecords};
use crate::stream_session::{StartError, StreamSession, UpdateError};
use crate::stream_settings::{Resolution, StreamConfig, StreamSettings, StreamSettingsUpdate};

/// What the client sees about a session's stream.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamInfo {
    #[serde(flatten)]
    capabilities: Capabilities,
    state: &'static str,
    controller_companion: bool,
    settings: StreamSettings,
    limits: StreamLimits,
}

/// The most this agent allows. `resolution` is the source, or scaled down to fit the agent's
/// maximum resolution.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamLimits {
    resolution: Resolution,
    framerate: i32,
    bitrate_kbps: i32,
}

pub struct ViewerSessions {
    encoders: EncoderInventory,
    config: StreamConfig,
    capture: Option<CaptureConfig>,
    // Serializes setup so only one pipeline captures the desktop at a time. Setup blocks for
    // seconds, so it has its own lock and stopping a session never waits for it.
    setup: Mutex<()>,
    // Keep a new capture from opening until the previous stream releases its devices.
    teardown: Mutex<()>,
    state: Mutex<SessionState>,
    capabilities: CapabilityService,
    shutting_down: std::sync::atomic::AtomicBool,
    shutdown_complete: tokio::sync::watch::Sender<bool>,
}

#[derive(Default)]
struct SessionState {
    current: Option<Arc<StreamSession>>,
    records: SessionRecords,
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum SessionInfo {
    Active(Box<StreamInfo>),
    Ended(EndedSession),
}

impl ViewerSessions {
    pub fn new(
        encoders: EncoderInventory,
        config: StreamConfig,
        capture: Option<CaptureConfig>,
    ) -> Arc<Self> {
        Arc::new(Self {
            capabilities: CapabilityService::new(&config),
            encoders,
            config,
            capture,
            setup: Mutex::new(()),
            teardown: Mutex::new(()),
            state: Mutex::new(SessionState::default()),
            shutting_down: std::sync::atomic::AtomicBool::new(false),
            shutdown_complete: tokio::sync::watch::channel(false).0,
        })
    }

    /// Starts a session for the offer, replacing the current one. Returns its id and SDP answer.
    pub fn start(
        self: &Arc<Self>,
        offer_sdp: &str,
        turn_url: Option<&str>,
    ) -> Result<(String, String), StartError> {
        self.start_scoped(offer_sdp, turn_url, None)
    }

    pub fn start_scoped(
        self: &Arc<Self>,
        offer_sdp: &str,
        turn_url: Option<&str>,
        connected: Option<&std::sync::atomic::AtomicBool>,
    ) -> Result<(String, String), StartError> {
        if let Some(url) = turn_url {
            crate::turn_url::validate(url)
                .map_err(|message| StartError::InvalidOffer(message.into()))?;
        }
        // Reject an unusable offer before it disconnects the current viewer.
        gstreamer_sdp::SDPMessage::parse_buffer(offer_sdp.as_bytes())
            .map_err(|_| StartError::InvalidOffer("The offer is not valid SDP.".into()))?;
        let codec = sdp::find_h264_codec(offer_sdp)?;

        let cancelled = || {
            self.shutting_down.load(std::sync::atomic::Ordering::SeqCst)
                || connected.is_some_and(|alive| !alive.load(std::sync::atomic::Ordering::SeqCst))
        };
        let _setup = loop {
            if cancelled() {
                return Err(StartError::Failed("Session setup cancelled".into()));
            }
            match self.setup.try_lock() {
                Ok(gate) => break gate,
                Err(std::sync::TryLockError::Poisoned(error)) => break error.into_inner(),
                Err(std::sync::TryLockError::WouldBlock) => {
                    std::thread::sleep(std::time::Duration::from_millis(10))
                }
            }
        };
        if self.shutting_down.load(std::sync::atomic::Ordering::SeqCst)
            || connected.is_some_and(|alive| !alive.load(std::sync::atomic::Ordering::SeqCst))
        {
            return Err(StartError::Failed("The agent is shutting down".into()));
        }
        let previous_id = lock(&self.state)
            .current
            .as_ref()
            .map(|session| session.id().to_owned());
        if let Some(id) = previous_id {
            self.finish(&id, EndReason::Replaced);
        }

        let _teardown = lock(&self.teardown);
        let sessions = Arc::downgrade(self);
        let on_ended = move |id: &str, reason: EndReason| {
            if let Some(sessions) = sessions.upgrade() {
                sessions.finish(id, reason);
            }
        };
        let (session, answer) = StreamSession::start(
            offer_sdp,
            &codec,
            &self.encoders,
            &self.config,
            self.capture.as_ref(),
            turn_url,
            &cancelled,
            on_ended,
        )?;

        if connected.is_some_and(|alive| !alive.load(std::sync::atomic::Ordering::SeqCst)) {
            session.stop();
            return Err(StartError::Failed("Signaling connection closed".into()));
        }
        let mut state = lock(&self.state);
        // stop() ignores a session that isn't current yet, so catch one that already ended.
        if let Some(reason) = session.end_reason() {
            drop(state);
            session.stop();
            return Err(StartError::Failed(format!(
                "Session ended during setup: {reason:?}"
            )));
        }
        info!("Session {} started", session.id());
        let id = session.id().to_owned();
        self.observe_session(&session);
        state.records.register(&id);
        state.current = Some(session);
        Ok((id, answer))
    }

    pub fn stop(&self, id: &str) -> bool {
        self.finish(id, EndReason::UserDisconnected)
    }

    fn finish(&self, id: &str, reason: EndReason) -> bool {
        // Unknown or already-ended requests must not wait for another viewer's setup.
        if lock(&self.state)
            .current
            .as_ref()
            .is_none_or(|session| session.id() != id)
        {
            return false;
        }
        let _teardown = lock(&self.teardown);
        let (session, reason) = {
            let mut state = lock(&self.state);
            if state
                .current
                .as_ref()
                .is_none_or(|session| session.id() != id)
            {
                return false;
            }
            let reason = state.current.as_ref().unwrap().record_end_reason(reason);
            state.records.end(id, reason);
            (state.current.take().unwrap(), reason)
        };
        info!("Session {id} ended: {reason:?}");
        session.stop();
        true
    }

    pub fn info(&self, id: &str) -> Option<SessionInfo> {
        let mut state = lock(&self.state);
        if let Some(session) = state.current.as_ref().filter(|session| session.id() == id) {
            let session = session.clone();
            drop(state);
            return Some(SessionInfo::Active(Box::new(self.info_of(&session))));
        }
        state.records.ended(id).map(SessionInfo::Ended)
    }

    pub fn subscribe(
        &self,
        id: &str,
    ) -> Option<tokio::sync::watch::Receiver<Option<EndedSession>>> {
        lock(&self.state).records.subscribe(id)
    }

    pub fn subscribe_shutdown(&self) -> tokio::sync::watch::Receiver<bool> {
        self.shutdown_complete.subscribe()
    }

    #[cfg(test)]
    pub fn hold_setup_for_test(&self) -> MutexGuard<'_, ()> {
        lock(&self.setup)
    }

    #[cfg(test)]
    pub fn retain_test_session(&self, id: &str, reason: EndReason) {
        let mut state = lock(&self.state);
        state.records.register(id);
        state.records.end(id, reason);
    }

    pub fn capability_snapshot(&self) -> Capabilities {
        self.capabilities.snapshot()
    }

    pub fn discover_capabilities(&self) -> Capabilities {
        if !self.capabilities.snapshot().unresolved() || self.has_active_viewer() {
            return self.capabilities.snapshot();
        }
        self.discover_with(|| {
            self.capabilities
                .probe(&self.encoders, &self.config, self.capture.as_ref())
        })
    }

    fn discover_with(&self, probe: impl FnOnce()) -> Capabilities {
        let revision = self.capabilities.revision();
        let _setup = lock(&self.setup);
        let _teardown = lock(&self.teardown);
        if !self.has_active_viewer()
            && self.capabilities.revision() == revision
            && self.capabilities.snapshot().unresolved()
            && !self.shutting_down.load(std::sync::atomic::Ordering::SeqCst)
        {
            probe();
        }
        self.capabilities.snapshot()
    }

    pub fn has_active_viewer(&self) -> bool {
        lock(&self.state).current.is_some()
    }

    pub(crate) fn controller_input(
        &self,
        id: &str,
        relayed: bool,
    ) -> Option<Arc<crate::input::InputChannel>> {
        self.find(id)?.controller_input(relayed)
    }

    pub fn stats(&self, id: &str) -> Option<EncodingStats> {
        self.find(id).map(|session| session.encoding_stats())
    }

    /// Changes the session's stream settings. Returns None if it isn't the current session.
    pub fn update(
        &self,
        id: &str,
        update: &StreamSettingsUpdate,
    ) -> Option<Result<StreamInfo, UpdateError>> {
        // The lock isn't held while updating: a failed encoder switch ends the session, and
        // ending takes the lock to stop it. The Arc keeps the session valid meanwhile.
        let session = self.find(id)?;
        let updated = session.update(update, &self.config);
        Some(updated.and_then(|()| {
            let state = lock(&self.state);
            if state
                .current
                .as_ref()
                .is_none_or(|current| current.id() != id)
            {
                return Err(UpdateError::Stopped);
            }
            Ok(self.info_of(&session))
        }))
    }

    fn find(&self, id: &str) -> Option<Arc<StreamSession>> {
        let state = lock(&self.state);
        state
            .current
            .as_ref()
            .filter(|session| session.id() == id)
            .cloned()
    }

    fn info_of(&self, session: &StreamSession) -> StreamInfo {
        let source = session.source_resolution();
        self.observe_session(session);
        StreamInfo {
            capabilities: self.capabilities.snapshot(),
            state: "active",
            controller_companion: session.gamepad_supported(),
            settings: session.settings(),
            limits: StreamLimits {
                resolution: self.config.largest_size(source),
                framerate: self.config.max_fps,
                bitrate_kbps: self.config.max_bitrate_kbps,
            },
        }
    }

    fn observe_session(&self, session: &StreamSession) {
        self.capabilities.update(|snapshot| {
            snapshot.observe_video(session.source_resolution(), session.encoder_options());
            snapshot.observe_input(session.input_unavailable(), session.touch_supported());
            snapshot.gamepad_supported = Some(session.gamepad_supported());
            // An offer without audio says nothing about the device's audio availability.
            if session.audio_requested() {
                snapshot.audio_unavailable_reason = session.audio_unavailable().map(str::to_owned);
                snapshot.audio_available = Some(snapshot.audio_unavailable_reason.is_none());
            }
        });
    }

    pub fn stop_connection_session(&self, id: &str) {
        self.finish(id, EndReason::ConnectionLost);
    }

    pub fn shutdown(&self) {
        self.shutting_down
            .store(true, std::sync::atomic::Ordering::SeqCst);
        let _setup = lock(&self.setup);
        let id = lock(&self.state)
            .current
            .as_ref()
            .map(|session| session.id().to_owned());
        if let Some(id) = id {
            self.finish(&id, EndReason::AgentShutdown);
        }
        self.shutdown_complete.send_replace(true);
    }
}

// A panic while a lock is held, e.g. during setup, poisons it. What the locks guard stays valid
// (a unit, or an Option that is only ever replaced whole), so later viewers take them anyway
// instead of failing until the agent restarts.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
mod tests {
    use std::panic;

    use super::*;

    #[test]
    fn takes_a_lock_that_a_panic_poisoned() {
        let setup = Mutex::new(Some(1));
        let _ = panic::catch_unwind(|| {
            let _held = setup.lock().unwrap();
            panic!("setup failed");
        });
        assert!(setup.is_poisoned());
        assert_eq!(*lock(&setup), Some(1));
    }
    fn test_sessions() -> Arc<ViewerSessions> {
        gstreamer::init().unwrap();
        ViewerSessions::new(
            EncoderInventory::discover().unwrap(),
            StreamConfig::default(),
            None,
        )
    }

    #[test]
    fn concurrent_discovery_shares_one_attempt_without_locking_snapshots() {
        use std::sync::{
            Barrier,
            atomic::{AtomicUsize, Ordering},
        };
        use std::time::Duration;
        let sessions = test_sessions();
        let calls = Arc::new(AtomicUsize::new(0));
        let barrier = Arc::new(Barrier::new(2));
        let worker = {
            let sessions = sessions.clone();
            let calls = calls.clone();
            let barrier = barrier.clone();
            std::thread::spawn(move || {
                sessions.discover_with(|| {
                    calls.fetch_add(1, Ordering::SeqCst);
                    barrier.wait();
                    // Other requests can take snapshots and inspect the registry during discovery.
                    std::thread::sleep(Duration::from_millis(50));
                    sessions
                        .capabilities
                        .update(|snapshot| snapshot.observe_input(None, false));
                })
            })
        };
        barrier.wait();
        assert!(sessions.capability_snapshot().input_available.is_none());
        assert!(!sessions.has_active_viewer());
        assert!(sessions.info("missing").is_none());
        sessions.discover_with(|| {
            calls.fetch_add(1, Ordering::SeqCst);
        });
        worker.join().unwrap();
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        assert_eq!(sessions.capability_snapshot().input_available, Some(true));
    }

    #[test]
    fn shutdown_prevents_further_discovery() {
        let sessions = test_sessions();
        sessions.shutdown();
        let snapshot = sessions.discover_with(|| panic!("A shutdown agent must not probe"));
        assert!(snapshot.source.is_none());
    }
    #[test]
    fn known_capabilities_return_without_waiting_for_the_setup_gate() {
        let sessions = test_sessions();
        sessions.capabilities.update(|snapshot| {
            snapshot.observe_video(
                Resolution {
                    width: 1920,
                    height: 1080,
                },
                &[],
            );
            snapshot.observe_input(None, false);
            snapshot.audio_available = Some(true);
        });
        let gate = lock(&sessions.setup);
        let (send, receive) = std::sync::mpsc::channel();
        let worker = {
            let sessions = sessions.clone();
            std::thread::spawn(move || send.send(sessions.discover_capabilities()).unwrap())
        };
        let snapshot = receive
            .recv_timeout(std::time::Duration::from_secs(1))
            .expect("Cached response waited for setup");
        assert!(!snapshot.unresolved());
        drop(gate);
        worker.join().unwrap();
    }
}
