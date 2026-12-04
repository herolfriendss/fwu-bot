import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
UPDATER = ROOT / "scripts" / "installation" / "fwu-auto-update.sh"
SELF_UPDATE = ROOT / "bot" / "features" / "self-update.js"
BOT_INDEX = ROOT / "bot" / "index.js"


class ManualUpdateGateTests(unittest.TestCase):
    def test_vps_updater_requires_a_one_time_owner_nonce_before_any_network_action(self):
        source = UPDATER.read_text(encoding="utf-8")
        gate = source.index('MANUAL_NONCE="${FWU_MANUAL_UPDATE_NONCE:-}"')
        consume = source.index('mv "$APPROVAL_FILE" "$CLAIMED_APPROVAL"', gate)
        network = source.index("gh_api()")
        self.assertLess(gate, consume)
        self.assertLess(consume, network)
        self.assertIn("hmac.compare_digest", source)
        self.assertIn("expires >= now", source)
        self.assertIn('approval.get("version") == wanted', source)

    def test_legacy_scheduler_cannot_start_even_when_old_env_flag_is_on(self):
        source = SELF_UPDATE.read_text(encoding="utf-8")
        self.assertRegex(source, r"export function autoUpdateDue\(\)\s*\{\s*return false;")
        self.assertRegex(source, r"export function startAutoUpdate\(\)\s*\{\s*return \{ tick: \(\) => false, stop: \(\) => \{\} \};")
        self.assertNotIn("startAutoUpdate(", BOT_INDEX.read_text(encoding="utf-8"))

    def test_manual_owner_path_generates_nonce_and_does_not_reuse_inherited_nonce(self):
        source = SELF_UPDATE.read_text(encoding="utf-8")
        self.assertIn('randomBytes(32).toString("hex")', source)
        self.assertIn("FWU_MANUAL_UPDATE_NONCE: nonce", source)
        self.assertIn('HOME: "/home/opc"', source)
        self.assertIn('PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"', source)
        self.assertIn('spawnFn("/usr/bin/bash"', source)
        self.assertNotIn("...env", source, "l'environnement du bot ne doit jamais être transmis au shell")


    def test_updater_leaves_the_bot_process_tree_before_taking_the_lock(self):
        source = UPDATER.read_text(encoding="utf-8")
        detach = source.index('exec setsid --fork /usr/bin/env bash "$0" "$@"')
        self.assertLess(detach, source.index('exec 9>"$DATA/maj.lock"'))
        self.assertLess(detach, source.index('MANUAL_NONCE="${FWU_MANUAL_UPDATE_NONCE:-}"'))
        self.assertIn('[[ -z "${FWU_UPDATE_DETACHED:-}" ]]', source)
        self.assertNotIn("FWU_UPDATE_DETACHED", SELF_UPDATE.read_text(encoding="utf-8"))
        self.assertNotIn("...process.env", SELF_UPDATE.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
