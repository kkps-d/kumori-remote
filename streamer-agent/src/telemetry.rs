//! Optional runner snapshots on the game's host-backed runtime directory.

use std::io::{self, Write};
use std::path::Path;
use std::sync::{
    Arc, OnceLock,
    atomic::{AtomicU64, Ordering},
};
use std::time::Duration;

use tokio::time::{MissedTickBehavior, interval};

use crate::viewer_sessions::ViewerSessions;

static ENCODED: OnceLock<AtomicU64> = OnceLock::new();

pub fn frame_encoded() {
    if let Some(frames) = ENCODED.get() {
        frames.fetch_add(1, Ordering::Relaxed);
    }
}

pub fn start(sessions: Arc<ViewerSessions>) {
    let Some(directory) = std::env::var_os("GAME_STREAM_TELEMETRY_DIR") else {
        return;
    };
    if directory.is_empty() {
        return;
    }

    let frames = ENCODED.get_or_init(AtomicU64::default);
    tokio::spawn(async move {
        let directory = Path::new(&directory);
        let temporary = directory.join(format!("encoder.{}", uuid::Uuid::new_v4()));
        let target = directory.join("encoder.json");
        let mut tick = interval(Duration::from_secs(1));
        tick.set_missed_tick_behavior(MissedTickBehavior::Skip);
        loop {
            tick.tick().await;
            let total = frames.load(Ordering::Relaxed);
            let active = sessions.has_active_viewer();
            let _ = write_snapshot(&temporary, &target, total, active);
        }
    });
}

fn write_snapshot(temporary: &Path, target: &Path, total: u64, active: bool) -> io::Result<()> {
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(temporary)?;
    let result = writeln!(
        file,
        "{{\"version\":1,\"framesEncoded\":{total},\"active\":{active}}}"
    )
    .and_then(|()| std::fs::rename(temporary, target));
    if result.is_err() {
        let _ = std::fs::remove_file(temporary);
    }
    result
}
