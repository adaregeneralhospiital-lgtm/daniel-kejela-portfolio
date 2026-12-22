import json
import unittest
from pathlib import Path

import server


class CloudflareDefaultsTests(unittest.TestCase):
    def test_worker_defaults_match_local_server_defaults(self):
        defaults_path = Path(__file__).resolve().parents[1] / "cloudflare" / "default-content.json"
        cloudflare_defaults = json.loads(defaults_path.read_text(encoding="utf-8"))
        self.assertEqual(cloudflare_defaults, server.DEFAULT_CONTENT)


if __name__ == "__main__":
    unittest.main()
