"""Run inside kumori/wc3 with prepared assets mounted read-only at /opt/wc3."""

import os
from pathlib import Path
import subprocess
import tempfile
import unittest


class LauncherStorageTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.prefix = self.root / "player"
        self.prefix.mkdir()
        tools = self.root / "bin"
        tools.mkdir()
        streamer = tools / "start-streamer"
        streamer.write_text("#!/bin/bash\nexit 0\n")
        streamer.chmod(0o755)
        self.environment = dict(
            os.environ,
            WINEPREFIX=str(self.prefix),
            PATH=str(tools) + ":" + os.environ["PATH"],
            XDG_CACHE_HOME=str(self.prefix / "cache"),
            __GL_SHADER_DISK_CACHE_PATH=str(self.prefix / "cache/nvidia"),
        )

    def launch(self):
        return subprocess.run(
            ["start-wc3"],
            env=self.environment,
            capture_output=True,
            text=True,
            timeout=30,
        )

    def test_shared_assets_and_player_data_survive_restart(self):
        result = self.launch()
        self.assertEqual(result.returncode, 0, result.stderr)
        game = self.prefix / "game"
        for asset in Path("/opt/wc3").rglob("*"):
            if not asset.is_file() or asset.name == ".kumori-installation.json":
                continue
            link = game / asset.relative_to("/opt/wc3")
            self.assertTrue(link.is_symlink(), str(link))
            self.assertEqual(link.resolve(), asset.resolve())
        shared_archive = game / "war3.mpq"
        with self.assertRaises(OSError):
            shared_archive.open("r+b")
        player_paths = [
            "save/test.w3z",
            "replay/test.w3g",
            "Screenshots/test.tga",
            "Logs/test.log",
            "Maps/Download/custom.w3x",
            "CustomKeys.txt",
            "bncache.dat",
        ]
        for name in player_paths:
            (game / name).write_text("persistent player data")
        result = self.launch()
        self.assertEqual(result.returncode, 0, result.stderr)
        for name in player_paths:
            self.assertEqual((game / name).read_text(), "persistent player data")

    def test_warkey_deployment_opt_out_and_settings_persistence(self):
        result = self.launch()
        self.assertEqual(result.returncode, 0, result.stderr)
        game = self.prefix / "game"
        module = game / "containerz-warkey.mix"
        self.assertEqual(
            module.read_bytes(),
            Path("/usr/local/lib/wc3/containerz-warkey.mix").read_bytes(),
        )
        self.assertFalse(module.is_symlink())
        inventory_text = game / "UI/FrameDef/containerz-warkey-strings.fdf"
        self.assertTrue(inventory_text.is_symlink())
        self.assertEqual(
            inventory_text.resolve(),
            game / "containerz-warkey-skin/containerz-warkey-strings.fdf",
        )
        self.assertRegex(
            inventory_text.read_bytes(), rb'INVENTORY\s+"Inventory \(F8\)"'
        )
        inventory_manifest = game / "UI/FrameDef/FrameDef.toc"
        self.assertTrue(inventory_manifest.is_symlink())
        self.assertIn(
            b"UI\\FrameDef\\containerz-warkey-strings.fdf",
            inventory_manifest.read_bytes(),
        )
        marker = game / "containerz-warkey-skin/source.json"
        original_marker_time = marker.stat().st_mtime_ns
        settings = game / "containerz-warkey.ini"
        settings.write_text("[Bindings]\nVersion=1\nSlot0Key=81\nSlot0Mods=0\n")
        original_settings = settings.read_bytes()
        self.environment["WC3_WARKEY"] = "0"
        result = self.launch()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(module.exists())
        self.assertFalse(inventory_text.exists())
        self.assertFalse(inventory_manifest.exists())
        self.assertEqual(settings.read_bytes(), original_settings)
        self.environment["WC3_WARKEY"] = "1"
        result = self.launch()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(module.is_file())
        self.assertIn("using cached game menu skin", result.stdout)
        self.assertEqual(marker.stat().st_mtime_ns, original_marker_time)
        self.assertEqual(settings.read_bytes(), original_settings)

    def test_existing_player_ui_override_is_preserved(self):
        manifest = self.prefix / "game/UI/FrameDef/FrameDef.toc"
        manifest.parent.mkdir(parents=True)
        manifest.write_text("existing player UI manifest")
        for flag in ("1", "0"):
            self.environment["WC3_WARKEY"] = flag
            result = self.launch()
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(manifest.read_text(), "existing player UI manifest")
            self.assertFalse(manifest.is_symlink())

    def test_invalid_warkey_flag_is_rejected(self):
        self.environment["WC3_WARKEY"] = "yes"
        result = self.launch()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("WC3_WARKEY must be 0 or 1", result.stderr)

    def test_legacy_copy_fails_without_overwriting_player_data(self):
        game = self.prefix / "game"
        game.mkdir()
        legacy = game / "war3.exe"
        legacy.write_text("old installation")
        result = self.launch()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("legacy copied asset", result.stderr)
        self.assertEqual(legacy.read_text(), "old installation")

    def test_interrupted_wine_setup_preserves_old_data(self):
        old_save = self.prefix / "drive_c/old-save.w3z"
        old_save.parent.mkdir()
        old_save.write_text("preserve me")
        result = self.launch()
        self.assertEqual(result.returncode, 0, result.stderr)
        backups = list(self.prefix.glob(".incomplete-prefix.*/drive_c/old-save.w3z"))
        self.assertEqual(len(backups), 1)
        self.assertEqual(backups[0].read_text(), "preserve me")


if __name__ == "__main__":
    unittest.main()
