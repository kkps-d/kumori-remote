//! Session records outlive their capture resources so a late subscriber can learn why it ended.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use serde::Serialize;
use tokio::sync::watch;

const RETENTION: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum EndReason {
    Replaced,
    UserDisconnected,
    AgentShutdown,
    CaptureFailed,
    ConnectionLost,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EndedSession {
    pub session_id: String,
    pub state: &'static str,
    pub reason: EndReason,
}

struct Record {
    ended_at: Option<Instant>,
    notification: watch::Sender<Option<EndedSession>>,
}

#[derive(Default)]
pub struct SessionRecords {
    records: HashMap<String, Record>,
}

impl SessionRecords {
    pub fn register(&mut self, id: &str) {
        self.prune(Instant::now());
        let (notification, _) = watch::channel(None);
        self.records.insert(
            id.into(),
            Record {
                ended_at: None,
                notification,
            },
        );
    }

    pub fn end(&mut self, id: &str, reason: EndReason) -> bool {
        self.end_at(id, reason, Instant::now())
    }

    fn end_at(&mut self, id: &str, reason: EndReason, now: Instant) -> bool {
        let Some(record) = self.records.get_mut(id) else {
            return false;
        };
        if record.ended_at.is_some() {
            return false;
        }
        record.ended_at = Some(now);
        // Retain the terminal value even with no subscribers; sending never waits for a reader.
        record.notification.send_replace(Some(EndedSession {
            session_id: id.into(),
            state: "ended",
            reason,
        }));
        true
    }

    pub fn ended(&mut self, id: &str) -> Option<EndedSession> {
        self.prune(Instant::now());
        self.records.get(id)?.notification.borrow().clone()
    }

    pub fn subscribe(&mut self, id: &str) -> Option<watch::Receiver<Option<EndedSession>>> {
        self.prune(Instant::now());
        Some(self.records.get(id)?.notification.subscribe())
    }

    fn prune(&mut self, now: Instant) {
        self.records.retain(|_, record| {
            record
                .ended_at
                .is_none_or(|ended| now.duration_since(ended) < RETENTION)
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn retains_first_reason_for_existing_and_late_subscribers() {
        for reason in [
            EndReason::Replaced,
            EndReason::UserDisconnected,
            EndReason::AgentShutdown,
            EndReason::CaptureFailed,
            EndReason::ConnectionLost,
        ] {
            let mut records = SessionRecords::default();
            records.register("viewer");
            let mut early = records.subscribe("viewer").unwrap();
            assert!(records.end("viewer", reason));
            assert!(!records.end("viewer", EndReason::ConnectionLost));
            early.changed().await.unwrap();
            let late = records.subscribe("viewer").unwrap();
            assert_eq!(early.borrow().as_ref().unwrap().reason, reason);
            assert_eq!(*early.borrow(), *late.borrow());
        }
    }

    #[test]
    fn expires_ended_records_but_keeps_active_sessions() {
        let mut records = SessionRecords::default();
        records.register("ended");
        records.register("active");
        let now = Instant::now();
        records.end_at("ended", EndReason::Replaced, now);
        records.prune(now + RETENTION - Duration::from_millis(1));
        assert!(records.ended("ended").is_some());
        records.prune(now + RETENTION);
        assert!(records.subscribe("ended").is_none());
        assert!(records.subscribe("active").is_some());
    }

    #[test]
    fn slow_subscriber_does_not_block_ending() {
        let mut records = SessionRecords::default();
        records.register("viewer");
        let _unread = records.subscribe("viewer").unwrap();
        assert!(records.end("viewer", EndReason::AgentShutdown));
        assert_eq!(
            records.ended("viewer").unwrap().reason,
            EndReason::AgentShutdown
        );
    }
}
