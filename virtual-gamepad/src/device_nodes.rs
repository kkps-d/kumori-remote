use std::ffi::CString;
use std::fs;
use std::io;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};

use crate::{Device, Profile};

pub struct PublishedNodes(Vec<PathBuf>);

impl PublishedNodes {
    pub fn create(device: &Device, profile: Profile) -> Result<Self, String> {
        fs::create_dir_all("/dev/input").map_err(|error| error.to_string())?;
        let deadline = Instant::now() + Duration::from_secs(2);
        let paths = loop {
            let paths = device.nodes()?;
            let ready = paths
                .iter()
                .any(|path| path.starts_with("/dev/input/event"))
                && (profile != Profile::DualSense
                    || paths.iter().any(|path| path.starts_with("/dev/hidraw")));
            if ready {
                break paths;
            }
            if Instant::now() >= deadline {
                return Err("timed out waiting for controller nodes".into());
            }
            thread::sleep(Duration::from_millis(20));
        };
        let mut published = Self(Vec::new());
        for path in paths {
            let path = PathBuf::from(path);
            published
                .create_node(&path)
                .map_err(|error| format!("could not publish {}: {error}", path.display()))?;
        }
        Ok(published)
    }

    fn create_node(&mut self, path: &Path) -> io::Result<()> {
        let name = path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("");
        let (class, permissions) = match path.parent().and_then(Path::to_str) {
            Some("/dev/input") if numbered(name, "event") || numbered(name, "js") => {
                ("input", 0o644)
            }
            Some("/dev") if numbered(name, "hidraw") => ("hidraw", 0o666),
            _ => {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "unexpected device path",
                ));
            }
        };
        let value = fs::read_to_string(format!("/sys/class/{class}/{name}/dev"))?;
        let (major, minor) = value
            .trim()
            .split_once(':')
            .and_then(|(major, minor)| Some((major.parse().ok()?, minor.parse().ok()?)))
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "invalid device number"))?;
        let path_c = CString::new(path.as_os_str().as_bytes())?;
        // The backend holds the matching kernel device alive until after unlinking.
        if unsafe {
            libc::mknod(
                path_c.as_ptr(),
                libc::S_IFCHR | permissions,
                libc::makedev(major, minor),
            )
        } != 0
        {
            return Err(io::Error::last_os_error());
        }
        self.0.push(path.into());
        // SDL opens DualSense hidraw nodes read/write even for input-only use.
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(permissions))
    }
}

impl Drop for PublishedNodes {
    fn drop(&mut self) {
        for path in &self.0 {
            if let Err(error) = fs::remove_file(path) {
                eprintln!("Could not remove {}: {error}", path.display());
            }
        }
    }
}

fn numbered(name: &str, prefix: &str) -> bool {
    name.strip_prefix(prefix).is_some_and(|suffix| {
        !suffix.is_empty() && suffix.bytes().all(|byte| byte.is_ascii_digit())
    })
}
