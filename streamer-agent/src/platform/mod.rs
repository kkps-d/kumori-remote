//! Everything that differs per OS: capture, audio, encoders, display lookup and input
//! injection. Each OS module provides the items re-exported below, and shared code uses only
//! these.

#[cfg(windows)]
mod windows;
// `self::` because a bare `windows` would also name the `windows` crate.
#[cfg(windows)]
use self::windows as os;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
use self::linux as os;

#[cfg(all(test, target_os = "linux"))]
pub use os::output_caps;
pub use os::{
    Capture, DisplayGpu, ENCODERS, InputInjector, TouchInjector, audio_capture, audio_unavailable,
    probe_encoder, runs_on, show_cursor, use_physical_pixels,
};
#[cfg(target_os = "linux")]
pub use os::{EisConnection, GamepadBridge, open_pipewire_socket};

/// Linux driver updates can leave user-space libraries incompatible with the loaded kernel module.
pub fn exit_on_driver_mismatch() {
    #[cfg(target_os = "linux")]
    os::exit_on_driver_mismatch();
}

pub fn validate_video_environment() -> Result<(), String> {
    #[cfg(target_os = "linux")]
    return os::validate_video_environment();
    #[cfg(windows)]
    Ok(())
}

/// An encoder this OS can use, if it is installed.
pub struct EncoderDefinition {
    pub id: &'static str,
    pub label: &'static str,
    /// Matches the element factory names that provide it.
    pub factory_pattern: &'static str,
    /// Whether it encodes on a GPU, i.e. its factory has the Hardware class.
    pub on_gpu: bool,
    /// The encoder bin's description, from the factory name and the bitrate in kbps.
    pub describe: fn(&str, i32) -> String,
}
