//! Opt-in local measurements. Probes inspect buffer metadata without mapping pixel memory.

use std::collections::{BTreeMap, HashMap, VecDeque};
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use gstreamer as gst;
use gstreamer::prelude::*;
use serde::Serialize;

const MAX_PENDING: usize = 4096;
const MAX_SAMPLES: usize = 4096;

#[derive(Default)]
struct Pending {
    source: Option<Instant>,
    encoder: Option<Instant>,
}

#[derive(Default)]
struct State {
    generation: u64,
    pending: HashMap<u64, Pending>,
    pending_order: VecDeque<u64>,
    samples: Vec<Sample>,
    observations: BTreeMap<&'static str, Observation>,
    source_frames: u64,
    encoder_inputs: u64,
    encoded_frames: u64,
    unmatched_outputs: u64,
    evicted_timestamps: u64,
    discarded_samples: u64,
    finished: bool,
}

#[derive(Serialize)]
struct Sample {
    unix_ms: u128,
    preprocessing_ms: Option<f64>,
    encoding_ms: Option<f64>,
    source_to_h264_ms: Option<f64>,
}

#[derive(Serialize)]
struct Observation {
    caps: String,
    allocators: Vec<String>,
    memory_layout: Vec<(usize, usize, usize)>,
    video_meta: Option<String>,
}

pub struct VideoBenchmark {
    directory: PathBuf,
    state: Mutex<State>,
}

impl VideoBenchmark {
    pub fn open(id: &str) -> Option<Arc<Self>> {
        let root = std::env::var_os("KUMORI_VIDEO_BENCHMARK_DIR")?;
        if root.is_empty() {
            return None;
        }
        let directory = PathBuf::from(root).join(id);
        if let Err(error) = std::fs::create_dir_all(&directory) {
            tracing::warn!(%error, "Could not create video benchmark directory");
            return None;
        }
        let benchmark = Arc::new(Self {
            directory,
            state: Mutex::new(State::default()),
        });
        let weak = Arc::downgrade(&benchmark);
        std::thread::spawn(move || {
            loop {
                std::thread::sleep(std::time::Duration::from_secs(1));
                let Some(benchmark) = weak.upgrade() else {
                    return;
                };
                if benchmark.state.lock().unwrap().finished {
                    return;
                }
                benchmark.flush();
            }
        });
        Some(benchmark)
    }

    pub fn attach(self: &Arc<Self>, source: &gst::Pad, input: &gst::Pad, output: &gst::Pad) {
        let generation = {
            let mut state = self.state.lock().unwrap();
            state.generation += 1;
            state.pending.clear();
            state.pending_order.clear();
            state.observations.clear();
            state.generation
        };
        for (name, pad) in [
            ("source", source),
            ("encoder_input", input),
            ("h264", output),
        ] {
            let benchmark = Arc::downgrade(self);
            pad.add_probe(gst::PadProbeType::BUFFER, move |pad, info| {
                if let Some(benchmark) = benchmark.upgrade() {
                    benchmark.record(generation, name, pad, info);
                }
                gst::PadProbeReturn::Ok
            });
            let benchmark = Arc::downgrade(self);
            pad.add_probe(gst::PadProbeType::EVENT_DOWNSTREAM, move |_, info| {
                if info
                    .event()
                    .is_some_and(|event| event.type_() == gst::EventType::Caps)
                    && let Some(benchmark) = benchmark.upgrade()
                {
                    let mut state = benchmark.state.lock().unwrap();
                    if state.generation == generation {
                        state.observations.remove(name);
                    }
                }
                gst::PadProbeReturn::Ok
            });
        }
    }

