#![cfg(target_os = "linux")]

use std::fs;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

struct TestDirectory(PathBuf);

impl Drop for TestDirectory {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn mismatch_exits_before_capture_or_serving_requests() {
    let directory =
        TestDirectory(std::env::temp_dir().join(format!("kumori-nvml-{}", uuid::Uuid::new_v4())));
    fs::create_dir(&directory.0).unwrap();
    let source = directory.0.join("nvml.c");
    fs::write(
        &source,
        "unsigned int nvmlInit_v2(void) { return 18; }\nunsigned int nvmlShutdown(void) { return 0; }\n",
    )
    .unwrap();
    let compiler = Command::new("cc")
        .args(["-shared", "-fPIC"])
        .arg(&source)
        .arg("-o")
        .arg(directory.0.join("libnvidia-ml.so.1"))
        .output()
        .expect("The Linux development dependencies include a C compiler");
    assert!(
        compiler.status.success(),
        "{}",
        String::from_utf8_lossy(&compiler.stderr)
    );

    // A named source ensures a regression cannot open the user's capture-selection dialog.
    let config = directory.0.join("streamer-agent.toml");
    fs::write(
        &config,
        "[direct]\nport = 18095\nloopback_only = true\n[capture]\npipewire_node = \"kumori-nvml-test\"\nwidth_px = 640\nheight_px = 360\n",
    )
    .unwrap();
    let mut paths = vec![directory.0.clone()];
    if let Some(existing) = std::env::var_os("LD_LIBRARY_PATH") {
        paths.extend(std::env::split_paths(&existing));
    }
    let mut agent = Command::new(env!("CARGO_BIN_EXE_streamer-agent"))
        .arg("--config")
        .arg(config)
        .env("LD_LIBRARY_PATH", std::env::join_paths(paths).unwrap())
        .env_remove("GAME_STREAM_AGENT_URL")
        .env_remove("GAME_STREAM_LAUNCH_TOKEN")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    while agent.try_wait().unwrap().is_none() {
        if Instant::now() >= deadline {
            agent.kill().unwrap();
            let output = agent.wait_with_output().unwrap();
            panic!(
                "The agent did not exit on the mismatch: {}",
                String::from_utf8_lossy(&output.stderr)
            );
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    let output = agent.wait_with_output().unwrap();
    assert_eq!(output.status.code(), Some(1));
    let stderr = String::from_utf8(output.stderr).unwrap();
    assert!(stderr.contains("Fatal: NVIDIA driver/library version mismatch"));
    assert!(stderr.contains("Reboot the host"));
    assert!(!stderr.contains("panicked"));
    assert!(!String::from_utf8_lossy(&output.stdout).contains("Listening on port"));
}
