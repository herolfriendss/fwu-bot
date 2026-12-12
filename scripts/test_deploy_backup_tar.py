"""La sauvegarde de deploy-pnd-v5-oracle.sh tolère « file changed as we read it » (tar code 1).

Les bots écrivent dans le dossier de données pendant /maj : GNU tar sort alors avec le code 1 et la
mise à jour était annulée (12/12/2026). Un code 2 ou plus doit toujours tout arrêter.
"""

import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent / "deploy-pnd-v5-oracle.sh"


def backup_snippet() -> str:
    lines = SCRIPT.read_text(encoding="utf-8").splitlines()
    start = next(i for i, line in enumerate(lines) if line.startswith("TAR_RC=0"))
    end = next(i for i in range(start, len(lines)) if lines[i].startswith("(( TAR_RC <= 1 ))"))
    return "\n".join(lines[start : end + 1])


def run_with_tar_exit(code: int) -> subprocess.CompletedProcess:
    with tempfile.TemporaryDirectory() as tmp:
        fake = Path(tmp) / "tar"
        fake.write_text(f"#!/bin/sh\nexit {code}\n", encoding="utf-8")
        fake.chmod(0o755)
        script = "\n".join([
            "set -Eeuo pipefail",
            "fail() { printf 'ERREUR: %s\\n' \"$*\" >&2; exit 1; }",
            f"BACKUP_DIR={tmp}",
            "BACKUP_ITEMS=(a)",
            backup_snippet(),
            "echo suite",
        ])
        env = {**os.environ, "PATH": f"{tmp}:{os.environ['PATH']}"}
        return subprocess.run(["bash", "-c", script], capture_output=True, text=True, env=env)


class DeployBackupTarTest(unittest.TestCase):
    def test_success_continues(self):
        result = run_with_tar_exit(0)
        self.assertEqual(result.returncode, 0)
        self.assertIn("suite", result.stdout)

    def test_file_changed_while_reading_continues(self):
        result = run_with_tar_exit(1)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("suite", result.stdout)

    def test_real_tar_error_stops_the_update(self):
        result = run_with_tar_exit(2)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("suite", result.stdout)
        self.assertIn("Sauvegarde privée impossible", result.stderr)


if __name__ == "__main__":
    unittest.main()
