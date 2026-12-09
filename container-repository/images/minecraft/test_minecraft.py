"""Storage-boundary tests using the real pinned command generator, without downloads."""

import json
import os
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import minecraft


class MinecraftStorageTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.software = self.root / "software"
        self.player = self.root / "player"
        self.session = self.root / "session"
        self.session.mkdir()
        self.version = "1.21.11"
        self.java = self.software / "runtime/test-java/linux/test-java/bin/java"
        self.write(self.java, "#!/bin/sh\nexit 0\n")
        self.java.chmod(0o755)
        self.library = self.software / "libraries/org/example/native/1/native-1.jar"
        self.write(self.library, "library")
        native = self.library.with_name("native-1-natives-linux.jar")
        with zipfile.ZipFile(native, "w") as archive:
            archive.writestr("libexample.so", "native library")
        self.jar = self.software / f"versions/{self.version}/{self.version}.jar"
        self.write(self.jar, "client")
        self.write(self.software / "assets/indexes/test.json", '{"objects": {}}')
        metadata = {
            "id": self.version,
            "type": "release",
            "mainClass": "net.minecraft.client.main.Main",
            "javaVersion": {"component": "test-java", "majorVersion": 21},
            "assets": "test",
            "assetIndex": {"id": "test"},
            "arguments": {
                "jvm": [
                    "-cp",
                    "${classpath}",
                    "-Djava.library.path=${natives_directory}",
                ],
                "game": [
                    "--gameDir",
                    "${game_directory}",
                    "--assetsDir",
                    "${assets_root}",
                    "--username",
                    "${auth_player_name}",
                    "--uuid",
                    "${auth_uuid}",
                ],
            },
            "libraries": [
                {
                    "name": "org.example:native:1",
                    "natives": {"linux": "natives-linux"},
                    "downloads": {
                        "classifiers": {
                            "natives-linux": {
                                "path": str(
                                    native.relative_to(self.software / "libraries")
                                )
                            }
                        }
                    },
                }
            ],
        }
        self.write(self.jar.with_suffix(".json"), json.dumps(metadata))
        self.write(
            self.software / minecraft.INSTALLATION_RECORD,
            json.dumps({"format_version": 1, "version": self.version}),
        )
        network = patch(
            "requests.sessions.Session.request",
            side_effect=AssertionError("launch must not access the network"),
        )
        network.start()
        self.addCleanup(network.stop)

    def write(self, path, content):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)

    def command(self, **environment):
        return minecraft.launch_command(
            self.software, self.player, self.session, environment
        )

    def test_read_only_software_with_persistent_separate_player_data(self):
        before = {
            path.relative_to(self.software): path.read_bytes()
            for path in self.software.rglob("*")
            if path.is_file()
        }
        for path in self.software.rglob("*"):
            path.chmod(0o555 if path.is_dir() or path == self.java else 0o444)
        self.software.chmod(0o555)
        self.addCleanup(self.restore_permissions)
        if os.getuid() != 0:
            with self.assertRaises(PermissionError):
                (self.software / "unwanted-write").touch()

        arguments = self.command(MINECRAFT_OFFLINE_NAME="Alice", DISPLAY_FPS="90")
        self.assertEqual(arguments[0], str(self.java))
        self.assertEqual(arguments[arguments.index("--gameDir") + 1], str(self.player))
        self.assertEqual(
            arguments[arguments.index("--assetsDir") + 1], str(self.software / "assets")
        )
        for item in arguments[arguments.index("-cp") + 1].split(os.pathsep):
            self.assertTrue(Path(item).is_relative_to(self.software))
        self.assertEqual(
            (self.session / "natives/libexample.so").read_text(), "native library"
        )
        self.write(self.player / "saves/world/level.dat", "saved world")
        with (self.player / "options.txt").open("a") as stream:
            stream.write("music:0.5\n")
        second = self.command(MINECRAFT_OFFLINE_NAME="Bob")
        self.assertEqual(second[second.index("--username") + 1], "Alice")
        self.assertEqual(
            arguments[arguments.index("--uuid") + 1],
            second[second.index("--uuid") + 1],
        )
        self.assertEqual(
            (self.player / "saves/world/level.dat").read_text(), "saved world"
        )
        self.assertIn("music:0.5", (self.player / "options.txt").read_text())
        self.assertFalse((self.player / "libraries").exists())
        self.assertFalse((self.player / "assets").exists())
        after = {
            path.relative_to(self.software): path.read_bytes()
            for path in self.software.rglob("*")
            if path.is_file()
        }
        self.assertEqual(before, after)

    def restore_permissions(self):
        self.software.chmod(0o755)
        for path in self.software.rglob("*"):
            path.chmod(0o755 if path.is_dir() else 0o644)

    def test_missing_installation_fails_without_downloading_or_creating_player_state(
        self,
    ):
        self.jar.unlink()
        with self.assertRaisesRegex(ValueError, "missing or empty"):
            self.command()
        self.assertFalse(self.player.exists())

    def test_invalid_heap_or_identity_is_rejected(self):
        for heap in ("0", "511", "-1", "2G"):
            with (
                self.subTest(heap=heap),
                self.assertRaisesRegex(ValueError, "MINECRAFT_MAX_HEAP_MIB"),
            ):
                self.command(MINECRAFT_MAX_HEAP_MIB=heap)
        with self.assertRaisesRegex(ValueError, "offline name"):
            self.command(MINECRAFT_OFFLINE_NAME="invalid name")

    def test_preparation_never_rewrites_completed_installations(self):
        with self.assertRaisesRegex(ValueError, "already prepared"):
            minecraft.prepare(self.version, self.software)

    def test_failed_preparation_does_not_mark_installation_ready(self):
        (self.software / minecraft.INSTALLATION_RECORD).unlink()
        self.library.unlink()
        with (
            patch("minecraft.install.install_minecraft_version"),
            self.assertRaisesRegex(ValueError, "missing or empty"),
        ):
            minecraft.prepare(self.version, self.software)
        self.assertFalse((self.software / minecraft.INSTALLATION_RECORD).exists())


if __name__ == "__main__":
    unittest.main()
