#!/usr/bin/env bash
# FWU — sauvegarde quotidienne des données partagées (proposition n°7 de l'Éclaireur).
#
# Sauvegarde, sans arrêter les bots :
#   • economy.sqlite (économie, SYS+, whitelist, laisses…) par copie « en ligne » de SQLite ;
#   • la base centrale PostgreSQL (sanctions, quotas, journaux) avec pg_dump.
# Puis envoie une copie HORS du VPS avec rclone (le disque du VPS est presque plein,
# et une copie sur le même disque ne protège pas d'une perte du VPS).
#
#   Copies gardées sur le VPS   : 3 jours (FWU_BACKUP_KEEP_LOCAL), pour économiser le disque.
#   Copies gardées hors du VPS  : 14 jours (FWU_BACKUP_KEEP_REMOTE).
#   Journal : ~/fwu-data/sauvegarde.log · état : ~/fwu-data/sauvegarde-status.json
#   (lu par /sysp diagnostic bots et par la surveillance).
#
# Installation (une fois, sur le VPS) : voir docs/SAUVEGARDES.md.
# Chaque sauvegarde est vérifiée par une restauration d'essai ; la copie distante est
# chiffrée si ~/fwu-data/.sauvegarde-cle existe.
# Lecture seule pour les données : rien n'est modifié, aucun bot n'est arrêté.
set -uo pipefail
umask 077
H="${FWU_HOME:-/home/opc}"
DATA="$H/fwu-data"
LOG="$DATA/sauvegarde.log"
STATUS="$DATA/sauvegarde-status.json"
REMOTE_FILE="$DATA/.sauvegarde-distante"
LOCAL_DIR="${FWU_BACKUP_DIR:-$H/fwu-sauvegardes}"
KEEP_LOCAL="${FWU_BACKUP_KEEP_LOCAL:-3}"
KEEP_REMOTE="${FWU_BACKUP_KEEP_REMOTE:-14}"
ENV_FILE="${FWU_ENV_FILE:-$H/her-v5-production/bot/.env}"
export PATH="$PATH:/usr/local/bin:/usr/bin:/bin:$H/.npm-global/bin:$H/bin"

mkdir -p "$DATA"
exec 9>"$DATA/sauvegarde.lock"
if ! flock -n 9; then echo "Une sauvegarde est déjà en cours."; exit 3; fi
exec >>"$LOG" 2>&1
echo
echo "===== Sauvegarde du $(date '+%d/%m/%Y %H:%M:%S') ====="

write_status() { # ok step size offsite verified encrypted
  printf '{"ok":%s,"step":"%s","size":%s,"offsite":%s,"verified":%s,"encrypted":%s,"at":%s}\n' "$1" "$2" "${3:-0}" "${4:-false}" "${5:-false}" "${6:-false}" "$(date +%s)" > "$STATUS.tmp" && mv "$STATUS.tmp" "$STATUS"
}
fail() { echo "❌ $1"; write_status false "$1"; rm -rf "${DEST:-/nonexistent-fwu}"; exit 1; }

env_value() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -n 1 | cut -d= -f2- | sed -e 's/^["'"'"']//' -e 's/["'"'"']$//' | tr -d '\r'; }

# Node avec node:sqlite et backup() (22.16+ / 24) pour la copie en ligne de SQLite. Sous cron, le
# Node du système peut être trop ancien (v20 constaté le 11/12) et nvm n'est pas sur le PATH : on
# essaie le PATH, FWU_NODE, le Node qui fait tourner les bots (/proc), nvm et les dossiers usuels.
node_can_backup() { [[ -x "$1" ]] && [[ "$("$1" --no-warnings -e 'try { process.stdout.write(typeof require("node:sqlite").backup === "function" ? "1" : "0"); } catch { process.stdout.write("0"); }' 2>/dev/null)" == "1" ]]; }
NODE=""
for candidate in "$(command -v node || true)" "${FWU_NODE:-}" \
  $(for pid in $(pgrep -u "$(id -u)" -x node 2>/dev/null); do readlink -f "/proc/$pid/exe" 2>/dev/null; done | sort -u) \
  "$H"/.nvm/versions/node/*/bin/node /usr/local/bin/node /opt/*/bin/node "$H"/.local/bin/node; do
  [[ -n "$candidate" ]] && node_can_backup "$candidate" && { NODE="$candidate"; break; }
done

