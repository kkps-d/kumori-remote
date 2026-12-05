//! Diagnose the specific NVIDIA kernel/user-space mismatch without requiring NVML to be installed.

use std::ffi::c_uint;

use libloading::Library;

const NVML_SUCCESS: c_uint = 0;
const NVML_ERROR_LIB_RM_VERSION_MISMATCH: c_uint = 18;
const MISMATCH_DIAGNOSIS: &str = "NVIDIA driver/library version mismatch. The loaded NVIDIA kernel driver and user-space libraries are from different versions. Reboot the host to load the updated driver, then restart the agent.";

type NvmlCall = unsafe extern "C" fn() -> c_uint;

/// A confirmed mismatch is fatal even if another encoder could still run.
pub fn exit_on_driver_mismatch() {
    exit_if_confirmed(driver_mismatch());
}

fn exit_if_confirmed(diagnosis: Option<&str>) {
    if let Some(diagnosis) = diagnosis {
        eprintln!("Fatal: {diagnosis}");
        std::process::exit(1);
    }
}

fn driver_mismatch() -> Option<&'static str> {
    // SAFETY: NVML documents these no-argument C functions as returning nvmlReturn_t.
    // The library outlives its symbols and is shut down only after successful initialization.
    unsafe {
        let library = Library::new("libnvidia-ml.so.1").ok()?;
        let initialize = library.get::<NvmlCall>(b"nvmlInit_v2").ok()?;
        let shutdown = library.get::<NvmlCall>(b"nvmlShutdown").ok()?;
        diagnose_initialization(|| initialize(), || shutdown())
    }
}

fn diagnose_initialization(
    initialize: impl FnOnce() -> c_uint,
    shutdown: impl FnOnce() -> c_uint,
) -> Option<&'static str> {
    let status = initialize();
    if status == NVML_SUCCESS {
        let _ = shutdown();
    }
    // Missing drivers, permissions, and other NVML failures do not prove a version mismatch.
    (status == NVML_ERROR_LIB_RM_VERSION_MISMATCH).then_some(MISMATCH_DIAGNOSIS)
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;

    use super::*;

    #[test]
    fn diagnoses_only_the_explicit_version_mismatch() {
        for status in [0, 1, 4, 5, 6, 9, 12, 13, 15, 17, 19, 999] {
            assert!(diagnose_initialization(|| status, || NVML_SUCCESS).is_none());
        }
        assert_eq!(
            diagnose_initialization(|| NVML_ERROR_LIB_RM_VERSION_MISMATCH, || unreachable!()),
            Some(MISMATCH_DIAGNOSIS)
        );
    }

    #[test]
    fn balances_successful_initialization_and_skips_cleanup_after_failure() {
        for status in [NVML_SUCCESS, NVML_ERROR_LIB_RM_VERSION_MISMATCH, 9] {
            let shutdown_calls = Cell::new(0);
            diagnose_initialization(
                || status,
                || {
                    shutdown_calls.set(shutdown_calls.get() + 1);
                    NVML_SUCCESS
                },
            );
            assert_eq!(shutdown_calls.get(), usize::from(status == NVML_SUCCESS));
        }
    }
}