    fn record(
        &self,
        generation: u64,
        stage: &'static str,
        pad: &gst::Pad,
        info: &gst::PadProbeInfo,
    ) {
        let Some(timestamp) = crate::encode_timing::running_time(pad, info) else {
            return;
        };
        let now = Instant::now();
        let mut state = self.state.lock().unwrap();
        if state.finished || state.generation != generation {
            return;
        }
        if !state.observations.contains_key(stage)
            && let Some(buffer) = info.buffer()
        {
            let allocators = (0..buffer.n_memory())
                .map(|index| {
                    buffer.peek_memory(index).allocator().map_or_else(
                        || "unknown".into(),
                        |allocator| allocator.memory_type().to_string(),
                    )
                })
                .collect();
            let memory_layout = (0..buffer.n_memory())
                .map(|index| buffer.peek_memory(index).sizes())
                .collect();
            #[cfg(target_os = "linux")]
            let video_meta = buffer
                .meta::<gstreamer_gl::gst_video::VideoMeta>()
                .map(|meta| format!("{:?}", meta));
            #[cfg(windows)]
            let video_meta = None;
            state.observations.insert(
                stage,
                Observation {
                    caps: pad
                        .current_caps()
                        .map_or(String::new(), |caps| caps.to_string()),
                    allocators,
                    memory_layout,
                    video_meta,
                },
            );
        }
        if stage == "h264" {
            state.encoded_frames += 1;
            let Some(pending) = state.pending.remove(&timestamp) else {
                state.unmatched_outputs += 1;
                return;
            };
            if state.samples.len() >= MAX_SAMPLES {
                state.discarded_samples += 1;
                return;
            }
            state.samples.push(Sample {
                unix_ms: SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap()
                    .as_millis(),
                preprocessing_ms: pending.source.zip(pending.encoder).map(|(start, end)| {
                    end.saturating_duration_since(start).as_secs_f64() * 1000.0
                }),
                encoding_ms: pending
                    .encoder
                    .map(|start| now.duration_since(start).as_secs_f64() * 1000.0),
                source_to_h264_ms: pending
                    .source
                    .map(|start| now.duration_since(start).as_secs_f64() * 1000.0),
            });
        } else {
            while state
                .pending_order
                .front()
                .is_some_and(|key| !state.pending.contains_key(key))
            {
                state.pending_order.pop_front();
            }
            if !state.pending.contains_key(&timestamp) {
                if state.pending_order.len() >= MAX_PENDING
                    && let Some(oldest) = state.pending_order.pop_front()
                    && state.pending.remove(&oldest).is_some()
                {
                    state.evicted_timestamps += 1;
                }
                state.pending_order.push_back(timestamp);
            }
            if stage == "source" {
                state.source_frames += 1;
                state.pending.entry(timestamp).or_default().source = Some(now);
            } else {
                state.encoder_inputs += 1;
                state.pending.entry(timestamp).or_default().encoder = Some(now);
            }
        }
    }

    pub fn finish(&self) {
        self.state.lock().unwrap().finished = true;
        self.flush();
    }

    fn flush(&self) {
        let result = (|| -> Result<(), Box<dyn std::error::Error>> {
            // Keep file writes serialized with finish(), but never write files on a streaming thread.
            let mut state = self.state.lock().unwrap();
            let path = self.directory.join("frames.csv");
            let new = !path.exists();
            let mut file = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(path)?;
            if new {
                writeln!(
                    file,
                    "unix_ms,preprocessing_ms,encoding_ms,source_to_h264_ms"
                )?;
            }
            for sample in state.samples.drain(..) {
                let value = |value: Option<f64>| value.map_or(String::new(), |v| format!("{v:.6}"));
                writeln!(
                    file,
                    "{},{},{},{}",
                    sample.unix_ms,
                    value(sample.preprocessing_ms),
                    value(sample.encoding_ms),
                    value(sample.source_to_h264_ms)
                )?;
            }
            let counters_path = self.directory.join("counters.csv");
            let new_counters = !counters_path.exists();
            let mut counters = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(counters_path)?;
            if new_counters {
                writeln!(
                    counters,
                    "unix_ms,source_buffers,encoder_inputs,h264_frames,unmatched_outputs,evicted_timestamps,discarded_samples"
                )?;
            }
            let unix_ms = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis();
            writeln!(
                counters,
                "{unix_ms},{},{},{},{},{},{}",
                state.source_frames,
                state.encoder_inputs,
                state.encoded_frames,
                state.unmatched_outputs,
                state.evicted_timestamps,
                state.discarded_samples
            )?;
            let metadata = serde_json::json!({
                "observations": state.observations,
                "generation": state.generation,
                "sourceFrames": state.source_frames,
                "encoderInputs": state.encoder_inputs,
                "encodedFrames": state.encoded_frames,
                "unmatchedOutputs": state.unmatched_outputs,
                "evictedTimestamps": state.evicted_timestamps,
                "discardedSamples": state.discarded_samples,
                "finished": state.finished,
            });
            let temporary = self.directory.join("metadata.tmp");
            std::fs::write(&temporary, serde_json::to_vec_pretty(&metadata)?)?;
            std::fs::rename(temporary, self.directory.join("metadata.json"))?;
            Ok(())
        })();
        if let Err(error) = result {
            tracing::warn!(%error, "Could not write video benchmark measurements");
        }
    }
}
