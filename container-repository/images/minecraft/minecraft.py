#!/opt/minecraft-launcher/bin/python
"""Prepare vanilla installations separately from writable player sessions."""

import argparse
import hashlib
import json
import os
import re
import sys
import tempfile
import uuid
from pathlib import Path

import requests
from minecraft_launcher_lib import command, exceptions, install, natives, runtime

INSTALLATION_RECORD = "kumori-minecraft.json"
SOFTWARE = Path("/opt/minecraft")
PLAYER = Path("/home/player/.minecraft")
USERNAME = re.compile(r"[A-Za-z0-9_]{3,16}")
VERSION = re.compile(r"[0-9]+(?:\.[0-9]+){1,2}")


def read_version(software, version):
    if not isinstance(version, str) or not VERSION.fullmatch(version):
        raise ValueError("expected a vanilla release version such as 1.21.11")
    metadata = json.loads(
        (software / "versions" / version / f"{version}.json").read_text()
    )
    if (
        metadata["id"] != version
        or metadata["type"] != "release"
        or "inheritsFrom" in metadata
        or metadata["mainClass"] != "net.minecraft.client.main.Main"
    ):
        raise ValueError("only vanilla Minecraft releases are supported")
    return metadata


def java_executable(software, metadata):
    java = runtime.get_executable_path(metadata["javaVersion"]["component"], software)
    if java is None or not os.access(java, os.X_OK):
        raise ValueError("the prepared installation's Java runtime is missing")
    return java


def require_file(path):
    if not path.is_file() or path.stat().st_size == 0:
        raise ValueError(f"installation file is missing or empty: {path}")


def verify_files(software, metadata, all_assets=False):
    # The installer can return without a file when a download returns HTTP 404.
    classpath = command.get_minecraft_command(
        metadata["id"],
        software,
        {"executablePath": java_executable(software, metadata)},
    )
    for entry in classpath[classpath.index("-cp") + 1].split(os.pathsep):
        require_file(Path(entry))
    index = software / "assets" / "indexes" / f"{metadata['assetIndex']['id']}.json"
    require_file(index)
    logging = metadata.get("logging", {}).get("client")
    if logging:
        require_file(software / "assets" / "log_configs" / logging["file"]["id"])
    if all_assets:
        for asset in json.loads(index.read_text())["objects"].values():
            digest = asset["hash"]
            require_file(software / "assets" / "objects" / digest[:2] / digest)


def prepare(version, destination):
    if not VERSION.fullmatch(version):
        raise ValueError("expected a vanilla release version such as 1.21.11")
    record = destination / INSTALLATION_RECORD
    if record.exists():
        raise ValueError("installation is already prepared; use a new directory")
    destination.mkdir(parents=True, exist_ok=True)
    install.install_minecraft_version(version, destination)
    metadata = read_version(destination, version)
    verify_files(destination, metadata, all_assets=True)
    # Publish readiness only after downloads and verification have succeeded.
    record.write_text(json.dumps({"format_version": 1, "version": version}) + "\n")
    print(f"Prepared Minecraft {version} in {destination}")


def player_identity(player, requested_name):
    identity = player / ".kumori-offline-name"
    if identity.exists():
        name = identity.read_text().strip()
    else:
        name = requested_name
    if not USERNAME.fullmatch(name):
        raise ValueError(
            "offline name must be 3–16 ASCII letters, digits or underscores"
        )
    if not identity.exists():
        identity.write_text(name + "\n")
    digest = hashlib.md5(
        f"OfflinePlayer:{name}".encode("ascii"), usedforsecurity=False
    ).digest()
    return name, uuid.UUID(bytes=digest, version=3).hex


def positive_integer(environment, key, default):
    value = environment.get(key, default)
    if not re.fullmatch(r"[1-9][0-9]*", value):
        raise ValueError(f"{key} must be a positive integer")
    return int(value)


def video_options(player, fps):
    options = player / "options.txt"
    existing = options.read_text().splitlines() if options.exists() else ["lang:en_us"]
    managed = ("maxFps:", "enableVsync:", "fullscreen:")
    updated = [line for line in existing if not line.startswith(managed)]
    updated.extend([f"maxFps:{fps}", "enableVsync:true", "fullscreen:true"])
    with tempfile.NamedTemporaryFile(mode="w", dir=player, delete=False) as stream:
        temporary = Path(stream.name)
        try:
            stream.write("\n".join(updated) + "\n")
            stream.close()
            temporary.replace(options)
        finally:
            temporary.unlink(missing_ok=True)


def launch_command(software, player, session, environment):
    record = json.loads((software / INSTALLATION_RECORD).read_text())
    if record["format_version"] != 1:
        raise ValueError("unsupported prepared Minecraft installation format")
    metadata = read_version(software, record["version"])
    verify_files(software, metadata)
    heap = positive_integer(environment, "MINECRAFT_MAX_HEAP_MIB", "2048")
    if heap < 512:
        raise ValueError("MINECRAFT_MAX_HEAP_MIB must be at least 512")
    fps = positive_integer(environment, "DISPLAY_FPS", "60")
    width = positive_integer(environment, "DISPLAY_WIDTH", "1280")
    height = positive_integer(environment, "DISPLAY_HEIGHT", "720")
    player.mkdir(mode=0o700, parents=True, exist_ok=True)
    name, profile_id = player_identity(
        player, environment.get("MINECRAFT_OFFLINE_NAME") or "Player"
    )
    video_options(player, fps)
    native_directory = session / "natives"
    natives.extract_natives(metadata["id"], software, native_directory)
    options = {
        "username": name,
        "uuid": profile_id,
        "token": "0",
        "executablePath": java_executable(software, metadata),
        "gameDirectory": str(player),
        "nativesDirectory": str(native_directory),
        "enableLoggingConfig": True,
        "launcherName": "kumori",
        "customResolution": True,
        "resolutionWidth": str(width),
        "resolutionHeight": str(height),
        "jvmArguments": [
            "-Xms512M",
            f"-Xmx{heap}M",
            f"-Djava.io.tmpdir={session}",
            f"-Dorg.lwjgl.system.SharedLibraryExtractPath={native_directory}",
        ],
    }
    return command.get_minecraft_command(metadata["id"], software, options)


def launch():
    if os.getuid() != 1000:
        raise ValueError("expected to run as UID 1000")
    # Session extraction stays local; saves, options and caches use the player mount.
    session = Path(
        tempfile.mkdtemp(prefix="minecraft-", dir=os.environ["XDG_RUNTIME_DIR"])
    )
    arguments = launch_command(SOFTWARE, PLAYER, session, os.environ)
    for key in ("XDG_CACHE_HOME", "__GL_SHADER_DISK_CACHE_PATH"):
        Path(os.environ[key]).mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chdir(PLAYER)
    os.execvp("start-streamer", ["start-streamer", *arguments])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    preparation = commands.add_parser("prepare", help="download a vanilla installation")
    preparation.add_argument("version")
    preparation.add_argument("destination", type=Path)
    commands.add_parser("launch", help="launch a prepared read-only installation")
    args = parser.parse_args()
    try:
        if args.action == "prepare":
            prepare(args.version, args.destination.resolve())
        else:
            launch()
    except (
        OSError,
        ValueError,
        KeyError,
        exceptions.SecurityError,
        requests.RequestException,
    ) as error:
        sys.exit(f"minecraft-runtime: {error}")


if __name__ == "__main__":
    main()