DATA_DIR="$(env_value PND_DATA_DIR)"; [[ -n "$DATA_DIR" ]] || DATA_DIR="$H/her-v5-production/bot/data"
SQLITE="$(env_value HER_DB_PATH)"; [[ -n "$SQLITE" ]] || SQLITE="$DATA_DIR/economy.sqlite"
PG_URL="$(env_value SHARED_DATABASE_URL)"
[[ -f "$SQLITE" ]] || fail "economy.sqlite introuvable ($SQLITE)."

# Place libre : il faut au moins 2 fois la taille de la base + 200 Mo.
need_kb=$(( $(du -k "$SQLITE" | cut -f1) * 2 + 200 * 1024 ))
mkdir -p "$LOCAL_DIR" && chmod 700 "$LOCAL_DIR"
free_kb=$(df -Pk "$LOCAL_DIR" | awk 'NR==2 {print $4}')
if [[ "${free_kb:-0}" -lt "$need_kb" ]]; then
  # Disque trop plein : on libère d'abord les plus vieilles copies locales, sauf la dernière.
  ls -1d "$LOCAL_DIR"/20* 2>/dev/null | sort | head -n -1 | xargs -r rm -rf
  free_kb=$(df -Pk "$LOCAL_DIR" | awk 'NR==2 {print $4}')
  [[ "${free_kb:-0}" -ge "$need_kb" ]] || fail "Disque plein : $((free_kb / 1024)) Mo libres, $((need_kb / 1024)) Mo nécessaires."
fi

STAMP="$(date -u +%Y-%m-%dT%H%MZ)"
DEST="$LOCAL_DIR/$STAMP"
mkdir -p "$DEST"

echo "==> economy.sqlite"
copied=false
if [[ -n "$NODE" ]]; then
  echo "Node utilisé : $("$NODE" --version)"
  "$NODE" --no-warnings -e '
    const { DatabaseSync, backup } = require("node:sqlite");
    const src = new DatabaseSync(process.argv[1], { readOnly: true });
    backup(src, process.argv[2]).then(() => { src.close(); }).catch((e) => { console.error(e.message); process.exit(1); });
  ' "$SQLITE" "$DEST/economy.sqlite" && copied=true
fi
if [[ "$copied" != true ]] && command -v sqlite3 >/dev/null 2>&1; then
  rm -f "$DEST/economy.sqlite"
  echo "Copie par sqlite3."
  sqlite3 "$SQLITE" ".backup '$DEST/economy.sqlite'" && copied=true
fi
if [[ "$copied" != true ]]; then
  [[ -n "$NODE" ]] || fail "Ni Node 22.16+ (node:sqlite) ni sqlite3 : copie de economy.sqlite impossible. Indique le Node des bots avec FWU_NODE=... ou installe sqlite3."
  fail "Copie de economy.sqlite impossible."
fi
gzip -9 "$DEST/economy.sqlite" || fail "Compression de economy.sqlite impossible."

if [[ "$PG_URL" == postgres* ]]; then
  echo "==> Base centrale (pg_dump)"
  command -v pg_dump >/dev/null 2>&1 || fail "pg_dump absent (sudo dnf install -y postgresql)."
  # L'adresse contient le mot de passe : passée par variables d'environnement, jamais sur la ligne de commande.
  eval "$(python3 -I - "$PG_URL" <<'PY'
import shlex, sys
from urllib.parse import urlsplit, unquote
u = urlsplit(sys.argv[1])
pairs = {"PGHOST": u.hostname or "localhost", "PGPORT": str(u.port or 5432), "PGUSER": unquote(u.username or ""),
         "PGPASSWORD": unquote(u.password or ""), "PGDATABASE": (u.path or "/").lstrip("/")}
for key, value in pairs.items():
    print(f"export {key}={shlex.quote(value)}")
PY
)" || fail "SHARED_DATABASE_URL illisible."
  pg_dump --format=custom --no-owner --file="$DEST/base-centrale.dump" || fail "pg_dump a échoué."
  unset PGPASSWORD
else
  echo "Base centrale non configurée : seule economy.sqlite est sauvegardée."
fi

