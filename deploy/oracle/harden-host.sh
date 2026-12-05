#!/usr/bin/env bash
# FWU — durcissement du VPS Oracle Linux (suite de security-audit.sh). Validation OWNER.
#
#   sudo bash deploy/oracle/harden-host.sh               # aperçu : ne change rien
#   sudo bash deploy/oracle/harden-host.sh --appliquer   # applique
#
# Ce que fait --appliquer (rejouable, ne redémarre jamais la machine ni les bots) :
#   1. pare-feu firewalld : SSH toujours autorisé (port réellement utilisé par sshd), HTTP/HTTPS
#      seulement si un service écoute déjà publiquement sur 80/443, tout le reste fermé à l'entrée ;
#      PostgreSQL reste limité à la machine (127.0.0.1) ;
#   2. mises à jour de sécurité appliquées maintenant, puis automatiquement (dnf-automatic, sécurité
#      seulement, sans redémarrage automatique) ;
#   3. SSH : connexion root et mot de passe coupés, SEULEMENT si l'utilisateur qui lance le script a
#      une clé SSH installée (sinon rien n'est touché, pour ne jamais te bloquer dehors).
# Garde ta session SSH actuelle ouverte et teste une NOUVELLE connexion avant de la fermer.
set -euo pipefail

APPLY=0
[[ "${1:-}" == "--appliquer" ]] && APPLY=1
fail() { printf '❌ %s\n' "$1" >&2; exit 1; }
info() { printf '▶ %s\n' "$1"; }
plan() { if [[ "$APPLY" == 1 ]]; then printf '  ✓ %s\n' "$1"; else printf '  (à faire) %s\n' "$1"; fi; }

[[ "$(id -u)" -eq 0 ]] || fail "Lance ce script avec sudo."
command -v dnf >/dev/null || fail "dnf introuvable : ce script vise Oracle Linux."
ADMIN_USER="${SUDO_USER:-opc}"
ADMIN_HOME="$(getent passwd "$ADMIN_USER" | cut -d: -f6)"

# Ports publics réellement écoutés (pas 127.0.0.1 / ::1).
LISTEN="$(ss -ltnH 2>/dev/null | awk '{print $4}' || true)"
public_port() { local n; n="$(printf '%s\n' "$LISTEN" | grep -vE '^(127\.|\[::1\]|::1)' | grep -cE "[:.]$1$" || true)"; [[ "${n:-0}" -gt 0 ]]; }
SSH_PORT="$( (sshd -T 2>/dev/null || true) | awk '$1=="port"{print $2; exit}')"
SSH_PORT="${SSH_PORT:-22}"

info "1. Pare-feu (firewalld)"
if systemctl is-active --quiet iptables 2>/dev/null; then
  printf '  ⚠️ Le service iptables est déjà actif : firewalld n'"'"'est pas activé pour ne pas entrer en conflit.\n'
else
  if ! command -v firewall-cmd >/dev/null; then
    plan "installer firewalld"
    [[ "$APPLY" == 1 ]] && dnf -y -q install firewalld
  fi
  OPEN=("ssh")
  public_port 80 && OPEN+=("http")
  public_port 443 && OPEN+=("https")
  plan "autoriser : ${OPEN[*]}$([[ "$SSH_PORT" != 22 ]] && printf ' + port SSH %s/tcp' "$SSH_PORT")"
  if [[ "$APPLY" == 1 ]]; then
    for service in "${OPEN[@]}"; do firewall-offline-cmd -q --add-service="$service" >/dev/null 2>&1 || true; done
    [[ "$SSH_PORT" != 22 ]] && firewall-offline-cmd -q --add-port="${SSH_PORT}/tcp" >/dev/null 2>&1 || true
    systemctl enable --now firewalld
    for service in "${OPEN[@]}"; do firewall-cmd -q --permanent --add-service="$service" || true; done
    [[ "$SSH_PORT" != 22 ]] && { firewall-cmd -q --permanent --add-port="${SSH_PORT}/tcp" || true; }
    firewall-cmd -q --reload
    [[ " $(firewall-cmd --list-services) " == *" ssh "* ]] || fail "SSH absent des règles : vérifie avant de fermer ta session."
  fi
  plan "fermer à l'entrée tout le reste (zone public par défaut)"
