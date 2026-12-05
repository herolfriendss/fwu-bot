import ast
import re
import struct
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = (HERE / "generate_bot_identities.py").read_text()
LOGOS = HERE / "identity-logos"


def literal(name):
    """Lit une constante du générateur sans l'importer (Pillow absent de la CI)."""
    for node in ast.parse(SOURCE).body:
        if isinstance(node, ast.Assign) and any(getattr(t, "id", None) == name for t in node.targets):
            return node.value
    raise KeyError(name)


BOTS = ast.literal_eval(literal("BOTS"))


class BotIdentityLogos(unittest.TestCase):
    def test_every_bot_has_a_transparent_png_logo(self):
        for profile in BOTS:
            data = (LOGOS / f"{profile}.png").read_bytes()
            self.assertEqual(data[:8], b"\x89PNG\r\n\x1a\n", profile)
            width, height, depth, color = struct.unpack(">IIBB", data[16:26])
            self.assertEqual((width, height, depth, color), (512, 512, 8, 6), profile)  # RGBA

    def test_lucide_licence_is_shipped(self):
        self.assertIn("ISC License", (LOGOS / "LICENCE-lucide.txt").read_text())

    def test_clean_frames_exclude_the_search_bar(self):
        self.assertRegex(SOURCE, re.compile(r"^CLEAN_FRAMES = \(0, 1\) \+", re.M))

    def test_no_product_name_in_banner_names(self):
        for name, _sub, _off in BOTS.values():
            self.assertNotIn("fwu", name.lower())


if __name__ == "__main__":
    unittest.main()
