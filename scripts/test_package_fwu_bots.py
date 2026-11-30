import runpy
import subprocess
import tempfile
import unittest
from pathlib import Path

MODULE = Path(__file__).with_name("package-fwu-bots.py")
PACKAGER = runpy.run_path(str(MODULE))
INSTALLER = PACKAGER["INSTALLER"]
COMMON_ENV_KEYS = set(PACKAGER["COMMON_ENV_KEYS"])
COMMON_ENV_REGEX = PACKAGER["COMMON_ENV_REGEX"]
FULL_INSTALLER = (Path(__file__).parent / "installation" / "TOUT-INSTALLER.sh").read_text(encoding="utf-8")


class SpecialisedBotEnvironmentTests(unittest.TestCase):
    def test_installer_uses_only_the_explicit_shared_environment_allowlist(self):
        rendered = INSTALLER.format(
            profile="guard",
            token_env="PND_GUARD_TOKEN",
            token_name="GUARD",
            label="GUARD",
            memory="600M",
            common_env_regex=COMMON_ENV_REGEX,
        )
        self.assertIn(f"grep -E '^({COMMON_ENV_REGEX})=' \"$FWU_ENV\" || true", rendered)
        self.assertNotIn("grep -vE '^(DISCORD_TOKEN|PND_[A-Z]+_TOKEN", rendered)

    def test_webhook_key_is_injected_only_into_suckme_package(self):
        with tempfile.TemporaryDirectory(prefix="fwu-webhook-key-") as directory:
            source_env = Path(directory) / "bot.env"
            key = "ab" * 32
            source_env.write_text(f"WEBHOOK_ENCRYPTION_KEY={key}\n", encoding="utf-8")

            for profile in ("guard", "suckme"):
                rendered = INSTALLER.format(
                    profile=profile,
                    token_env=f"PND_{profile.upper()}_TOKEN",
                    token_name=profile.upper(),
                    label=profile.upper(),
                    memory="600M",
                    common_env_regex=COMMON_ENV_REGEX,
                )
                marker = "# Only SUCK ME owns /webhook. Keep the encryption key out of every other bot package."
                self.assertIn(marker, rendered)
                block = rendered.split(marker, 1)[1].split("unset TOKEN_VALUE_OWN", 1)[0]
                script = "\n".join([
                    "set -euo pipefail",
                    f'PROFILE="{profile}"',
                    f'FWU_ENV="{source_env}"',
                    'own="base"',
                    'fail() { echo "$*" >&2; exit 1; }',
                    block,
                    'printf "%s" "$own"',
                ])
                result = subprocess.run(["bash", "-c", script], capture_output=True, text=True, check=False)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual("WEBHOOK_ENCRYPTION_KEY=" in result.stdout, profile == "suckme")

            source_env.write_text("WEBHOOK_ENCRYPTION_KEY=invalid\n", encoding="utf-8")
            rendered = INSTALLER.format(
                profile="suckme",
                token_env="PND_SUCKME_TOKEN",
                token_name="SUCKME",
                label="SUCK ME",
                memory="600M",
                common_env_regex=COMMON_ENV_REGEX,
            )
            block = rendered.split("# Only SUCK ME owns /webhook. Keep the encryption key out of every other bot package.", 1)[1].split("unset TOKEN_VALUE_OWN", 1)[0]
            script = "\n".join([
                "set -euo pipefail",
                'PROFILE="suckme"',
                f'FWU_ENV="{source_env}"',
                'own="base"',
                'fail() { echo "$*" >&2; exit 1; }',
                block,
            ])
            result = subprocess.run(["bash", "-c", script], capture_output=True, text=True, check=False)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("Clé webhook centrale absente ou invalide", result.stderr)

    def test_installer_requires_the_matching_profile_database_credential_and_rejects_all_legacy_fallback_modes(self):
        with tempfile.TemporaryDirectory(prefix="fwu-profile-db-") as directory:
            root = Path(directory)
            web_env = root / "web.env"
            bot_env = root / "bot.env"
            web_env.write_text(
                "SHARED_DATABASE_URL_GUARD=postgres://guard:secret@127.0.0.1:5432/fwu\n"
                "SHARED_DATABASE_URL_FISC=postgres://fisc:secret@127.0.0.1:5432/fwu\n",
                encoding="utf-8",
            )
            bot_env.write_text(
                "SHARED_DATABASE_URL=postgres://legacy:secret@127.0.0.1:5432/fwu\n"
                "FWU_REQUIRE_PROFILE_DATABASE_URLS=0\n",
                encoding="utf-8",
            )
            rendered = INSTALLER.format(
                profile="guard",
                token_env="PND_GUARD_TOKEN",
                token_name="GUARD",
                label="GUARD",
                memory="600M",
                common_env_regex=COMMON_ENV_REGEX,
            )
            start = rendered.index("# Every specialised process requires its own least-privilege PostgreSQL credential")
            end = rendered.index("# Only SUCK ME owns /webhook")
            block = rendered[start:end]

            def run_block():
                script = "\n".join([
                    "set -euo pipefail",
                    'PROFILE="guard"',
                    f'FWU_WEB_ENV="{web_env}"',
                    f'FWU_ENV="{bot_env}"',
                    'own="base"',
                    'fail() { echo "$*" >&2; exit 1; }',
                    block,
                    'printf "%s" "$own"',
                ])
                return subprocess.run(["bash", "-c", script], capture_output=True, text=True, check=False)

            scoped = run_block()
            self.assertEqual(scoped.returncode, 0, scoped.stderr)
            self.assertIn("SHARED_DATABASE_URL_GUARD=postgres://guard:secret@", scoped.stdout)
            self.assertNotIn("postgres://fisc:secret@", scoped.stdout)
            self.assertNotIn("postgres://legacy:secret@", scoped.stdout)

            web_env.write_text(
                "SHARED_DATABASE_URL_GUARD=postgres://guard:secret@127.0.0.1:5432/fwu\n"
                "SHARED_DATABASE_URL_FISC=postgres://guard:secret@127.0.0.1:5432/fwu\n",
                encoding="utf-8",
            )
            duplicate_profile = run_block()
            self.assertNotEqual(duplicate_profile.returncode, 0)
            self.assertIn("identique à SHARED_DATABASE_URL_FISC", duplicate_profile.stderr)
            self.assertNotIn("postgres://guard:secret@", duplicate_profile.stderr)

            web_env.write_text(
                "SHARED_DATABASE_URL_GUARD=postgres://guard:secret@127.0.0.1:5432/fwu\n"
                "SHARED_DATABASE_URL=postgres://guard:secret@127.0.0.1:5432/fwu\n",
                encoding="utf-8",
            )
            duplicate_primary = run_block()
            self.assertNotEqual(duplicate_primary.returncode, 0)
            self.assertIn("identique à SHARED_DATABASE_URL", duplicate_primary.stderr)

            web_env.write_text("SHARED_DATABASE_URL_FISC=postgres://fisc:secret@127.0.0.1:5432/fwu\n", encoding="utf-8")
            fallback = run_block()
            self.assertNotEqual(fallback.returncode, 0)
            self.assertIn("Credential PostgreSQL dédié absent ou invalide", fallback.stderr)
            self.assertNotIn("SHARED_DATABASE_URL=postgres://legacy:secret@", fallback.stdout)
            self.assertNotIn("SHARED_DATABASE_URL_FISC=", fallback.stdout)

            bot_env.write_text(
                "SHARED_DATABASE_URL=postgres://legacy:secret@127.0.0.1:5432/fwu\n"
                "FWU_REQUIRE_PROFILE_DATABASE_URLS=1\n",
                encoding="utf-8",
            )
            strict = run_block()
            self.assertNotEqual(strict.returncode, 0)
            self.assertIn("Credential PostgreSQL dédié absent", strict.stderr)

    def test_web_only_and_primary_bot_secrets_are_never_copied_to_specialised_bots(self):
        forbidden = {
            "SUPABASE_SERVICE_ROLE_KEY",
            "SUPABASE_URL",
            "SUPABASE_PUBLISHABLE_KEY",
            "VITE_SUPABASE_URL",
            "VITE_SUPABASE_PUBLISHABLE_KEY",
            "DISCORD_CLIENT_SECRET",
            "DISCORD_CLIENT_ID",
            "DISCORD_OAUTH_REDIRECT_URI",
            "DISCORD_BOT_TOKEN",
            "DISCORD_INTERACTIONS_PUBLIC_KEY",
            "SESSION_SECRET",
            "LOVABLE_API_KEY",
            "AI_GATEWAY_API_KEY",
            "ANTHROPIC_API_KEY",
            "DATABASE_URL",
            "WEBHOOK_ENCRYPTION_KEY",
        }
        self.assertTrue(forbidden.isdisjoint(COMMON_ENV_KEYS))
        self.assertTrue({"SITE_URL", "PND_OWNER_DISCORD_ID"}.issubset(COMMON_ENV_KEYS))
        self.assertNotIn("FWU_REQUIRE_PROFILE_DATABASE_URLS", COMMON_ENV_KEYS)
        self.assertNotIn("PND_COFOUNDER_DISCORD_IDS", COMMON_ENV_KEYS)
        self.assertNotIn("PND_OWNER_DISCORD_IDS", COMMON_ENV_KEYS)
        self.assertNotIn("PND_MZ_ENABLED", COMMON_ENV_KEYS)
        self.assertNotIn("SHARED_DATABASE_URL", COMMON_ENV_KEYS)
        self.assertTrue({
            "SHARED_DATABASE_URL_FWU", "SHARED_DATABASE_URL_GUARD", "SHARED_DATABASE_URL_FDPDLAVOC",
            "SHARED_DATABASE_URL_SUCKME", "SHARED_DATABASE_URL_FISC", "SHARED_DATABASE_URL_INVESTPLUS",
        }.isdisjoint(COMMON_ENV_KEYS))
        self.assertIn('PROFILE_DB_ENV="SHARED_DATABASE_URL_${{PROFILE^^}}"', INSTALLER)
        self.assertIn("Credential PostgreSQL dédié absent ou invalide", INSTALLER)
        self.assertIn("Chaque profil doit utiliser un rôle et une URL distincts", INSTALLER)
        self.assertNotIn("LEGACY_DB_URL", INSTALLER)
        self.assertNotIn("FWU_REQUIRE_PROFILE_DATABASE_URLS", INSTALLER)
        self.assertNotIn("BOT_SYNC_SECRET", COMMON_ENV_KEYS)
        self.assertNotIn("V4_ALLOWED_GUILD_IDS", COMMON_ENV_KEYS)
        self.assertTrue({
            "BOT_SYNC_SECRET_FWU", "BOT_SYNC_SECRET_GUARD", "BOT_SYNC_SECRET_FDPDLAVOC",
            "BOT_SYNC_SECRET_SUCKME", "BOT_SYNC_SECRET_FISC", "BOT_SYNC_SECRET_INVESTPLUS",
        }.isdisjoint(COMMON_ENV_KEYS))
        self.assertIn('SYNC_SECRET_ENV="BOT_SYNC_SECRET_${{PROFILE^^}}"', INSTALLER)
        self.assertIn('GUILD_ENV="PND_${{PROFILE^^}}_GUILD_IDS"', INSTALLER)
        self.assertIn("BOT_SYNC_SECRET=$PROFILE_SYNC_SECRET", INSTALLER)
        self.assertIn('FWU_WEB_ENV="$FWU_ROOT/.env"', INSTALLER)
        self.assertIn('[[ -f "$FWU_WEB_ENV" ]]', INSTALLER)
        self.assertNotIn("WEBHOOK_ENCRYPTION_KEY", COMMON_ENV_KEYS)
        self.assertIn('if [[ "$PROFILE" == "suckme" ]]', INSTALLER)
        self.assertIn('WEBHOOK_ENCRYPTION_KEY=$WEBHOOK_KEY', INSTALLER)
        self.assertIn('^WEBHOOK_ENCRYPTION_KEY=', INSTALLER)


    def test_full_installer_preserves_profile_scoped_credentials(self):
        # The generated per-bot installer is the sole writer of each specialised
        # BOT_SYNC_SECRET and SHARED_DATABASE_URL_<PROFILE>. A later global sync
        # must never overwrite them with PRIME's legacy credentials.
        self.assertNotIn("sync_specialized_bot_env", FULL_INSTALLER)
        self.assertIn('read_env_value "$ROOT/.env" BOT_SYNC_SECRET_FWU', FULL_INSTALLER)
        self.assertIn('write_env_value "$ROOT/.env" BOT_SYNC_SECRET_FWU "$WEB_SECRET"', FULL_INSTALLER)
        self.assertIn('write_env_value "$ROOT/bot/.env" BOT_SYNC_SECRET "$BOT_SECRET"', FULL_INSTALLER)
        self.assertNotIn('write_env_value "$ROOT/.env" BOT_SYNC_SECRET "$BOT_SECRET"', FULL_INSTALLER)
        self.assertNotIn("SHARED_DATABASE_URL", FULL_INSTALLER)
        self.assertIn('bash "$BOTS_DIR/fwu-$bot/installer.sh"', FULL_INSTALLER)


if __name__ == "__main__":
    unittest.main()