# Vérification : une sauvegarde ne compte que si elle se restaure. economy.sqlite est
# décompressée dans un dossier temporaire et ouverte (PRAGMA integrity_check) ; le
# fichier pg_dump est relu par pg_restore --list. Empreintes SHA-256 jointes à la copie.
echo "==> Vérification (restauration d'essai)"
CHECK_DIR="$(mktemp -d "$LOCAL_DIR/.verif.XXXXXX")" || fail "Dossier de vérification impossible."
gzip -dc "$DEST/economy.sqlite.gz" > "$CHECK_DIR/economy.sqlite" || { rm -rf "$CHECK_DIR"; fail "Archive economy.sqlite.gz illisible."; }
if [[ -n "$NODE" ]]; then
  "$NODE" --no-warnings -e '
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(process.argv[1], { readOnly: true });
    const ok = db.prepare("PRAGMA integrity_check").get();
    const tables = db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = ?").get("table").n;
    if (Object.values(ok)[0] !== "ok" || tables < 1) process.exit(1);
    console.log(`economy.sqlite restaurée : intègre, ${tables} tables.`);
  ' "$CHECK_DIR/economy.sqlite" || { rm -rf "$CHECK_DIR"; fail "Restauration d'essai de economy.sqlite : base corrompue."; }
elif command -v sqlite3 >/dev/null 2>&1; then
  [[ "$(sqlite3 "$CHECK_DIR/economy.sqlite" 'PRAGMA integrity_check;')" == "ok" ]] || { rm -rf "$CHECK_DIR"; fail "Restauration d'essai de economy.sqlite : base corrompue."; }
fi
rm -rf "$CHECK_DIR"
if [[ -f "$DEST/base-centrale.dump" ]]; then
  entries=$(pg_restore --list "$DEST/base-centrale.dump" 2>/dev/null | grep -c "TABLE DATA" || true)
  [[ "${entries:-0}" -ge 1 ]] || fail "Sauvegarde de la base centrale illisible (pg_restore --list)."
  echo "Base centrale relue : $entries tables."
fi
(cd "$DEST" && sha256sum -- * > SHA256SUMS) || fail "Empreintes SHA-256 impossibles."

# Chiffrement de la copie hors du VPS (AES-256, clé dans ~/fwu-data/.sauvegarde-cle, droits 600,
# jamais copiée ailleurs que chez l'OWNER). Sans clé, la copie part en clair et c'est signalé.
KEY_FILE="$DATA/.sauvegarde-cle"
ENCRYPTED=false
UPLOAD_DIR="$DEST"
if [[ -s "$KEY_FILE" ]]; then
  echo "==> Chiffrement de la copie distante"
  UPLOAD_DIR="$DEST/.chiffre"
  mkdir -p "$UPLOAD_DIR"
  for f in "$DEST"/*; do
    [[ -f "$f" ]] || continue
    openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "file:$KEY_FILE" -in "$f" -out "$UPLOAD_DIR/$(basename "$f").enc" || fail "Chiffrement impossible (openssl)."
  done
  ENCRYPTED=true
fi

SIZE_KB=$(du -sk "$DEST" | cut -f1)
echo "Taille : $((SIZE_KB / 1024)) Mo"

OFFSITE=false
REMOTE="$(tr -d '[:space:]' < "$REMOTE_FILE" 2>/dev/null || true)"
STEP="Réussie ($STAMP)"
if [[ -n "$REMOTE" ]]; then
  echo "==> Copie hors du VPS ($REMOTE)"
  command -v rclone >/dev/null 2>&1 || fail "rclone absent : copie hors du VPS impossible (voir docs/SAUVEGARDES.md)."
  [[ "$ENCRYPTED" == true ]] || echo "⚠️ Copie distante NON chiffrée : crée $KEY_FILE (docs/SAUVEGARDES.md)."
  rclone copy "$UPLOAD_DIR" "$REMOTE/$STAMP" --quiet || fail "Copie hors du VPS échouée (rclone)."
  rclone delete "$REMOTE" --min-age "${KEEP_REMOTE}d" --quiet || echo "⚠️ Nettoyage des vieilles copies distantes impossible."
  rclone rmdirs "$REMOTE" --leave-root --quiet || true
  OFFSITE=true
else
  STEP="Réussie ($STAMP), mais SANS copie hors du VPS"
  echo "⚠️ Aucune copie hors du VPS : configure $REMOTE_FILE (docs/SAUVEGARDES.md)."
fi

# Copies locales : on garde les KEEP_LOCAL plus récentes.
ls -1d "$LOCAL_DIR"/20* 2>/dev/null | sort | head -n "-$KEEP_LOCAL" | xargs -r rm -rf
echo "✅ $STEP"
rm -rf "$DEST/.chiffre"
write_status true "$STEP" "$SIZE_KB" "$OFFSITE" true "$ENCRYPTED"
