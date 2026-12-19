#!/usr/bin/env python3
"""Validate STATUS.json and build a portable, offline dashboard."""

import argparse
import copy
import html
import json
import os
from pathlib import Path, PurePosixPath
import re
import unicodedata
from urllib.parse import quote, unquote, urlsplit

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_TOKEN = "<!-- STATUS_DATA -->"
ENUMS = {
    "workstream": {"active", "planned", "deferred", "completed"},
    "item": {
        "done",
        "in_progress",
        "partial",
        "open",
        "blocked",
        "deferred",
        "skipped",
    },
    "acceptance": {"done", "partial", "open", "blocked"},
    "cell": {"pass", "partial", "failed", "untested", "skipped", "na"},
    "mode": {"diagnostic_only", "active", "deferred"},
    "severity": {"high", "medium", "low"},
    "investigation": {"diagnosing", "reproduced", "open", "deferred"},
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def nonempty(value, context):
    require(
        isinstance(value, str) and bool(value.strip()),
        f"{context}: expected non-empty text",
    )


def fields(value, names, context):
    require(isinstance(value, dict), f"{context}: expected object")
    for name in names:
        require(name in value, f"{context}: missing {name}")


def array(value, context):
    require(isinstance(value, list), f"{context}: expected array")
    return value


def markdown_anchors(text):
    """GitHub heading slugs, including Unicode and duplicate suffixes; ignore fences."""
    anchors = set()
    fence = None
    lines = text.splitlines()
    for index, line in enumerate(lines):
        marker = re.match(r"^ {0,3}(`{3,}|~{3,})", line)
        if marker:
            token = marker.group(1)
            if fence is None:
                fence = token
            elif token[0] == fence[0] and len(token) >= len(fence):
                fence = None
            continue
        if fence is not None:
            continue
        heading = re.match(r"^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$", line)
        title = None
        if heading:
            title = heading.group(1)
        elif (
            index + 1 < len(lines)
            and line.strip()
            and re.fullmatch(r" {0,3}(?:=+|-+)\s*", lines[index + 1])
        ):
            title = line.strip()
        if title is None:
            continue
        title = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", title)
        title = html.unescape(re.sub(r"<[^>]*>", "", title)).lower()
        slug = "".join(
            character
            for character in title
            if character in " -_" or unicodedata.category(character)[0] in "LNM"
        )
        slug = slug.replace(" ", "-")
        candidate = slug
        suffix = 0
        while candidate in anchors:
            suffix += 1
            candidate = f"{slug}-{suffix}"
        anchors.add(candidate)
    return anchors


def local_reference(href, root):
    nonempty(href, "reference href")
    require(
        not any(ord(character) < 32 for character in href),
        f"invalid reference: {href!r}",
    )
    parts = urlsplit(href)
    if parts.scheme:
        require(
            href.startswith(("https://", "http://")) and bool(parts.netloc),
            f"invalid URL: {href}",
        )
        return None
    require(not parts.netloc and not parts.query, f"invalid local reference: {href}")
    path_text = unquote(parts.path)
    path = PurePosixPath(path_text)
    require(
        bool(path_text)
        and not path.is_absolute()
        and "\\" not in path_text
        and ":" not in path_text,
        f"invalid local path: {href}",
    )
    require(
        all(part not in {"", ".", ".."} for part in path_text.split("/")),
        f"unclean local path: {href}",
    )
    target = (root / path_text).resolve()
    require(target.is_relative_to(root.resolve()), f"path escapes repository: {href}")
    require(target.is_file(), f"local file does not exist: {href}")
    if parts.fragment:
        require(
            target.suffix.lower() in {".md", ".markdown"},
            f"heading requires Markdown: {href}",
        )
        require(
            unquote(parts.fragment)
            in markdown_anchors(target.read_text(encoding="utf-8")),
            f"heading anchor does not exist: {href}",
        )
    return target, parts.fragment


def walk_references(value, root, output=None):
    if isinstance(value, dict):
        if "refs" in value:
            for ref in array(value["refs"], "refs"):
                fields(ref, ("label", "href"), "reference")
                nonempty(ref["label"], "reference label")
                local = local_reference(ref["href"], root)
                if output is not None and local is not None:
                    target, fragment = local
                    ref["href"] = quote(
                        Path(os.path.relpath(target, output.parent)).as_posix(),
                        safe="/",
                    )
                    if fragment:
                        ref["href"] += "#" + fragment
        for key, child in value.items():
            if key != "refs":
                walk_references(child, root, output)
    elif isinstance(value, list):
        for child in value:
            walk_references(child, root, output)


def completion_counts(items):
    eligible = [
        item for item in items if item["status"] not in {"deferred", "skipped", "na"}
    ]
    return {
        "done": sum(item["status"] == "done" for item in eligible),
        "total": len(eligible),
    }


def validate(data, root=REPO_ROOT):
    fields(
        data,
        (
            "updated",
            "authoritative_source",
            "focus",
            "workstreams",
            "config_b_acceptance",
            "matrices",
            "investigations",
        ),
        "snapshot",
    )
    require(
        bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", data["updated"])),
        "invalid updated date",
    )
    require(
        data["authoritative_source"] == "STATUS.json",
        "authoritative_source must be STATUS.json",
    )
    identities = set()
    dependencies = []

    def identity(value):
        nonempty(value.get("id"), "id")
        require(value["id"] not in identities, f"duplicate ID: {value['id']}")
        identities.add(value["id"])

    def enum(value, key, kind):
        require(
            isinstance(value.get(key), str) and value[key] in ENUMS[kind],
            f"invalid {kind} {key}: {value.get(key)}",
        )

    for stream in array(data["workstreams"], "workstreams"):
        fields(
            stream,
            ("id", "title", "status", "summary", "constraints", "refs", "items"),
            "workstream",
        )
        identity(stream)
        enum(stream, "status", "workstream")
        nonempty(stream["title"], "workstream title")
        nonempty(stream["summary"], "workstream summary")
        for constraint in array(stream["constraints"], "constraints"):
            nonempty(constraint, "constraint")
        for item in array(stream["items"], "items"):
            fields(
                item,
                (
                    "id",
                    "title",
                    "status",
                    "area",
                    "depends_on",
                    "next_step",
                    "note",
                    "refs",
                ),
                "item",
            )
            identity(item)
            enum(item, "status", "item")
            for key in ("title", "area", "next_step", "note"):
                nonempty(item[key], f"item {key}")
            dependencies.extend(array(item["depends_on"], "depends_on"))
    for item in array(data["config_b_acceptance"], "config_b_acceptance"):
        fields(item, ("id", "title", "status", "note"), "acceptance")
        identity(item)
        enum(item, "status", "acceptance")
        nonempty(item["title"], "acceptance title")
        nonempty(item["note"], "acceptance note")
    for matrix in array(data["matrices"], "matrices"):
        fields(matrix, ("id", "title", "columns", "rows"), "matrix")
        identity(matrix)
        nonempty(matrix["title"], "matrix title")
        columns = array(matrix["columns"], "columns")
        require(
            bool(columns)
            and all(isinstance(column, str) and column.strip() for column in columns),
            "invalid matrix columns",
        )
        require(len(set(columns)) == len(columns), "duplicate matrix columns")
        for row in array(matrix["rows"], "rows"):
            fields(row, ("title", "cells"), "row")
            nonempty(row["title"], "row title")
            cells = array(row["cells"], "cells")
            require(
                len(cells) == len(columns), "matrix cell count does not match columns"
            )
            for cell in cells:
                fields(cell, ("state", "note"), "cell")
                enum(cell, "state", "cell")
                require(isinstance(cell["note"], str), "cell note must be text")
                if cell["state"] in {"pass", "partial", "failed"}:
                    nonempty(cell["note"], "matrix evidence note")
    for investigation in array(data["investigations"], "investigations"):
        fields(
            investigation,
            (
                "id",
                "title",
                "mode",
                "severity",
                "status",
                "summary",
                "constraints",
                "next_step",
                "refs",
            ),
            "investigation",
        )
        identity(investigation)
        enum(investigation, "mode", "mode")
        enum(investigation, "severity", "severity")
        enum(investigation, "status", "investigation")
        for key in ("title", "summary", "next_step"):
            nonempty(investigation[key], f"investigation {key}")
        for constraint in array(investigation["constraints"], "constraints"):
            nonempty(constraint, "constraint")
    require(
        data["focus"] in {stream["id"] for stream in data["workstreams"]},
        "unknown focus workstream",
    )
    for dependency in dependencies:
        require(
            isinstance(dependency, str) and dependency in identities,
            f"unknown depends_on ID: {dependency}",
        )
    walk_references(data, root)


def render(data, template, output, root=REPO_ROOT):
    validate(data, root)
    require(
        template.count(DATA_TOKEN) == 1,
        "template must contain exactly one STATUS_DATA token",
    )
    prepared = copy.deepcopy(data)
    walk_references(prepared, root, output.resolve())
    prepared["completion"] = {
        stream["id"]: completion_counts(stream["items"])
        for stream in data["workstreams"]
    }
    serialized = json.dumps(prepared, ensure_ascii=False, sort_keys=True, indent=2)
    for character in "<>&\u2028\u2029":
        serialized = serialized.replace(character, f"\\u{ord(character):04x}")
    return template.replace(DATA_TOKEN, serialized)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=REPO_ROOT / "STATUS.json")
    parser.add_argument(
        "--template", type=Path, default=REPO_ROOT / "tools/status/dashboard.html"
    )
    parser.add_argument("--output", type=Path, default=REPO_ROOT / ".local/status.html")
    parser.add_argument("--validate-only", action="store_true")
    arguments = parser.parse_args()
    try:
        data = json.loads(arguments.input.read_text(encoding="utf-8"))
        validate(data)
        if arguments.validate_only:
            print("Status snapshot is valid.")
            return
        result = render(
            data, arguments.template.read_text(encoding="utf-8"), arguments.output
        )
        arguments.output.parent.mkdir(parents=True, exist_ok=True)
        arguments.output.write_text(result, encoding="utf-8")
        print(f"Generated {arguments.output}")
    except (OSError, ValueError, TypeError, KeyError) as error:
        parser.exit(1, f"status: {error}\n")


if __name__ == "__main__":
    main()
