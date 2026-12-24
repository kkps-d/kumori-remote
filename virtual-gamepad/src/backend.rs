use std::ffi::{CStr, c_char, c_void};
use std::ptr::NonNull;

use crate::{PadState, Profile};

unsafe extern "C" {
    fn kumori_gamepad_open(dualsense: bool, error: *mut c_char, size: usize) -> *mut c_void;
    fn kumori_gamepad_submit(
        pad: *mut c_void,
        pressed: u16,
        axes: *const f32,
        error: *mut c_char,
        size: usize,
    ) -> bool;
    fn kumori_gamepad_nodes(pad: *mut c_void, paths: *mut c_char, size: usize) -> bool;
    fn kumori_gamepad_close(pad: *mut c_void);
}

pub struct Device(NonNull<c_void>);

// A device has exclusive ownership and libvirtualhid allows moving its handle between threads.
// The service mutex serializes every call on it.
unsafe impl Send for Device {}

impl Device {
    pub fn open(profile: Profile) -> Result<Self, String> {
        let mut error = [0; 512];
        // The bridge writes a terminated message into this buffer on failure.
        let pad = unsafe {
            kumori_gamepad_open(
                profile == Profile::DualSense,
                error.as_mut_ptr(),
                error.len(),
            )
        };
        NonNull::new(pad).map(Self).ok_or_else(|| message(&error))
    }

    pub fn submit(&mut self, state: &PadState) -> Result<(), String> {
        let pressed = state
            .buttons
            .iter()
            .fold(0, |bits, button| bits | (1 << *button as u8));
        let axes = [
            state.left_stick[0],
            state.left_stick[1],
            state.right_stick[0],
            state.right_stick[1],
            state.left_trigger,
            state.right_trigger,
            state.gyroscope[0],
            state.gyroscope[1],
            state.gyroscope[2],
        ];
        let mut error = [0; 512];
        // The bridge reads nine axes and does not retain the array or error buffer.
        let submitted = unsafe {
            kumori_gamepad_submit(
                self.0.as_ptr(),
                pressed,
                axes.as_ptr(),
                error.as_mut_ptr(),
                error.len(),
            )
        };
        if submitted {
            Ok(())
        } else {
            Err(message(&error))
        }
    }

    pub fn nodes(&self) -> Result<Vec<String>, String> {
        let mut paths = [0; 4096];
        // On success the bridge writes a terminated list of device paths into this buffer.
        if !unsafe { kumori_gamepad_nodes(self.0.as_ptr(), paths.as_mut_ptr(), paths.len()) } {
            return Err("could not read gamepad device paths".into());
        }
        Ok(message(&paths).lines().map(str::to_owned).collect())
    }
}

impl Drop for Device {
    fn drop(&mut self) {
        // This pointer came from a successful open and is owned by this handle.
        unsafe { kumori_gamepad_close(self.0.as_ptr()) };
    }
}

fn message(buffer: &[c_char]) -> String {
    // All caller-provided buffers are zero-initialized and the bridge uses snprintf for writes.
    unsafe { CStr::from_ptr(buffer.as_ptr()) }
        .to_string_lossy()
        .into_owned()
}
