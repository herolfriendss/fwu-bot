#!/usr/bin/env bash
# FWU — rôles PostgreSQL dédiés aux bots spécialisés (Phase 3, validation OWNER requise).
#
#   sudo bash deploy/oracle/install-profile-db-roles.sh            # GUARD et LE FISC
#   sudo bash deploy/oracle/install-profile-db-roles.sh guard fisc fdpdlavoc
#
# Ce que fait le script (ré-exécutable, ne supprime rien) :
#   1. applique la matrice de privilèges minimaux (bot/shared/privileges.js) sur la base « fwu » :
#      groupes NOLOGIN fwu_rt_gate / fwu_rt_moderation / fwu_rt_autofreeze, rôles fwu_bot_<profil> ;
#   2. autorise ces rôles en local dans pg_hba.conf (scram-sha-256, 127.0.0.1 uniquement) ;
#   3. pour chaque profil demandé SANS URL dédiée : mot de passe aléatoire, URL ajoutée au .env
#      central du site (SHARED_DATABASE_URL_<PROFIL>, chmod 600). Rien n'est affiché ;
#   4. vérifie la connexion et compare les privilèges réels à la matrice.
# Ensuite : /maj (ou relancer installer.sh du bot) recopie l'URL dans le .env du bot.
# Prérequis : les migrations ont été appliquées par PRIME (base existante, tables créées).
set -euo pipefail

FWU_ROOT="${FWU_ROOT:-/home/opc/her-v5-production}"
WEB_ENV="${FWU_WEB_ENV:-$FWU_ROOT/.env}"
DB_NAME="${FWU_DB_NAME:-fwu}"
DB_SCHEMA="${FWU_DB_SCHEMA:-public}"
PG_HBA="${FWU_PG_HBA:-/var/lib/pgsql/data/pg_hba.conf}"
PSQL_SU=(sudo -u postgres psql -X -v ON_ERROR_STOP=1 -q -d "$DB_NAME")
CLI="$FWU_ROOT/bot/scripts/pg-privileges.mjs"
ALL_PROFILES="guard fdpdlavoc suckme fisc investplus social event dispatch arcade authority"

fail() { printf '❌ %s\n' "$1" >&2; exit 1; }
info() { printf '▶ %s\n' "$1"; }

[[ "$(id -u)" -eq 0 ]] || fail "Lance ce script avec sudo."
[[ -f "$CLI" ]] || fail "Script introuvable : $CLI (dépôt FWU à jour ?)"
[[ -f "$WEB_ENV" ]] || fail ".env central introuvable : $WEB_ENV"
command -v node >/dev/null || fail "Node est requis."
[[ "$DB_SCHEMA" =~ ^[a-z_][a-z0-9_]*$ ]] || fail "Schéma invalide."

PROFILES=("$@")
[[ ${#PROFILES[@]} -gt 0 ]] || PROFILES=(guard fisc)
for profile in "${PROFILES[@]}"; do
  [[ " $ALL_PROFILES " == *" $profile "* ]] || fail "Profil inconnu : $profile (PRIME garde le compte propriétaire)."
done

"${PSQL_SU[@]}" -tAc "SELECT to_regclass('$DB_SCHEMA.quota_usage') IS NOT NULL" | grep -q t \
  || fail "Tables absentes dans $DB_NAME.$DB_SCHEMA : démarrer PRIME (migrations) avant ce script."

info "Matrice de privilèges (tous les profils, aucun mot de passe)"
node "$CLI" --schema "$DB_SCHEMA" | "${PSQL_SU[@]}" >/dev/null

info "Accès local des rôles dédiés (pg_hba.conf)"
HBA_LINE="host    $DB_NAME    +fwu_rt_gate    127.0.0.1/32    scram-sha-256"
if ! grep -qE "^host\s+$DB_NAME\s+\+fwu_rt_gate\s+127\.0\.0\.1/32\s+scram-sha-256" "$PG_HBA"; then
  cp -p "$PG_HBA" "$PG_HBA.bak-$(date +%Y%m%d%H%M%S)"
  sed -i "1i $HBA_LINE" "$PG_HBA"
  systemctl reload postgresql
fi

umask 077
for profile in "${PROFILES[@]}"; do
  upper="${profile^^}"
  role="fwu_bot_$profile"
  var="SHARED_DATABASE_URL_$upper"
  if grep -qE "^$var=postgres" "$WEB_ENV"; then
    info "$var déjà présente : mot de passe inchangé ($profile)."
  else
    info "Identifiant dédié pour $profile"
    password="$(openssl rand -hex 24)"
    # Mot de passe transmis par l'entrée standard de psql : jamais dans la liste des processus.
    "${PSQL_SU[@]}" >/dev/null <<SQL
SET password_encryption = 'scram-sha-256';
ALTER ROLE $role PASSWORD '$password';
SQL
    {
      printf '\n# Base centrale : rôle dédié %s (install-profile-db-roles.sh, %s)\n' "$role" "$(date +%F)"
      printf '%s=postgres://%s:%s@127.0.0.1:5432/%s\n' "$var" "$role" "$password" "$DB_NAME"
    } >> "$WEB_ENV"
    chmod 600 "$WEB_ENV"
    unset password
  fi
  url="$(grep -E "^$var=" "$WEB_ENV" | tail -n 1 | cut -d= -f2-)"
  psql -X "$url" -tAc 'SELECT 1' 2>/dev/null | grep -q 1 || fail "Connexion refusée pour $role (pg_hba.conf ?)."
  if psql -X "$url" -tAc "CREATE TABLE $DB_SCHEMA.fwu_intrus(id int)" >/dev/null 2>&1; then
    "${PSQL_SU[@]}" -c "DROP TABLE IF EXISTS $DB_SCHEMA.fwu_intrus" >/dev/null
    fail "$role peut créer une table : arrêt."
  fi
  unset url
  "${PSQL_SU[@]}" -tA -c "$(node "$CLI" --schema "$DB_SCHEMA" --audit-sql "$profile")" | node "$CLI" --check "$profile"
done

printf '\n✅ Rôles dédiés prêts pour : %s\n' "${PROFILES[*]}"
printf '   Ensuite : /maj sur Discord (ou relancer installer.sh de ces bots), puis /sysp diagnostic bots :\n'
printf '   la ligne « Base centrale » doit être verte pour chacun.\n'
printf '   Retour arrière : supprimer les lignes SHARED_DATABASE_URL_<PROFIL> ajoutées dans %s puis /maj.\n' "$WEB_ENV"
