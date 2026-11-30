import runpy
import unittest
from pathlib import Path

MODULE = Path(__file__).with_name("package-fwu-bots.py")
PACKAGER = runpy.run_path(str(MODULE))
INSTALLER = PACKAGER["INSTALLER"]
COMMON_ENV_KEYS = set(PACKAGER["COMMON_ENV_KEYS"])
COMMON_ENV_REGEX = PACKAGER["COMMON_ENV_REGEX"]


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
        self.assertTrue({"SITE_URL", "PND_OWNER_DISCORD_ID", "SHARED_DATABASE_URL"}.issubset(COMMON_ENV_KEYS))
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


if __name__ == "__main__":
    unittest.main()
