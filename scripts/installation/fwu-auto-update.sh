#!/usr/bin/env bash
# FWU — mise à jour manuelle uniquement, déclenchée par /maj après validation OWNER.
# Télécharge la dernière version du dépôt GitHub privé avec le jeton en lecture seule
# rangé dans /home/opc/fwu-data/.github-token (chmod 600), puis met à jour FWU, le site et les 4 bots.
# Journal : /home/opc/fwu-data/maj.log · état : /home/opc/fwu-data/maj-status.json
#
# Quelle version ? Des versions numérotées (v1.2.0), publiées sur GitHub depuis main :
#   • sans argument : la dernière version publiée (« Latest release ») ;
#   • avec un argument « v1.1.0 » : cette version précise (pour revenir en arrière) ;
#   • tant qu'aucune version n'est publiée : la branche main.
# Jamais de branche choisie par une variable : seul ce qui est fusionné dans main est installé.
# La version installée est notée dans /home/opc/fwu-data/version-installee.
set -uo pipefail
# pm2 tue tout l'arbre de processus d'un bot qu'il redémarre (treekill). Lancé par /maj
# depuis SUCK ME, le script mourait donc au redémarrage de SUCK ME, en laissant l'état
# « en cours ». On se détache de cet arbre avant tout le reste (setsid --fork : le parent
# devient init), puis seulement on prend le verrou maj.lock.
if [[ -z "${FWU_UPDATE_DETACHED:-}" ]] && command -v setsid >/dev/null 2>&1; then
  FWU_UPDATE_DETACHED=1 exec setsid --fork /usr/bin/env bash "$0" "$@"
fi
H="${FWU_HOME:-/home/opc}"
DATA="${FWU_UPDATE_DATA_DIR:-$H/fwu-data}"
TOKEN_FILE="$DATA/.github-token"
LOG="$DATA/maj.log"
STATUS="$DATA/maj-status.json"
# The approval store must be a private directory owned by the updater account.
# Refuse symlinked, foreign-owned, or non-directory paths before touching approval files.
if [[ -L "$DATA" || ! -d "$DATA" ]]; then
  printf "Répertoire d'autorisation OWNER absent ou non fiable : aucune mise à jour exécutée.\\n"
  exit 0
fi
DATA_OWNER="$(stat -c '%u' -- "$DATA" 2>/dev/null || true)"
if [[ "$DATA_OWNER" != "$EUID" ]] || ! chmod 700 -- "$DATA"; then
  printf "Répertoire d'autorisation OWNER non privé : aucune mise à jour exécutée.\\n"
  exit 0
fi
umask 077
# Avant la redirection complète vers le journal, chaque arrêt d'une demande /maj y laisse
# une ligne (et un état « échec ») : sinon /maj lancer semble ne rien faire.
early() { printf '[%s] %s\n' "$(date '+%d/%m/%Y %H:%M:%S')" "$1" >>"$LOG" 2>/dev/null || true; }
early_failed() {
  early "❌ $1"
  printf '{"state":"failed","step":"%s","at":%s}\n' "$1" "$(date +%s)" > "$STATUS.tmp" 2>/dev/null && mv "$STATUS.tmp" "$STATUS" 2>/dev/null || true
}
# Fail closed: no cron, legacy --auto call, or direct unauthenticated invocation may deploy.
# Only /maj, after the OWNER check, supplies a short-lived one-use nonce in the process environment.
MANUAL_NONCE="${FWU_MANUAL_UPDATE_NONCE:-}"
unset FWU_MANUAL_UPDATE_NONCE
APPROVAL_FILE="$DATA/maj-manual-approval.json"
CLAIMED_APPROVAL="${APPROVAL_FILE}.claim.${BASHPID}"
if [[ ! "$MANUAL_NONCE" =~ ^[a-f0-9]{64}$ ]] || ! mv "$APPROVAL_FILE" "$CLAIMED_APPROVAL" 2>/dev/null; then
  printf "Mise à jour automatique désactivée : seule une commande /maj lancée par l'OWNER peut autoriser une mise à jour.\n"
  # Appel sans jeton (ancienne tâche planifiée) : silencieux. Avec un jeton, c'est un /maj raté.
  [[ -n "$MANUAL_NONCE" ]] && early_failed "Autorisation /maj introuvable (déjà utilisée ou écrite ailleurs)"
  exit 0
