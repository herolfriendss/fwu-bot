import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import generate_bot_identities as g  # noqa: E402


class BotIdentityLogos(unittest.TestCase):
    def test_every_bot_has_a_transparent_logo(self):
        from PIL import Image
        for profile in g.BOTS:
            logo = Image.open(g.LOGOS / f"{profile}.png")
            self.assertEqual(logo.mode, "RGBA", profile)
            self.assertEqual(logo.getpixel((0, 0))[3], 0, profile)

    def test_lucide_licence_is_shipped(self):
        self.assertIn("ISC License", (g.LOGOS / "LICENCE-lucide.txt").read_text())

    def test_clean_frames_exclude_the_search_bar(self):
        self.assertNotIn(2, g.CLEAN_FRAMES)

    def test_no_product_name_in_banner_names(self):
        for name, _sub, _off in g.BOTS.values():
            self.assertNotIn("fwu", name.lower())


if __name__ == "__main__":
    unittest.main()
