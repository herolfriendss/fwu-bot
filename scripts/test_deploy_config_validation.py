"""Runs the configuration validator embedded in deploy-pnd-v5-oracle.sh against temporary .env files."""
import os
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).with_name("deploy-pnd-v5-oracle.sh")
NODE = os.environ.get("NODE_BIN", "node")
PND = "1562643485981544559"
SHARED = "s" * 48  # fake value, never a real credential


def validator() -> str:
    text = SCRIPT.read_text(encoding="utf-8")
    match = re.search(r"<<'NODE'\n(.*?)\nNODE\n", text, re.S)
    assert match, "validator heredoc not found"
    return match.group(1)


def base_web() -> list:
    return [
        "VITE_SUPABASE_URL=https://example.supabase.co",
        "VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test",
        "SUPABASE_URL=https://example.supabase.co",
        "SUPABASE_PUBLISHABLE_KEY=sb_publishable_test",
        "SUPABASE_SERVICE_ROLE_KEY=service",
        "DISCORD_CLIENT_ID=500000000000000001",
        "DISCORD_CLIENT_SECRET=client-placeholder",
        "DISCORD_OAUTH_REDIRECT_URI=https://fwu.example/api/auth/callback",
        "DISCORD_BOT_TOKEN=token",
        "PND_OWNER_DISCORD_ID=300000000000000003",
        "SESSION_SECRET=" + "x" * 48,
        "BOT_SYNC_SECRET=" + SHARED,
    ]


def base_bot() -> list:
    return [
        "DISCORD_TOKEN=token",
        "SITE_URL=https://fwu.example",
        "BOT_SYNC_SECRET=" + SHARED,
        "V4_ALLOWED_GUILD_IDS=" + PND,
        "PND_OWNER_DISCORD_ID=300000000000000003",
        "WEBHOOK_ENCRYPTION_KEY=" + "a" * 64,
    ]


def without(lines: list, name: str) -> list:
    return [line for line in lines if not line.startswith(name + "=")]


def replaced(lines: list, line: str) -> list:
    return without(lines, line.split("=", 1)[0]) + [line]


def write_env(path: Path, lines: list) -> None:
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


class DeployConfigValidationTest(unittest.TestCase):
    def run_validator(self, web: list, bot: list):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "bot").mkdir()
            write_env(root / ".env", web)
            write_env(root / "bot" / ".env", bot)
            result = subprocess.run([NODE, "--input-type=module"], input=validator(), cwd=root,
                                    capture_output=True, text=True, timeout=60)
            return result, (root / ".env").read_text(encoding="utf-8")

    def test_legacy_configuration_passes_in_compatibility_mode(self):
        result, web_env = self.run_validator(base_web(), base_bot())
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(f"FWU_ALLOWED_GUILD_IDS={PND}\n", web_env)
        self.assertIn("Mode compatible", result.stderr)
        self.assertNotIn(SHARED, result.stdout + result.stderr)

    def test_fully_dedicated_configuration_passes_without_warning(self):
        web = without(base_web(), "BOT_SYNC_SECRET") + ["FWU_ALLOWED_GUILD_IDS=" + PND]
        for index, profile in enumerate(["FWU", "GUARD", "FDPDLAVOC", "SUCKME", "FISC", "INVESTPLUS"]):
            web.append(f"BOT_SYNC_SECRET_{profile}=" + chr(ord("a") + index) * 40)
            if profile != "FWU":
                web.append(f"PND_{profile}_GUILD_IDS=" + PND)
        bot = replaced(base_bot(), "BOT_SYNC_SECRET=" + "a" * 40)
        result, _ = self.run_validator(web, bot)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("Mode compatible", result.stderr)

    def test_missing_shared_and_dedicated_secrets_fails(self):
        result, _ = self.run_validator(without(base_web(), "BOT_SYNC_SECRET"), base_bot())
        self.assertEqual(result.returncode, 2)
        self.assertIn("BOT_SYNC_SECRET_GUARD", result.stderr)

    def test_dedicated_secret_reusing_shared_secret_fails(self):
        result, _ = self.run_validator(base_web() + ["BOT_SYNC_SECRET_GUARD=" + SHARED], base_bot())
        self.assertEqual(result.returncode, 2)

    def test_bot_secret_must_match_effective_fwu_secret(self):
        result, _ = self.run_validator(base_web(), replaced(base_bot(), "BOT_SYNC_SECRET=" + "z" * 48))
        self.assertEqual(result.returncode, 2)
        self.assertIn("BOT_SYNC_SECRET", result.stderr)

    def test_invalid_dedicated_guild_list_fails(self):
        result, _ = self.run_validator(base_web() + ["PND_GUARD_GUILD_IDS=not-a-snowflake"], base_bot())
        self.assertEqual(result.returncode, 2)


if __name__ == "__main__":
    unittest.main()