fi
PG_PUBLIC="$(printf '%s\n' "$LISTEN" | grep -E ':5432$' | grep -cvE '^(127\.|\[::1\])' || true)"
if [[ "${PG_PUBLIC:-0}" -gt 0 ]]; then
  printf '  ⚠️ PostgreSQL écoute sur une adresse publique : remets listen_addresses = '"'"'localhost'"'"'.\n'
fi

info "2. Mises à jour de sécurité"
COUNT="$(dnf -q updateinfo list --security 2>/dev/null | wc -l)" || COUNT=0
plan "appliquer ${COUNT} mise(s) à jour de sécurité en attente (sans redémarrage)"
[[ "$APPLY" == 1 && "$COUNT" -gt 0 ]] && dnf -y -q upgrade --security
plan "mises à jour de sécurité automatiques chaque jour (dnf-automatic, sans redémarrage)"
if [[ "$APPLY" == 1 ]]; then
  dnf -y -q install dnf-automatic
  sed -i -E 's/^#?\s*upgrade_type\s*=.*/upgrade_type = security/; s/^#?\s*apply_updates\s*=.*/apply_updates = yes/' /etc/dnf/automatic.conf
  grep -qE '^reboot\s*=' /etc/dnf/automatic.conf && sed -i -E 's/^reboot\s*=.*/reboot = never/' /etc/dnf/automatic.conf
  systemctl enable --now dnf-automatic.timer
  if command -v needs-restarting >/dev/null && ! needs-restarting -r >/dev/null 2>&1; then
    printf '  ⚠️ Un redémarrage du VPS est conseillé (noyau mis à jour). Choisis un moment calme : sudo reboot\n'
  fi
fi

info "3. SSH"
SSH_CONF="$( (sshd -T 2>/dev/null || true) )"
NEED_SSH=0
grep -qi '^permitrootlogin yes$' <<<"$SSH_CONF" && NEED_SSH=1
grep -qi '^passwordauthentication yes$' <<<"$SSH_CONF" && NEED_SSH=1
if [[ "$NEED_SSH" == 0 ]]; then
  printf '  déjà sûr : pas de connexion root ni de mot de passe.\n'
elif [[ ! -s "$ADMIN_HOME/.ssh/authorized_keys" ]]; then
  printf '  ⚠️ %s n'"'"'a pas de clé SSH installée : réglage SSH laissé tel quel pour ne pas te bloquer dehors.\n' "$ADMIN_USER"
else
  plan "interdire la connexion root et par mot de passe (clé de $ADMIN_USER présente)"
  if [[ "$APPLY" == 1 ]]; then
    printf 'PermitRootLogin no\nPasswordAuthentication no\nKbdInteractiveAuthentication no\n' > /etc/ssh/sshd_config.d/50-fwu-hardening.conf
    chmod 600 /etc/ssh/sshd_config.d/50-fwu-hardening.conf
    if sshd -t; then systemctl reload sshd; else rm -f /etc/ssh/sshd_config.d/50-fwu-hardening.conf; fail "Configuration SSH refusée : rien n'a été changé."; fi
  fi
fi

printf '\n'
if [[ "$APPLY" == 1 ]]; then
  printf '✅ Durcissement appliqué. AVANT de fermer cette session, ouvre un nouvel onglet et vérifie que « ssh vps » marche.\n'
  printf '   Puis relance : bash ~/her-v5-production/deploy/oracle/security-audit.sh\n'
else
  printf 'Aperçu seulement. Pour appliquer : sudo bash %s --appliquer\n' "$0"
fi
printf 'Rappel : le pare-feu Oracle Cloud (Security List / NSG) se règle dans la console OCI : n'"'"'y laisse ouverts que 22, et 80/443 si le site est servi par ce VPS.\n'
