"""Contract and safety regressions for the offline status dashboard."""

import copy
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

import generate


class GenerateTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.snapshot = json.loads((generate.REPO_ROOT / "STATUS.json").read_text())
        cls.template = (generate.REPO_ROOT / "tools/status/dashboard.html").read_text()

    def setUp(self):
        self.data = copy.deepcopy(self.snapshot)

    def render(self):
        return generate.render(
            self.data, self.template, generate.REPO_ROOT / ".local/status.html"
        )

    def test_real_snapshot_deterministic_generation(self):
        first = self.render()
        self.assertEqual(first, self.render())
        self.assertNotIn(generate.DATA_TOKEN, first)
        self.assertIn('"href": "../docs/configurations/B/README.md"', first)
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "nested/status.html"
            command = [
                sys.executable,
                str(generate.REPO_ROOT / "tools/status/generate.py"),
                "--output",
                str(output),
            ]
            subprocess.run(command, check=True, capture_output=True)
            original = output.read_bytes()
            subprocess.run(command, check=True, capture_output=True)
            self.assertEqual(original, output.read_bytes())
            output.unlink()
            subprocess.run(
                command + ["--validate-only"], check=True, capture_output=True
            )
            self.assertFalse(output.exists())

    def test_duplicate_ids_across_collections(self):
        for collection in ("config_b_acceptance", "matrices", "investigations"):
            with self.subTest(collection=collection):
                data = copy.deepcopy(self.snapshot)
                data[collection][0]["id"] = data["workstreams"][0]["items"][0]["id"]
                with self.assertRaisesRegex(ValueError, "duplicate ID"):
                    generate.validate(data)
        self.data["workstreams"][0]["items"][0]["id"] = self.data["workstreams"][0][
            "id"
        ]
        with self.assertRaisesRegex(ValueError, "duplicate ID"):
            generate.validate(self.data)

    def test_unknown_dependency(self):
        self.data["workstreams"][0]["items"][0]["depends_on"] = ["missing-id"]
        with self.assertRaisesRegex(ValueError, "unknown depends_on"):
            generate.validate(self.data)

    def test_invalid_enums(self):
        targets = [
            ("workstreams", "status"),
            ("config_b_acceptance", "status"),
            ("investigations", "mode"),
            ("investigations", "severity"),
            ("investigations", "status"),
        ]
        for collection, key in targets:
            with self.subTest(collection=collection, key=key):
                data = copy.deepcopy(self.snapshot)
                data[collection][0][key] = "unsupported"
                with self.assertRaisesRegex(ValueError, "invalid"):
                    generate.validate(data)
        self.data["workstreams"][0]["items"][0]["status"] = "pass"
        with self.assertRaisesRegex(ValueError, "invalid item"):
            generate.validate(self.data)
        self.data = copy.deepcopy(self.snapshot)
        self.data["matrices"][0]["rows"][0]["cells"][0]["state"] = "done"
        with self.assertRaisesRegex(ValueError, "invalid cell"):
            generate.validate(self.data)

    def test_matrix_evidence_required(self):
        for state in ("pass", "partial", "failed"):
            with self.subTest(state=state):
                cell = self.data["matrices"][0]["rows"][0]["cells"][0]
                cell.update(state=state, note="  ")
                with self.assertRaisesRegex(ValueError, "evidence note"):
                    generate.validate(self.data)

    def test_matrix_dimensions(self):
        self.data["matrices"][0]["rows"][0]["cells"].pop()
        with self.assertRaisesRegex(ValueError, "cell count"):
            generate.validate(self.data)

    def test_broken_local_path(self):
        self.data["workstreams"][0]["refs"][0]["href"] = "does-not-exist.md"
        with self.assertRaisesRegex(ValueError, "does not exist"):
            generate.validate(self.data)

    def test_unsafe_references(self):
        for href in (
            "../README.md",
            "docs/../../README.md",
            "/etc/passwd",
            "javascript:alert(1)",
            "data:text/html,hello",
            "//example.test/file",
            "docs/%2e%2e/README.md",
            "docs\\file.md",
            "file:///etc/passwd",
            "README.md?query=1",
        ):
            with self.subTest(href=href):
                with self.assertRaises(ValueError):
                    generate.local_reference(href, generate.REPO_ROOT)

    def test_symlink_escape(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "escape.md").symlink_to(generate.REPO_ROOT / "README.md")
            with self.assertRaisesRegex(ValueError, "escapes repository"):
                generate.local_reference("escape.md", root)

    def test_valid_and_broken_heading_anchor(self):
        generate.local_reference("docs/releases.md#acceptance-checks", generate.REPO_ROOT)
        with self.assertRaisesRegex(ValueError, "heading anchor"):
            generate.local_reference("docs/releases.md#does-not-exist", generate.REPO_ROOT)

    def test_github_heading_slugs(self):
        markdown = "# Hello, `World`!\n# Hello, `World`!\n# Hello World-1\n# Café / 日本語\n```md\n# Not a heading\n```\nSetext title\n---\n## [A link](where.md) &amp; <em>markup</em>\n"
        self.assertEqual(
            generate.markdown_anchors(markdown),
            {
                "hello-world",
                "hello-world-1",
                "hello-world-1-1",
                "café--日本語",
                "setext-title",
                "a-link--markup",
            },
        )

    def test_script_and_html_escaping(self):
        text = '</script><img src=x onerror="alert(1)">&\u2028\u2029'
        self.data["workstreams"][0]["summary"] = text
        rendered = self.render()
        embedded = re.search(
            r'<script id="status-data" type="application/json">(.*?)</script>',
            rendered,
            re.S,
        ).group(1)
        self.assertNotIn("<", embedded)
        self.assertNotIn(">", embedded)
        self.assertNotIn("&", embedded)
        self.assertNotIn("\u2028", embedded)
        self.assertNotIn("\u2029", embedded)
        self.assertEqual(json.loads(embedded)["workstreams"][0]["summary"], text)

    def test_completion_counts(self):
        items = [
            {"status": status}
            for status in (
                "done",
                "open",
                "partial",
                "blocked",
                "in_progress",
                "deferred",
                "skipped",
                "na",
            )
        ]
        self.assertEqual(generate.completion_counts(items), {"done": 1, "total": 5})
        self.assertEqual(generate.completion_counts([]), {"done": 0, "total": 0})
        embedded = re.search(
            r'<script id="status-data" type="application/json">(.*?)</script>',
            self.render(),
            re.S,
        ).group(1)
        prepared = json.loads(embedded)
        for stream in self.snapshot["workstreams"]:
            self.assertEqual(
                prepared["completion"][stream["id"]],
                generate.completion_counts(stream["items"]),
            )

    def test_template_token(self):
        with self.assertRaisesRegex(ValueError, "exactly one"):
            generate.render(
                self.data, "no token", generate.REPO_ROOT / ".local/status.html"
            )

    def test_external_reference_preserved(self):
        href = "https://github.com/kkps-d/kumori-remote/actions/runs/49080690088"
        self.assertIn(href, self.render())


if __name__ == "__main__":
    unittest.main()
