"""T12 DISASTER RECOVERY : test de restauration réel, de bout en bout, sans le VPS.

1. Crée une base SQLite et une base PostgreSQL de test avec des données connues.
2. Lance le vrai script `scripts/installation/fwu-sauvegarde.sh` (HOME isolé, clé de
   chiffrement, copie « hors du VPS » vers un dossier local via un faux rclone).
3. Restaure en suivant mot pour mot `docs/SAUVEGARDES.md` : récupération de la copie
   distante, déchiffrement openssl, `sha256sum -c`, gunzip, `pg_restore --clean`.
4. Compare les données restaurées aux originales.

Ignoré proprement si PostgreSQL, pg_dump, openssl ou Node 22+ manquent
(PostgreSQL : SHARED_DATABASE_URL_TEST, comme les tests du bot).
"""
import json
import os
import shutil
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

ROOT = Path(__file__).resolve().parent.parent
BACKUP = ROOT / "scripts" / "installation" / "fwu-sauvegarde.sh"
TEST_URL = os.environ.get("SHARED_DATABASE_URL_TEST", "")


def node_ok():
    node = shutil.which("node")
    if not node:
        return False
    out = subprocess.run([node, "-e", "process.stdout.write(process.versions.node.split('.')[0])"], capture_output=True, text=True)
    return out.returncode == 0 and int(out.stdout or 0) >= 22


def psql(url, sql):
    return subprocess.run(["psql", url, "-v", "ON_ERROR_STOP=1", "-qtAc", sql], capture_output=True, text=True, check=True).stdout.strip()


def with_db(url, name):
    parts = urlsplit(url)
    return urlunsplit(parts._replace(path=f"/{name}"))


@unittest.skipUnless(TEST_URL.startswith("postgres") and all(shutil.which(t) for t in ("psql", "pg_dump", "pg_restore", "openssl", "sha256sum", "flock")) and node_ok(),
                     "PostgreSQL de test, pg_dump, openssl ou Node 22+ absents")
class BackupRestoreTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="fwu-restore-"))
        self.home = self.tmp / "home"
        (self.home / "her-v5-production" / "bot").mkdir(parents=True)
        (self.home / "fwu-data").mkdir(parents=True)
        self.src_db = f"fwu_restore_src_{os.getpid()}"
        self.dst_db = f"fwu_restore_dst_{os.getpid()}"
        for name in (self.src_db, self.dst_db):
            psql(TEST_URL, f"DROP DATABASE IF EXISTS {name}")
            psql(TEST_URL, f"CREATE DATABASE {name}")

    def tearDown(self):
        for name in (self.src_db, self.dst_db):
            subprocess.run(["psql", TEST_URL, "-qtAc", f"DROP DATABASE IF EXISTS {name}"], capture_output=True)
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_backup_then_documented_restore_gives_back_the_same_data(self):
        src_url = with_db(TEST_URL, self.src_db)
        dst_url = with_db(TEST_URL, self.dst_db)
        psql(src_url, "CREATE TABLE quota_usage(id serial PRIMARY KEY, guild_id text, action text); "
                      "INSERT INTO quota_usage(guild_id, action) SELECT 'g' || i, 'act:wakeup' FROM generate_series(1, 250) i;")
        # Base de destination déjà « abîmée » : la restauration doit la remplacer (--clean).
        psql(dst_url, "CREATE TABLE quota_usage(id serial PRIMARY KEY, guild_id text, action text); INSERT INTO quota_usage(guild_id, action) VALUES ('perdu', 'x');")

        sqlite = self.home / "fwu-data" / "economy.sqlite"
        subprocess.run(["node", "--no-warnings", "-e", textwrap.dedent("""
            const { DatabaseSync } = require("node:sqlite");
            const db = new DatabaseSync(process.argv[1]);
            db.exec("CREATE TABLE balances(user_id TEXT PRIMARY KEY, amount INTEGER)");
            const put = db.prepare("INSERT INTO balances VALUES(?, ?)");
            for (let i = 0; i < 500; i++) put.run("u" + i, i * 7);
            db.close();
        """), str(sqlite)], check=True)

        env_file = self.home / "her-v5-production" / "bot" / ".env"
        env_file.write_text(f"HER_DB_PATH={sqlite}\nSHARED_DATABASE_URL={src_url}\n")
        key = self.home / "fwu-data" / ".sauvegarde-cle"
        key.write_text("cle-de-test-uniquement-pour-ce-test-0123456789abcdef\n")
        remote_root = self.tmp / "distant"
        (self.home / "fwu-data" / ".sauvegarde-distante").write_text("local:\n")

        # Faux rclone : « local:X » = dossier du test (copy / delete / rmdirs).
        fake_bin = self.tmp / "bin"
        fake_bin.mkdir()
        (fake_bin / "rclone").write_text(textwrap.dedent(f"""\
            #!/usr/bin/env bash
            map() {{ local p="$1"; echo "{remote_root}/${{p#local:}}"; }}
            case "$1" in
              copy) mkdir -p "$(map "$3")" && cp -a "$2"/. "$(map "$3")"/ ;;
              *) exit 0 ;;
            esac
        """))
        (fake_bin / "rclone").chmod(0o755)

        env = {**os.environ, "FWU_HOME": str(self.home), "PATH": f"{fake_bin}:{os.environ['PATH']}"}
        run = subprocess.run(["bash", str(BACKUP)], env=env, capture_output=True, text=True)
        log = (self.home / "fwu-data" / "sauvegarde.log").read_text()
        self.assertEqual(run.returncode, 0, log)
        status = json.loads((self.home / "fwu-data" / "sauvegarde-status.json").read_text())
        self.assertEqual((status["ok"], status["verified"], status["offsite"], status["encrypted"]), (True, True, True, True), log)
        self.assertNotIn(src_url, log, "l'adresse de la base (mot de passe) n'apparaît jamais dans le journal")

        # --- Restauration, étapes de docs/SAUVEGARDES.md ---
        copies = sorted(remote_root.glob("20*"))
        self.assertEqual(len(copies), 1)
        restore = self.tmp / "restauration"
        shutil.copytree(copies[0], restore)  # rclone copy fwu:<date> ~/restauration
        encrypted = sorted(restore.glob("*.enc"))
        self.assertTrue(encrypted, "la copie distante est chiffrée")
        self.assertFalse((restore / "economy.sqlite.gz").exists(), "aucun fichier en clair hors du VPS")
        for f in encrypted:
            subprocess.run(["openssl", "enc", "-d", "-aes-256-cbc", "-pbkdf2", "-iter", "200000", "-pass", f"file:{key}",
                            "-in", str(f), "-out", str(f.with_suffix(""))], check=True)
            f.unlink()
        check = subprocess.run(["sha256sum", "-c", "SHA256SUMS"], cwd=restore, capture_output=True, text=True)
        self.assertEqual(check.returncode, 0, check.stdout + check.stderr)

        restored_sqlite = self.tmp / "economy-restauree.sqlite"
        with open(restored_sqlite, "wb") as out:
            subprocess.run(["gunzip", "-c", str(restore / "economy.sqlite.gz")], stdout=out, check=True)
        counted = subprocess.run(["node", "--no-warnings", "-e",
                                  "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(process.argv[1], { readOnly: true });"
                                  "const r = db.prepare('SELECT count(*) n, sum(amount) s FROM balances').get(); process.stdout.write(r.n + ':' + r.s);",
                                  str(restored_sqlite)], capture_output=True, text=True, check=True).stdout
        self.assertEqual(counted, f"500:{sum(i * 7 for i in range(500))}")

        pg = subprocess.run(["pg_restore", "--clean", "--if-exists", "--no-owner", "-d", dst_url, str(restore / "base-centrale.dump")], capture_output=True, text=True)
        self.assertEqual(pg.returncode, 0, pg.stderr)
        self.assertEqual(psql(dst_url, "SELECT count(*) || ':' || count(*) FILTER (WHERE guild_id = 'perdu') FROM quota_usage"), "250:0")

        # Copie locale en clair gardée sur le VPS, copie chiffrée supprimée après envoi.
        local = sorted((self.home / "fwu-sauvegardes").glob("20*"))
        self.assertEqual(len(local), 1)
        self.assertFalse((local[0] / ".chiffre").exists())


