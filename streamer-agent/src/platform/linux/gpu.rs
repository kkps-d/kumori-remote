//! Identifies the capture GPU and matches encoder devices to it through DRM and PCI.

use std::ffi::{CStr, c_char, c_int, c_uint, c_void};
use std::fs;
use std::os::unix::fs::{FileTypeExt, MetadataExt};
use std::path::{Path, PathBuf};

use gstreamer as gst;
use gstreamer::glib::translate::from_glib_full;
use gstreamer::prelude::*;
use libloading::Library;
use rustix::fs::{Dev, major, minor};
use tracing::debug;

use super::wayland_gpu::gnome_render_device;

const DRM_MAJOR: u32 = 226;

pub struct DisplayGpu {
    device: PathBuf,
    pub description: String,
}

impl DisplayGpu {
    /// Bind EGL to the same physical device as capture, including on multi-GPU desktops.
    pub fn egl_display(&self) -> Result<gstreamer_gl::GLDisplay, String> {
        type QueryDevices = unsafe extern "C" fn(c_int, *mut *mut c_void, *mut c_int) -> c_uint;
        type QueryString = unsafe extern "C" fn(*mut c_void, c_int) -> *const c_char;
        const EGL_DRM_DEVICE_FILE_EXT: c_int = 0x3233;
        const EGL_DRM_RENDER_NODE_FILE_EXT: c_int = 0x3377;

        // SAFETY: EGL's extension functions use these published C signatures. Device handles
        // remain owned by EGL. GstGLDisplay wraps the selected device;
        // from_glib_full owns the newly created GObject, whose library is also linked by gst-gl.
        unsafe {
            let egl = Library::new("libEGL.so.1").map_err(|error| error.to_string())?;
            let get_proc = egl
                .get::<unsafe extern "C" fn(*const c_char) -> *const c_void>(b"eglGetProcAddress")
                .map_err(|error| error.to_string())?;
            let devices_fn = get_proc(c"eglQueryDevicesEXT".as_ptr());
            let string_fn = get_proc(c"eglQueryDeviceStringEXT".as_ptr());
            if devices_fn.is_null() || string_fn.is_null() {
                return Err("EGL device enumeration is unavailable".into());
            }
            let query_devices: QueryDevices = std::mem::transmute(devices_fn);
            let query_string: QueryString = std::mem::transmute(string_fn);
            let mut count = 0;
            if query_devices(0, std::ptr::null_mut(), &mut count) == 0
                || !(1..=256).contains(&count)
            {
                return Err("Could not enumerate EGL devices".into());
            }
            let mut devices = vec![std::ptr::null_mut(); count as usize];
            if query_devices(count, devices.as_mut_ptr(), &mut count) == 0 {
                return Err("Could not read EGL devices".into());
            }
            let device_index = devices
                .into_iter()
                .take(count as usize)
                .enumerate()
                .find(|(_, device)| {
                    [EGL_DRM_RENDER_NODE_FILE_EXT, EGL_DRM_DEVICE_FILE_EXT]
                        .into_iter()
                        .any(|attribute| {
                            let value = query_string(*device, attribute);
                            if value.is_null() {
                                return false;
                            }
                            let Ok(path) = CStr::from_ptr(value).to_str() else {
                                return false;
                            };
                            fs::metadata(path)
                                .ok()
                                .and_then(|metadata| drm_number(&metadata))
                                .and_then(drm_device)
                                .is_some_and(|physical| physical == self.device)
                        })
                })
                .map(|(index, _)| index as c_uint)
                .ok_or("No EGL device matched the capture GPU")?;
            let gst_gl = Library::new("libgstgl-1.0.so.0").map_err(|error| error.to_string())?;
            let create = gst_gl
                .get::<unsafe extern "C" fn(c_uint) -> *mut gstreamer_gl::ffi::GstGLDisplay>(
                    b"gst_gl_display_egl_device_new",
                )
                .map_err(|error| error.to_string())?;
            let display = create(device_index);
            if display.is_null() {
                return Err("Could not create the capture GPU's EGL display".into());
            }
            Ok(from_glib_full(display))
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct PciAddress {
    domain: u32,
    bus: u8,
    slot: u8,
    function: u8,
}

impl PciAddress {
    fn parse(address: &str) -> Option<Self> {
        let (domain, rest) = address.split_once(':')?;
        let (bus, rest) = rest.split_once(':')?;
        let (slot, function) = rest.split_once('.')?;
        Some(Self {
            domain: u32::from_str_radix(domain, 16).ok()?,
            bus: u8::from_str_radix(bus, 16).ok()?,
            slot: u8::from_str_radix(slot, 16).ok()?,
            function: u8::from_str_radix(function, 16).ok()?,
        })
    }
}

struct DrmNode {
    number: Dev,
    device: PathBuf,
}

pub fn find_capture_gpu(portal: bool) -> Option<DisplayGpu> {
    let renderer = if portal {
        Some(gnome_render_device()?)
    } else {
        None
    };
    let nodes = drm_nodes(Path::new("/dev/dri"))?;
    let device = capture_device(&nodes, renderer)?;
    let description = device.file_name()?.to_string_lossy().into_owned();
    debug!(%description, ?renderer, "Resolved the Linux capture GPU");
    Some(DisplayGpu {
        device: device.to_owned(),
        description,
    })
}

fn drm_nodes(directory: &Path) -> Option<Vec<DrmNode>> {
    let mut nodes = Vec::new();
    for entry in fs::read_dir(directory).ok()? {
        let metadata = entry.ok()?.metadata().ok()?;
        let Some(number) = drm_number(&metadata) else {
            continue;
        };
        nodes.push(DrmNode {
            number,
            device: drm_device(number)?,
        });
    }
    Some(nodes)
}

fn capture_device(nodes: &[DrmNode], renderer: Option<Dev>) -> Option<&Path> {
    if let Some(renderer) = renderer {
        return nodes
            .iter()
            .find(|node| node.number == renderer)
            .map(|node| node.device.as_path());
    }
    let first = &nodes.first()?.device;
    nodes
        .iter()
        .all(|node| &node.device == first)
        .then_some(first.as_path())
}

pub fn runs_on(factory: &gst::ElementFactory, gpu: &DisplayGpu) -> bool {
    let Ok(encoder) = factory.create().build() else {
        return false;
    };
    if encoder.find_property("device-path").is_some() {
        return va_device(&encoder).is_some_and(|device| device == gpu.device);
    }
    if encoder.find_property("cuda-device-id").is_some() {
        return gpu
            .device
            .file_name()
            .and_then(|name| PciAddress::parse(name.to_str()?))
            .is_some_and(|address| {
                cuda_pci_address(encoder.property("cuda-device-id")) == Some(address)
            });
    }
    false
}

pub(super) fn uses_radeonsi(factory: &str) -> bool {
    // Mesa normally selects RadeonSI for AMD DRM devices. Honor explicit driver overrides.
    if std::env::var_os("LIBVA_DRIVER_NAME").is_some_and(|name| name != "radeonsi") {
        return false;
    }
    gst::ElementFactory::make(factory)
        .build()
        .ok()
        .and_then(|encoder| va_device(&encoder))
        .and_then(|device| fs::read_to_string(device.join("vendor")).ok())
        .is_some_and(|vendor| vendor.trim() == "0x1002")
}

fn va_device(encoder: &gst::Element) -> Option<PathBuf> {
    encoder.find_property("device-path")?;
    let path = encoder.property::<Option<String>>("device-path")?;
    drm_device(drm_number(&fs::metadata(path).ok()?)?)
}

fn drm_number(metadata: &fs::Metadata) -> Option<Dev> {
    let number = metadata.rdev();
    (metadata.file_type().is_char_device() && major(number) == DRM_MAJOR).then_some(number)
}

fn drm_device(number: Dev) -> Option<PathBuf> {
    Path::new("/sys/dev/char")
        .join(format!("{}:{}", major(number), minor(number)))
        .join("device")
        .canonicalize()
        .ok()
}

fn cuda_pci_address(ordinal: u32) -> Option<PciAddress> {
    // SAFETY: These symbols are loaded from the CUDA driver and use its documented C signatures.
    // The writable outputs remain valid for the calls, and the library outlives every symbol.
    unsafe {
        let driver = Library::new("libcuda.so.1").ok()?;
        let init = driver
            .get::<unsafe extern "C" fn(c_uint) -> c_int>(b"cuInit")
            .ok()?;
        let get_device = driver
            .get::<unsafe extern "C" fn(*mut c_int, c_int) -> c_int>(b"cuDeviceGet")
            .ok()?;
        let get_address = driver
            .get::<unsafe extern "C" fn(*mut c_char, c_int, c_int) -> c_int>(b"cuDeviceGetPCIBusId")
            .ok()?;
        let ordinal = c_int::try_from(ordinal).ok()?;
        let mut device = 0;
        let mut address = [0_u8; 32];
        if init(0) != 0
            || get_device(&mut device, ordinal) != 0
            || get_address(address.as_mut_ptr().cast(), address.len() as c_int, device) != 0
        {
            return None;
        }
        PciAddress::parse(CStr::from_bytes_until_nul(&address).ok()?.to_str().ok()?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rustix::fs::makedev;

    fn node(minor: u32, device: &str) -> DrmNode {
        DrmNode {
            number: makedev(DRM_MAJOR, minor),
            device: PathBuf::from(device),
        }
    }

    #[test]
    fn counts_card_and_render_node_as_one_gpu() {
        let nodes = [node(0, "/gpu-a"), node(128, "/gpu-a")];
        assert_eq!(capture_device(&nodes, None), Some(Path::new("/gpu-a")));
    }

    #[test]
    fn no_device_or_ambiguous_devices_are_unknown() {
        assert_eq!(capture_device(&[], None), None);
        let nodes = [node(0, "/gpu-a"), node(128, "/gpu-a"), node(129, "/gpu-b")];
        assert_eq!(capture_device(&nodes, None), None);
    }

    #[test]
    fn feedback_selects_its_exact_gpu_and_never_falls_back_to_another() {
        let nodes = [node(0, "/gpu-a"), node(128, "/gpu-a"), node(129, "/gpu-b")];
        assert_eq!(
            capture_device(&nodes, Some(makedev(226, 0))),
            Some(Path::new("/gpu-a"))
        );
        assert_eq!(
            capture_device(&nodes, Some(makedev(226, 129))),
            Some(Path::new("/gpu-b"))
        );
        assert_eq!(capture_device(&nodes[..1], Some(makedev(226, 129))), None);
    }

    #[test]
    fn compares_cuda_and_drm_pci_addresses_without_relying_on_the_vendor() {
        assert_eq!(
            PciAddress::parse("00000000:01:00.0"),
            PciAddress::parse("0000:01:00.0")
        );
        assert_ne!(
            PciAddress::parse("0000:01:00.0"),
            PciAddress::parse("0000:02:00.0")
        );
        assert_ne!(
            PciAddress::parse("0000:01:00.0"),
            PciAddress::parse("0001:01:00.0")
        );
        assert_eq!(PciAddress::parse("renderD128"), None);
    }
}
