#!/usr/bin/python3
"""Cache the owned installation's menu skin; never ship Blizzard assets."""

import hashlib
import json
import re
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile

from PIL import Image

MENU = "UI/Widgets/EscMenu/Human/"
TEXTURES = {
    "background": MENU + "human-options-menu-background.blp",
    "border": MENU + "human-options-menu-border.blp",
    "button-up": MENU + "human-options-button-border-up.blp",
    "button-down": MENU + "human-options-button-border-down.blp",
    "highlight": MENU + "human-options-button-highlight.blp",
    "field": MENU + "editbox-background.blp",
    "field-border": MENU + "editbox-border.blp",
    "cursor": "UI/Cursor/HumanCursor.blp",
    "inventory-slot": "UI/Widgets/Console/Human/human-inventory-slotfiller.blp",
}
FONT = "Fonts/FRIZQT__.TTF"
INFO_PANEL_STRINGS = "UI/FrameDef/InfoPanelStrings.fdf"
FRAME_DEFINITIONS = "UI/FrameDef/FrameDef.toc"


def decode_texture(path):
    data = path.read_bytes()
    if data[:4] != b"BLP1":
        raise ValueError(f"Expected a classic BLP1 texture: {path.name}")
    compression, alpha, width, height, encoding = struct.unpack_from("<5I", data, 4)
    if not 0 < width <= 2048 or not 0 < height <= 2048:
        raise ValueError("Invalid texture dimensions")
    if compression != 1 or encoding not in (3, 4, 5) or alpha not in (0, 8):
        raise ValueError("Unsupported classic paletted BLP1 layout")
    offset, length = (
        struct.unpack_from("<I", data, 28)[0],
        struct.unpack_from("<I", data, 92)[0],
    )
    count = width * height
    if (
        offset < 1180
        or length != count * (2 if alpha else 1)
        or offset + length > len(data)
    ):
        raise ValueError("Invalid BLP1 pixel planes")
    # WC3 stores alpha after the indices; the palette's fourth byte is unused.
    palette = b"".join(
        bytes((r, g, b)) for b, g, r, _ in struct.iter_unpack("<4B", data[156:1180])
    )
    image = Image.frombytes("P", (width, height), data[offset : offset + count])
    image.putpalette(palette)
    image = image.convert("RGBA")
    plane = data[offset + count : offset + length] if alpha else bytes([255]) * count
    image.putalpha(Image.frombytes("L", (width, height), plane))
    return struct.pack("<II", width, height) + image.tobytes()


def font_family(path):
    data = path.read_bytes()
    for index in range(struct.unpack_from(">H", data, 4)[0]):
        tag, _, offset, _ = struct.unpack_from(">4sIII", data, 12 + 16 * index)
        if tag != b"name":
            continue
        _, count, strings = struct.unpack_from(">3H", data, offset)
        for entry in range(count):
            platform, _, _, name, length, start = struct.unpack_from(
                ">6H", data, offset + 6 + entry * 12
            )
            if name == 1 and platform in (1, 3):
                raw = data[offset + strings + start : offset + strings + start + length]
                return raw.decode("utf-16-be" if platform == 3 else "mac_roman").encode(
                    "ascii"
                )
    raise ValueError("Game font has no usable family name")


def prepare(source, destination):
    available = {path.name.lower(): path for path in source.iterdir() if path.is_file()}
    archives = [
        available[name]
        for name in (
            "war3.mpq",
            "war3local.mpq",
            "war3x.mpq",
            "war3xlocal.mpq",
            "war3patch.mpq",
        )
        if name in available
    ]
    # Metadata is enough for a local derived cache; hash the extractor to invalidate code changes.
    identity = [hashlib.sha256(Path(__file__).read_bytes()).hexdigest()]
    identity += [(p.name, p.stat().st_size, p.stat().st_mtime_ns) for p in archives]
    signature = json.dumps(identity)
    outputs = [
        "font.ttf",
        "font.txt",
        "containerz-warkey-strings.fdf",
        "FrameDef.toc",
        *(name + ".rgba" for name in TEXTURES),
    ]
    marker = destination / "source.json"
    if (
        marker.exists()
        and marker.read_text() == signature
        and all((destination / p).is_file() for p in outputs)
    ):
        print("Warkey: using cached game menu skin")
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(
        prefix=".warkey-skin-", dir=destination.parent
    ) as temporary:
        stage = Path(temporary)
        for archive in archives:
            # Missing members are normal in patch/local archives. Required files are checked below.
            subprocess.run(
                [
                    "smpq",
                    "-x",
                    "-f",
                    str(archive),
                    *TEXTURES.values(),
                    FONT,
                    INFO_PANEL_STRINGS,
                    FRAME_DEFINITIONS,
                ],
                cwd=stage,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=False,
            )
        for name, member in TEXTURES.items():
            (stage / (name + ".rgba")).write_bytes(decode_texture(stage / member))
        shutil.copyfile(stage / FONT, stage / "font.ttf")
        (stage / "font.txt").write_bytes(font_family(stage / FONT))
        # Keep the native label's font, position and visibility by changing its text only.
        strings = (stage / INFO_PANEL_STRINGS).read_bytes()
        strings, replacements = re.subn(
            rb'(?m)^([ \t]*INVENTORY[ \t]+"[^"\r\n]*)"',
            rb'\1 (F8)"',
            strings,
            count=1,
        )
        if replacements != 1:
            raise ValueError("Game UI strings have no Inventory label")
        (stage / "containerz-warkey-strings.fdf").write_bytes(strings)
        # Classic WC3 bypasses local-file lookup for its built-in string-table names.
        # A distinct name makes the native parser read our player-local copy.
        frames = (stage / FRAME_DEFINITIONS).read_bytes()
        original_table = INFO_PANEL_STRINGS.replace("/", "\\").encode("ascii")
        if frames.count(original_table) != 1:
            raise ValueError("Game UI manifest has no unique Inventory string table")
        frames = frames.replace(
            original_table, b"UI\\FrameDef\\containerz-warkey-strings.fdf", 1
        )
        (stage / "FrameDef.toc").write_bytes(frames)
        destination.mkdir(exist_ok=True)
        # Publish the marker last, so interrupted preparation is retried before launching.
        for name in outputs:
            (stage / name).replace(destination / name)
        marker.write_text(signature)
    print("Warkey: prepared menu textures and font from the local game archives")


if __name__ == "__main__":
    try:
        prepare(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
    except (OSError, ValueError, struct.error) as error:
        sys.exit(f"Warkey skin preparation failed: {error}")
