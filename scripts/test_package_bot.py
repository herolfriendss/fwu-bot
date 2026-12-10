import runpy
import subprocess
import tempfile
import unittest
from pathlib import Path

PACKAGER = runpy.run_path(str(Path(__file__).with_name("package-bot.py")))
COLLECT_FILES = PACKAGER["collect_files"]


class BotArchiveAllowlistTests(unittest.TestCase):
    def test_only_tracked_allowed_sources_enter_the_archive(self):
        with tempfile.TemporaryDirectory(prefix="fwu-bot-archive-") as directory:
            root = Path(directory)
            subprocess.run(["git", "init", "-q"], cwd=root, check=True)
            tracked = [
                "bot/index.js",
                "bot/package.json",
                "bot/commands.js",
                "bot/.env",
                "bot/.env.example",
                "bot/data/runtime.sqlite",
                "bot/config/bots.json",
                "src/lib/slash-commands.ts",
                "src/lib/bot-profiles.ts",
                "src/lib/monobot-slash.ts",
            ]
            for name in tracked:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("test-only\n", encoding="utf-8")
            (root / "bot/untracked-secret.txt").write_text("not shipped\n", encoding="utf-8")
            subprocess.run(["git", "add", "-f", *tracked], cwd=root, check=True)

            names = {name for _, name in COLLECT_FILES(root)}
            self.assertEqual(
                names,
                {
                    "index.js", "package.json", "commands.js", ".env.example",
                    "slash-commands.ts", "bot-profiles.ts", "monobot-slash.ts",
                },
            )

    def test_tracked_symlinks_are_rejected(self):
        with tempfile.TemporaryDirectory(prefix="fwu-bot-archive-link-") as directory:
            root = Path(directory)
            subprocess.run(["git", "init", "-q"], cwd=root, check=True)
            for name in ("bot/index.js", "bot/package.json", *PACKAGER["SHARED_FILES"]):
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("test-only\n", encoding="utf-8")
            (root / "outside-secret.txt").write_text("not shipped\n", encoding="utf-8")
            (root / "bot/linked.js").symlink_to(root / "outside-secret.txt")
            subprocess.run(["git", "add", "-f", "bot", "src/lib"], cwd=root, check=True)

            with self.assertRaisesRegex(SystemExit, "Source symbolique refusée"):
                COLLECT_FILES(root)


if __name__ == "__main__":
    unittest.main()