@unittest.skipUnless(all(shutil.which(t) for t in ("flock", "gzip")) and node_ok(), "flock, gzip ou Node 22+ absents")
class OldSystemNodeTest(unittest.TestCase):
    """11/12 : sous cron, le Node du système était v20 (pas de node:sqlite) et la sauvegarde échouait."""

    def run_backup(self, extra_env):
        tmp = Path(tempfile.mkdtemp(prefix="fwu-oldnode-"))
        self.addCleanup(shutil.rmtree, tmp, True)
        home = tmp / "home"
        (home / "her-v5-production" / "bot").mkdir(parents=True)
        (home / "fwu-data").mkdir(parents=True)
        sqlite = home / "fwu-data" / "economy.sqlite"
        subprocess.run(["node", "--no-warnings", "-e", "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(process.argv[1]); db.exec('CREATE TABLE t(x)'); db.exec('INSERT INTO t VALUES (1)'); db.close();", str(sqlite)], check=True)
        (home / "her-v5-production" / "bot" / ".env").write_text(f"HER_DB_PATH={sqlite}\n")
        fake_bin = tmp / "bin"
        fake_bin.mkdir()
        # Faux Node v20 : répond à --version, n'a pas node:sqlite. sqlite3 masqué.
        (fake_bin / "node").write_text("#!/usr/bin/env bash\n[[ \"$1\" == --version ]] && { echo v20.20.2; exit 0; }\necho \"Error [ERR_UNKNOWN_BUILTIN_MODULE]: No such built-in module: node:sqlite\" >&2; exit 1\n")
        (fake_bin / "node").chmod(0o755)
        (fake_bin / "sqlite3").write_text("#!/usr/bin/env bash\nexit 127\n")
        (fake_bin / "sqlite3").chmod(0o755)
        env = {**os.environ, "FWU_HOME": str(home), "PATH": f"{fake_bin}:{os.environ['PATH']}", **extra_env}
        run = subprocess.run(["bash", str(BACKUP)], env=env, capture_output=True, text=True)
        log = (home / "fwu-data" / "sauvegarde.log").read_text()
        status = json.loads((home / "fwu-data" / "sauvegarde-status.json").read_text())
        return run.returncode, status, log

    def test_an_old_system_node_is_skipped_for_a_capable_one(self):
        code, status, log = self.run_backup({"FWU_NODE": shutil.which("node")})
        self.assertNotIn("Copie de economy.sqlite impossible", log)
        self.assertNotEqual(status["step"], "Copie de economy.sqlite impossible.", log)
        self.assertIn("Node utilisé : v", log)
        self.assertNotIn("Node utilisé : v20", log)


class RestoreDocTest(unittest.TestCase):
    def test_documented_restore_uses_the_tested_commands(self):
        doc = (ROOT / "docs" / "SAUVEGARDES.md").read_text()
        self.assertIn("pg_restore --clean --if-exists --no-owner", doc)
        self.assertIn("openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000", doc)
        self.assertIn("sha256sum -c SHA256SUMS", doc)


if __name__ == "__main__":
    unittest.main()
