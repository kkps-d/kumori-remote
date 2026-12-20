"""Offline rehearsal: the Docker stub never contacts a daemon or registry."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "build-images.sh"


class PublishingTest(unittest.TestCase):
    def test_pushes_and_captures_digests_without_overwrite(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            docker = directory / "docker"
            docker.write_text(
                "#!/usr/bin/env python3\n"
                "import os, sys\n"
                "with open(os.environ['DOCKER_LOG'], 'a') as output:\n"
                "    output.write(' '.join(sys.argv[1:]) + '\\n')\n"
                "if sys.argv[1:3] == ['image', 'inspect']:\n"
                "    print(sys.argv[-1].rsplit(':', 1)[0] + '@sha256:' + 'a' * 64)\n"
            )
            docker.chmod(0o700)
            mapping = directory / "mapping.json"
            log = directory / "docker.log"
            environment = {
                **os.environ,
                "PATH": f"{directory}:{os.environ['PATH']}",
                "REGISTRY_HOST": "registry.example.test:5443",
                "PUBLISH_TAG": "test-release",
                "DIGEST_MAPPING": str(mapping),
                "DOCKER_LOG": str(log),
            }
            subprocess.run(["bash", str(SCRIPT)], env=environment, check=True)
            published = json.loads(mapping.read_text())
            self.assertEqual(len(published), 6)
            self.assertTrue(all("@sha256:" in image for image in published.values()))
            calls = log.read_text()
            self.assertEqual(sum(line.startswith("push ") for line in calls.splitlines()), 6)
            self.assertIn("--platform linux/amd64", calls)
            result = subprocess.run(["bash", str(SCRIPT)], env=environment, capture_output=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(log.read_text(), calls)


if __name__ == "__main__":
    unittest.main()