fi
WANTED="${1:-}"
if ! python3 -I - "$CLAIMED_APPROVAL" "$MANUAL_NONCE" "$WANTED" <<'PY'
import hmac, json, os, stat, sys, time
descriptor = None
try:
    descriptor = os.open(sys.argv[1], os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    metadata = os.fstat(descriptor)
    if (
        not stat.S_ISREG(metadata.st_mode)
        or metadata.st_uid != os.geteuid()
        or (stat.S_IMODE(metadata.st_mode) & 0o077) != 0
    ):
        raise ValueError("approval file is not private")
    with os.fdopen(descriptor, encoding="utf-8") as source:
        descriptor = None
        approval = json.load(source)
    nonce, wanted = sys.argv[2], sys.argv[3] or None
    now = int(time.time() * 1000)
    expires = int(approval.get("expiresAt", 0))
    valid = (
        isinstance(approval, dict)
        and hmac.compare_digest(str(approval.get("nonce", "")), nonce)
        and expires >= now
        and expires <= now + 10 * 60_000
        and approval.get("version") == wanted
    )
except Exception:
    valid = False
finally:
    if descriptor is not None:
        os.close(descriptor)
sys.exit(0 if valid else 1)
PY
then
  rm -f "$CLAIMED_APPROVAL"
  printf 'Autorisation OWNER absente, expirée ou déjà consommée : aucune mise à jour exécutée.\n'
  early_failed "Autorisation /maj refusée (expirée, version différente ou fichier non privé)"
  exit 0
fi
rm -f "$CLAIMED_APPROVAL"
unset MANUAL_NONCE

# Dépôt : herolfriendss/fwu-bot (ancien nom : her-v3-). Si FWU_REPO_SLUG n'est pas fixé, le premier
# nom accessible avec le jeton est retenu plus bas (le jeton peut viser l'ancien ou le nouveau nom).
REPO_SLUG="${FWU_REPO_SLUG:-}"
export PATH="/usr/local/bin:/usr/bin:/bin:$HOME/.npm-global/bin:$PATH"

# Node 24 comes from nvm on this VPS, and a script launched in the background
# by the bot never reads the profile that puts nvm on the PATH. Without this,
# /usr/local/bin/node (v20) wins and the update refuses to start.
node_major() { "$1" -e 'process.stdout.write(String(process.versions.node.split(".")[0]))' 2>/dev/null; }
if ! command -v node >/dev/null 2>&1 || [ "$(node_major node)" -lt 24 ] 2>/dev/null; then
  for candidate in "$HOME"/.nvm/versions/node/*/bin/node; do
    [ -x "$candidate" ] || continue
    if [ "$(node_major "$candidate")" -ge 24 ] 2>/dev/null; then
      PATH="$(dirname "$candidate"):$PATH"
      export PATH
      break
    fi
  done
fi
echo "Node utilisé : $(command -v node || echo introuvable) $(node -v 2>/dev/null)"

# The bot runs under PM2 with NODE_ENV=production, and this script inherits it.
# A build and a test run need the dev dependencies, so the update starts from a
# neutral environment instead of the bot's own.
unset NODE_ENV
# Le script peut être lancé par n'importe quel bot : son profil et son token ne doivent jamais passer
# aux processus relancés avec --update-env (FWU est devenu un second SUCK ME à cause de ça).
for _v in DISCORD_TOKEN PND_BOT_PROFILE PND_FWU_DELEGATED $(compgen -e | grep -E '^PND_[A-Z]+_(TOKEN|GUILD_IDS)$'); do unset "$_v"; done

# Legacy scheduled mode is permanently removed, even if a caller somehow supplies a nonce.
if [[ "${1:-}" == "--auto" ]]; then
  printf "Mode --auto supprimé : seules les mises à jour manuelles OWNER sont autorisées.\\n"
  exit 0
fi
WANTED="${1:-}"
if [[ -n "$WANTED" && ! "$WANTED" =~ ^v[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$ ]]; then
  echo "Version invalide : $WANTED (format attendu : v1.2.0)."; early_failed "Version invalide : $WANTED"; exit 2
fi
INSTALLED_FILE="$DATA/version-installee"
COMMIT_FILE="$DATA/commit-installe"

status() { printf '{"state":"%s","step":"%s","at":%s}\n' "$1" "$2" "$(date +%s)" > "$STATUS.tmp" && mv "$STATUS.tmp" "$STATUS"; }

# Le verrou (descripteur 9) est fermé pour chaque commande lancée plus bas (9>&-) : un
# démon PM2 démarré pendant la mise à jour le garderait sinon pour toujours.
exec 9>"$DATA/maj.lock"
if ! flock -n 9; then
  echo "Une mise à jour est déjà en cours."
  early "⏳ Verrou maj.lock occupé : une mise à jour tourne déjà. Si ce n'est pas le cas, un processus garde le verrou : redémarre le VPS."
  exit 3
fi
exec >>"$LOG" 2>&1
echo
echo "===== Mise à jour FWU du $(date '+%d/%m/%Y %H:%M:%S') ====="
fail() { echo "❌ $1"; status failed "$1"; exit 1; }

[[ -s "$TOKEN_FILE" ]] || fail "Aucun jeton GitHub sur le VPS (relance FWU-MAJ-COMPLETE.sh une fois depuis un ordinateur)."
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# The token goes through curl's stdin config, never on the command line.
gh_api() { printf 'header = "Authorization: Bearer %s"\n' "$(tr -d '\r\n' < "$TOKEN_FILE")" | curl -fsSL -K - -H "Accept: application/vnd.github+json" "$@"; }

if [[ -z "$REPO_SLUG" ]]; then
  for candidate in herolfriendss/fwu-bot herolfriendss/her-v3-; do
    if gh_api -o /dev/null "https://api.github.com/repos/$candidate" 2>/dev/null; then REPO_SLUG="$candidate"; break; fi
  done
  [[ -n "$REPO_SLUG" ]] || fail "Dépôt GitHub inaccessible avec le jeton (réseau ou jeton expiré)."
fi
status running "Recherche de la dernière version"
echo "==> Version"
if [[ -n "$WANTED" ]]; then
  REF="$WANTED"
  gh_api -o /dev/null "https://api.github.com/repos/$REPO_SLUG/git/ref/tags/$REF" || fail "Version $REF introuvable sur GitHub."
else
  latest_json="$(gh_api "https://api.github.com/repos/$REPO_SLUG/releases/latest" 2>/dev/null || true)"
  REF="$(printf '%s' "$latest_json" | python3 -I -c 'import json,sys,re
try: t=json.load(sys.stdin).get("tag_name","")
except Exception: t=""
print(t if re.fullmatch(r"v\d{1,4}\.\d{1,4}\.\d{1,4}", t or "") else "")')"
  if [[ -z "$REF" ]]; then
    REF="main"
    echo "Aucune version numérotée publiée : installation de main."
  fi
fi
INSTALLED="$(tr -d '[:space:]' < "$INSTALLED_FILE" 2>/dev/null || true)"
# Commit visé (main ou version publiée) : sert à ne réinstaller que s'il y a du nouveau.
TARGET_COMMIT="$(gh_api "https://api.github.com/repos/$REPO_SLUG/commits/$REF" 2>/dev/null | python3 -I -c 'import json,sys
try: print(json.load(sys.stdin).get("sha","")[:40])
except Exception: print("")' || true)"
echo "Installée : ${INSTALLED:-inconnue} · visée : $REF"
if [[ -z "$WANTED" && "$REF" != "main" && "$REF" == "$INSTALLED" ]]; then
  echo "✅ Déjà à jour ($REF)."
  status "done" "Déjà à jour ($REF)"
  exit 0
fi

status running "Téléchargement de $REF depuis GitHub"
echo "==> Téléchargement"
gh_api -o "$WORK/src.zip" "https://api.github.com/repos/$REPO_SLUG/zipball/$REF" \
  || fail "Téléchargement impossible (jeton expiré ou réseau)."
mkdir "$WORK/src" && unzip -q "$WORK/src.zip" -d "$WORK/src" || fail "Archive GitHub illisible."
REPO="$(find "$WORK/src" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
[[ -f "$REPO/bot/index.js" && -f "$REPO/scripts/update-1942.sh" ]] || fail "Archive incomplète."

# Migrations Supabase (décision 147) : appliquées ici, avant tout changement de code, par
# bot/supabase-migrate.js. Registre supabase_migrations.schema_migrations (aucune migration rejouée),
# une transaction par migration (un échec n'applique rien), migrations destructives refusées.
# Sans identifiant de base ($DATA/.supabase-db-url, mode 600), une migration en attente arrête la
# mise à jour avant tout changement. Le code est ensuite installé seulement si la base est prête.
# Sauvegarde avant tout changement (décision 152) : bases SQLite et base centrale, vérifiées par une
# restauration d'essai, copie chiffrée hors du VPS si elle est configurée. Sans sauvegarde réussie,
# rien n'est modifié. Ignorée en essai à blanc.
if [[ "${FWU_UPDATE_DRY_RUN:-}" != "1" ]]; then
  status running "Sauvegarde avant mise à jour"
  echo "==> Sauvegarde"
  bash "$REPO/scripts/installation/fwu-sauvegarde.sh" </dev/null 9>&- \
    || fail "Sauvegarde avant mise à jour impossible : rien n'a été modifié (détails : sauvegarde.log)."
fi
INSTALLED_MIGRATIONS="$H/her-v5-production/supabase/migrations"
status running "Migrations Supabase"
echo "==> Migrations Supabase"
MIGRATE_RC=0
CHECK_ONLY=()
[[ "${FWU_UPDATE_DRY_RUN:-}" == "1" ]] && CHECK_ONLY=(--check)
node "$REPO/bot/supabase-migrate.js" --dir "$REPO/supabase/migrations" --baseline "$INSTALLED_MIGRATIONS" \
  --db-url-file "$DATA/.supabase-db-url" --ca "$DATA/supabase-ca.crt" --pg-from "$H/her-v5-production/bot" "${CHECK_ONLY[@]}" </dev/null 9>&- \
  || MIGRATE_RC=$?
case "$MIGRATE_RC" in
  0) ;;
  3) fail "Migrations Supabase en attente et identifiant de base absent ($DATA/.supabase-db-url) : rien n'a été modifié." ;;
  4) fail "Migration destructive refusée en automatique : rien n'a été modifié (procédure manuelle avec sauvegarde)." ;;
  *) fail "Migrations Supabase en échec (annulées) : rien d'autre n'a été modifié." ;;
esac
echo "Version : $(basename "$REPO")"

status running "Préparation des paquets"
echo "==> Préparation"
(cd "$(dirname "$REPO")" && python3 -I - "$(basename "$REPO")" "$WORK/FWU-maj.zip" <<'PY'
import os, sys, zipfile
root, out = sys.argv[1], sys.argv[2]
skip_dirs = {"node_modules", ".git", "livraison", ".output", "dist"}
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for base, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if d not in skip_dirs and not (base.endswith("bot") and d == "data")]
        for name in files:
            if name == ".env" or name.endswith((".sqlite", ".sqlite-wal", ".sqlite-shm")):
                continue
            path = os.path.join(base, name)
            z.write(path, os.path.join("FWU", os.path.relpath(path, root)))
PY
) || fail "Préparation de FWU impossible."
python3 -I "$REPO/scripts/package-fwu-bots.py" "$WORK/bots" || fail "Préparation des bots impossible."
mkdir -p "$H/FWU-installation" "$H/fwu-bots"
cp "$WORK/FWU-maj.zip" "$REPO/scripts/update-1942.sh" "$H/FWU-installation/"
cp "$WORK"/bots/FWU-*.zip "$H/FWU-installation/"
# Keep this updater itself current for the next run.
install -m 700 "$REPO/scripts/installation/fwu-auto-update.sh" "$H/fwu-auto-update.sh.new" && mv "$H/fwu-auto-update.sh.new" "$H/fwu-auto-update.sh"
# Sauvegarde et surveillance : fichiers posés à jour ; leurs tâches planifiées sont ajoutées plus bas (décision 153).
for extra in fwu-sauvegarde.sh fwu-surveillance.mjs; do
  [[ -f "$REPO/scripts/installation/$extra" ]] && install -m 700 "$REPO/scripts/installation/$extra" "$H/$extra.new" && mv "$H/$extra.new" "$H/$extra"
done

if [[ "${FWU_UPDATE_DRY_RUN:-}" == "1" ]]; then echo "Essai à blanc : paquets prêts."; status "done" "Essai à blanc"; exit 0; fi

# Tâches planifiées (décision 153) : ajoutées une seule fois à la crontab de l'utilisateur, jamais en
# double, jamais remplacées si l'OWNER les a modifiées (repérées par le nom du script). Sauvegarde
# quotidienne à 4 h 17 ; surveillance chaque minute seulement si son webhook d'alerte existe.
cron_once() {
  command -v crontab >/dev/null 2>&1 || { echo "⚠️ crontab absent : $1 non planifié."; return 0; }
  crontab -l 2>/dev/null | grep -qF "$1" && return 0
  { crontab -l 2>/dev/null; printf '%s\n' "$2"; } | crontab - && echo "Tâche planifiée ajoutée : $1"
}
cron_once "fwu-sauvegarde.sh" "17 4 * * * bash $H/fwu-sauvegarde.sh"
if [[ -s "$DATA/.alerte-webhook" ]]; then
  cron_once "fwu-surveillance.mjs" "* * * * * $(command -v node) $H/fwu-surveillance.mjs >/dev/null 2>&1"
else
  echo "Surveillance non planifiée : webhook d'alerte absent ($DATA/.alerte-webhook, docs/SURVEILLANCE.md)."
fi

# Synchronisation locale (04/12) : les bots parlent au site du VPS plutôt qu'à l'adresse publique,
# qui peut servir une ancienne version. Ajouté une seule fois, jamais remplacé s'il existe déjà ;
# les installateurs des bots le recopient (réglage commun).
BOT_ENV_FILE="$H/her-v5-production/bot/.env"
if [[ -f "$BOT_ENV_FILE" ]] && ! grep -qE '^BOT_SYNC_URL=' "$BOT_ENV_FILE"; then
  if curl -fsS -o /dev/null --max-time 5 http://127.0.0.1:3000/ 9>&-; then
    printf '\nBOT_SYNC_URL=http://127.0.0.1:3000\n' >> "$BOT_ENV_FILE" && echo "BOT_SYNC_URL=http://127.0.0.1:3000 ajouté (site local)."
  else
    echo "Site local injoignable sur le port 3000 : BOT_SYNC_URL non ajouté."
  fi
fi

status running "Mise à jour de FWU et du site (10 à 30 min)"
echo "==> FWU + site"
NODE_OPTIONS=--max-old-space-size=2048 PND_SUPABASE_MIGRATIONS_APPLIED=YES \
  bash "$H/FWU-installation/update-1942.sh" "$H/FWU-installation/FWU-maj.zip" </dev/null 9>&- \
  || fail "Mise à jour de FWU échouée (l'ancienne version a été remise)."

# Base centrale (quotas, sanctions, journaux) : installée une seule fois, sans question.
# Jamais bloquante : sans elle, seules les commandes de modération à quota sont refusées.
FWU_ENV_FILE="$H/her-v5-production/bot/.env"
if [[ -f "$FWU_ENV_FILE" ]] && ! grep -qE '^SHARED_DATABASE_URL=postgres' "$FWU_ENV_FILE"; then
  status running "Installation de la base centrale (une seule fois)"
  echo "==> Base centrale"
  if sudo -n true 2>/dev/null && sudo -n bash "$H/her-v5-production/deploy/oracle/install-shared-db.sh" "$FWU_ENV_FILE" </dev/null 9>&-; then
    pm2 restart her-v5-bot --update-env >/dev/null 2>&1 9>&- || true
  else
    echo "⚠️ Base centrale non installée (sudo ou dnf indisponible) : relance sudo bash $H/her-v5-production/deploy/oracle/install-shared-db.sh"
  fi
fi
# Préfixes : un seul fichier pour les 6 bots, créé une fois, jamais écrasé.
SHARED_DIR="$(grep -E '^PND_DATA_DIR=' "$FWU_ENV_FILE" 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d '"'"'"'[:space:]' || true)"
if [[ -n "$SHARED_DIR" && -d "$SHARED_DIR" && ! -f "$SHARED_DIR/bots.json" && -f "$H/her-v5-production/bot/config/bots.example.json" ]]; then
  install -m 600 "$H/her-v5-production/bot/config/bots.example.json" "$SHARED_DIR/bots.json"
  echo "Préfixes : principal *, GUARD +, FDPDLAVOC ;, SUCK ME =, LE FISC -, Invest + \$ ($SHARED_DIR/bots.json)"
fi

# Moteur musical : YouTube change souvent et casse les anciennes versions de yt-dlp
# (la recherche marche mais la lecture échoue : « Impossible de récupérer ce morceau »).
# pip ne suffit plus : sur Oracle Linux 9, python3 est en 3.9, que yt-dlp ne prend plus en
# charge (pip reste bloqué sur une version périmée) et le paquet pip seul n'embarque pas le
# déchiffreur EJS. On installe donc l'exécutable officiel autonome (Python et EJS inclus),
# vérifié par l'empreinte SHA-256 publiée avec la version. Un échec n'arrête rien.
update_ytdlp() {
  local asset bin="$H/.local/bin/yt-dlp" tmp
  case "$(uname -m)" in
    aarch64|arm64) asset="yt-dlp_linux_aarch64" ;;
    x86_64|amd64) asset="yt-dlp_linux" ;;
    *) echo "⚠️ Architecture $(uname -m) : yt-dlp non mis à jour."; return 0 ;;
  esac
  tmp="$(mktemp -d)" || return 0
  local base="https://github.com/yt-dlp/yt-dlp/releases/latest/download"
  if timeout 120 curl -fsSL --retry 2 -o "$tmp/$asset" "$base/$asset" </dev/null \
    && timeout 30 curl -fsSL --retry 2 -o "$tmp/SHA2-256SUMS" "$base/SHA2-256SUMS" </dev/null \
    && (cd "$tmp" && grep -E "  $asset\$" SHA2-256SUMS | sha256sum -c --status -) \
    && chmod 755 "$tmp/$asset" && "$tmp/$asset" --version >/dev/null 2>&1; then
    mkdir -p "$H/.local/bin" && install -m 755 "$tmp/$asset" "$bin" \
      && echo "yt-dlp à jour : $("$bin" --version 2>/dev/null)."
  else
    echo "⚠️ yt-dlp non mis à jour (téléchargement ou empreinte invalide) : la musique garde l'ancienne version."
  fi
  rm -rf "$tmp"
}
echo "==> Moteur musical (yt-dlp)"
update_ytdlp 9>&-

# Journaux PM2 : sans rotation, ils grossissent sans limite et finissent par remplir le disque.
# Module officiel pm2-logrotate, installé une seule fois puis réglé à chaque mise à jour
# (10 Mo par fichier, 14 fichiers gardés, compressés). Un échec n'arrête rien.
if command -v pm2 >/dev/null 2>&1; then
  echo "==> Rotation des journaux PM2"
  if ! pm2 jlist 2>/dev/null | grep -q '"name":"pm2-logrotate"'; then
    timeout 180 pm2 install pm2-logrotate </dev/null >/dev/null 2>&1 9>&- || echo "⚠️ pm2-logrotate non installé (journaux sans rotation)."
  fi
  if pm2 jlist 2>/dev/null | grep -q '"name":"pm2-logrotate"'; then
    for kv in max_size:10M retain:14 compress:true rotateInterval:'0 3 * * *'; do
      timeout 30 pm2 set "pm2-logrotate:${kv%%:*}" "${kv#*:}" </dev/null >/dev/null 2>&1 9>&- || true
    done
    echo "Rotation des journaux active (10 Mo, 14 fichiers)."
  fi
fi

status running "Mise à jour des bots"
echo "==> Bots"
cd "$H/fwu-bots" || fail "Dossier des bots introuvable."
broken=""; rolled=""; expect="her-v5-bot her-v5-web"
# Chaque bot : copie de l'ancienne version, mise à jour, et retour arrière si son installateur échoue.
for pair in GUARD:guard FDPDLAVOC:fdpdlavoc SUCK-ME:suckme LE-FISC:fisc INVEST-PLUS:investplus SOCIAL:social EVENT:event DISPATCH:dispatch ARCADE:arcade AUTHORITY:authority; do
  z="${pair%%:*}"; b="${pair##*:}"
  echo "--- $b"
  bash "$REPO/scripts/installation/fwu-maj-un-bot.sh" "$H/FWU-installation/FWU-$z.zip" "$H/fwu-bots" "$b" 9>&-
  case $? in
    0) expect="$expect fwu-$b" ;;
    2) case "$b" in
         investplus) echo "Invest + passé (pas de token, facultatif)." ;;
         social|event|dispatch|arcade|authority) echo "$b passé (pas encore de token : ses commandes restent sur SUCK ME / LE FISC). Pour l'activer : bash $H/fwu-bots/fwu-$b/installer.sh" ;;
         *) broken="$broken $b(sans token)" ;;
       esac ;;
    4) rolled="$rolled $b" ;;
    *) broken="$broken $b" ;;
  esac
done
pm2 save >/dev/null 2>&1 9>&- || true
pm2 ls --no-color 9>&- || true
[[ -z "$rolled" ]] || fail "Ancienne version remise pour :$rolled${broken:+ · en erreur :$broken} (détails : /maj etat)"
[[ -z "$broken" ]] || fail "Bots en erreur :$broken"
# Santé d'ensemble (décision 148) : chaque processus mis à jour doit rester en ligne sans redémarrer
# pendant 60 s, et le site local (synchronisation et relais entre bots) doit répondre. Sinon la
# version n'est pas inscrite comme installée : la prochaine /maj lancer la reprend, et l'échec est signalé.
status running "Contrôle de santé de la flotte"
echo "==> Santé de la flotte"
HEALTH="$(node "$REPO/bot/fleet-health.js" --expect "$expect" --window "${FWU_HEALTH_WINDOW:-60}" --site http://127.0.0.1:3000/ </dev/null 9>&-)"
HEALTH_RC=$?
echo "$HEALTH"
[[ "$HEALTH_RC" == 0 ]] || fail "Santé après mise à jour : ${HEALTH#❌ Santé de la flotte : }"
# Render (décision 149) : le site public se déploie seul depuis main, indépendamment du VPS. On
# compare seulement son commit publié à celui installé ici, pour le dire honnêtement dans le rapport.
RENDER_URL="${FWU_RENDER_URL:-https://her-v3-dashboard.onrender.com}"
RENDER_COMMIT="$(curl -fsS --max-time 10 "$RENDER_URL/api/public/version" 2>/dev/null </dev/null 9>&- | python3 -I -c 'import json,sys,re
try: c=json.load(sys.stdin).get("commit") or ""
except Exception: c=""
print(c if re.fullmatch(r"[0-9a-f]{40}", c) else "")' || true)"
if [[ -z "$RENDER_COMMIT" ]]; then RENDER_NOTE="Render : version non lisible, non vérifié"
elif [[ -z "$TARGET_COMMIT" ]]; then RENDER_NOTE="Render : commit visé inconnu, non comparé"
elif [[ "$RENDER_COMMIT" == "$TARGET_COMMIT" ]]; then RENDER_NOTE="Render : même version"
else RENDER_NOTE="Render : autre version (${RENDER_COMMIT:0:7}), il se déploie seul depuis main"
fi
echo "$RENDER_NOTE"
printf '%s\n' "$REF" > "$INSTALLED_FILE"
[[ -n "$TARGET_COMMIT" ]] && printf '%s\n' "$TARGET_COMMIT" > "$COMMIT_FILE"
echo "✅ Mise à jour terminée."
status "done" "Terminée ($REF · $(basename "$REPO")) · ${HEALTH#✅ Santé de la flotte : } · VPS à jour · $RENDER_NOTE"
