"""Exercise bootstrap failure and cancellation paths without Wine or a GPU."""

import os
from pathlib import Path
import signal
import subprocess
import tempfile
import unittest

SOURCE = Path(__file__).resolve().parent
BLOCKING_CLIENT = """#!/bin/bash
set -eu
trap 'touch "$TEST_ROOT/stopped"; exit 0' TERM
touch "$TEST_ROOT/ready"
while true; do sleep 0.02; done
"""


class BootstrapTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.tools = self.root / "bin"
        self.tools.mkdir()
        self.prefix = self.root / "prefix"
        self.prefix.mkdir()
        self.environment = dict(
            os.environ,
            TEST_ROOT=str(self.root),
            WINEPREFIX=str(self.prefix),
            PATH=str(self.tools) + ":" + os.environ["PATH"],
            KUMORI_VIRTUAL_GAMEPAD="1",
            VKD3D_SHADER_CACHE_PATH=str(self.prefix / "cache/vkd3d"),
            XDG_CACHE_HOME=str(self.prefix / "cache"),
            __GL_SHADER_DISK_CACHE_PATH=str(self.prefix / "cache/nvidia"),
        )
        self.environment.pop("BASH_ENV", None)
        self.tool("wineboot", "#!/bin/bash\nexit 0\n")
        self.tool("wineserver", "#!/bin/bash\nexit 0\n")
        self.tool("id", "#!/bin/bash\necho 1000\n")
        self.tool(
            "wine",
            """#!/bin/bash
set -eu
case $1 in
sc)
    if [[ ! -e $TEST_ROOT/repaired ]]; then
        printf '%s\n' "${TEST_SC_OUTPUT:-}"
        exit "${TEST_SC_STATUS:-0}"
    fi
    ;;
rundll32) touch "$TEST_ROOT/repaired" ;;
reg) printf '%s\n' "$*" >> "$TEST_ROOT/registry-commands" ;;
esac
""",
        )

    def tool(self, name, script):
        path = self.tools / name
        path.write_text(script)
        path.chmod(0o755)

    def run_script(self, script):
        process = subprocess.Popen(
            ["bash", str(script)],
            env=self.environment,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            start_new_session=True,
        )
        try:
            stdout, stderr = process.communicate(timeout=4)
            return process.returncode, stdout, stderr
        finally:
            # A failed cancellation regression must not leave a blocked fixture.
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            process.wait()

    def inject_term_before_pid_assignment(self):
        # Signal after the client starts and before the parent records its PID.
        hook = self.root / "signal-hook.sh"
        hook.write_text(r"""set -T
trap 'if [[ $BASH_COMMAND == "bootstrap_pid=\$!" ]]; then
    trap - DEBUG
    for ((attempt=0; attempt<100; attempt++)); do
        if [[ -e $TEST_ROOT/ready ]]; then break; fi
        sleep 0.01
    done
    [[ -e $TEST_ROOT/ready ]] || exit 99
    kill -TERM "$BASHPID"
fi' DEBUG
""")
        self.environment["BASH_ENV"] = str(hook)

    def test_missing_service_uses_shipped_inf(self):
        self.environment.update(
            TEST_SC_STATUS="36",
            TEST_SC_OUTPUT="err:sc:query_service failed to open service 1060",
        )
        status, _, error = self.run_script(SOURCE / "prepare-wine-prefix.sh")
        self.assertEqual(status, 0, error)
        self.assertTrue((self.root / "repaired").exists())

    def test_colliding_exit_code_does_not_repair_service(self):
        self.environment.update(TEST_SC_STATUS="36", TEST_SC_OUTPUT="SCM error 548")
        status, _, error = self.run_script(SOURCE / "prepare-wine-prefix.sh")
        self.assertEqual(status, 36)
        self.assertIn("SCM error 548", error)
        self.assertFalse((self.root / "repaired").exists())

    def test_unexpected_failure_preserves_diagnostics(self):
        self.environment.update(TEST_SC_STATUS="7", TEST_SC_OUTPUT="SCM RPC failure")
        status, _, error = self.run_script(SOURCE / "prepare-wine-prefix.sh")
        self.assertEqual(status, 7)
        self.assertIn("SCM RPC failure", error)
        self.assertFalse((self.root / "repaired").exists())

    def test_longer_error_code_does_not_match_service_not_found(self):
        self.environment.update(
            TEST_SC_STATUS="36",
            TEST_SC_OUTPUT="err:sc:query_service failed to open service 10600",
        )
        status, _, error = self.run_script(SOURCE / "prepare-wine-prefix.sh")
        self.assertEqual(status, 36)
        self.assertIn("10600", error)
        self.assertFalse((self.root / "repaired").exists())

    def test_opt_out_restores_udev_discovery(self):
        self.environment["KUMORI_VIRTUAL_GAMEPAD"] = "0"
        status, _, error = self.run_script(SOURCE / "prepare-wine-prefix.sh")
        self.assertEqual(status, 0, error)
        self.assertIn("/d 0 /f", (self.root / "registry-commands").read_text())

    def test_helper_cancels_and_reaps_early_wineboot(self):
        self.tool("wineboot", BLOCKING_CLIENT)
        self.inject_term_before_pid_assignment()
        status, _, error = self.run_script(SOURCE / "prepare-wine-prefix.sh")
        self.assertEqual(status, 143, error)
        self.assertTrue((self.root / "stopped").exists())

    def check_launcher_cancellation(self, game, executable):
        assets = self.root / "assets"
        installation = assets / game / executable
        installation.parent.mkdir(parents=True)
        installation.write_text("fixture")
        launcher = self.root / "launcher.sh"
        source = SOURCE.parent / game / f"start-{game}.sh"
        launcher.write_text(
            source.read_text()
            .replace(f"/opt/{game}", str(assets / game))
            .replace("/opt/wine-devel/bin/wineserver", str(self.tools / "wineserver"))
        )
        self.tool("prepare-wine-prefix", BLOCKING_CLIENT)
        self.inject_term_before_pid_assignment()
        status, _, error = self.run_script(launcher)
        self.assertEqual(status, 0, error)
        self.assertTrue((self.root / "stopped").exists())
        self.assertTrue((self.prefix / ".kumori-prefix-initializing").exists())

    def test_witcher_launcher_cancels_before_pid_assignment(self):
        self.check_launcher_cancellation("witcher3", "bin/x64_dx12/witcher3.exe")

    def test_cyberpunk_launcher_cancels_before_pid_assignment(self):
        self.check_launcher_cancellation("cyberpunk2077", "bin/x64/Cyberpunk2077.exe")


if __name__ == "__main__":
    unittest.main()
