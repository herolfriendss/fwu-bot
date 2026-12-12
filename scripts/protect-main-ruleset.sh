#!/usr/bin/env bash
set -euo pipefail

REPO="herolfriendss/fwu-bot"
OWNER_GITHUB_USER_ID=350466955
RULESET_NAME="FWU main protection"

command -v gh >/dev/null 2>&1 || { echo "GitHub CLI (gh) est requis." >&2; exit 1; }

# --check : lecture seule. Affiche les règles qui s'appliquent VRAIMENT à main (un ruleset dont
# la condition `include` est vide est « actif » mais ne protège aucune branche : constat du 12/12).
if [[ "${1:-}" == "--check" ]]; then
  rules="$(gh api "repos/${REPO}/rules/branches/main" --jq '[.[].type] | join(",")')"
  echo "Règles appliquées à main : ${rules:-aucune}"
  missing=()
  for rule in deletion non_fast_forward; do [[ ",${rules}," == *",${rule},"* ]] || missing+=("${rule}"); done
  if (( ${#missing[@]} )); then echo "MANQUANT : ${missing[*]} — lancer ce script sans option (compte administrateur)." >&2; exit 2; fi
  echo "OK : suppression et force-push interdits sur main."
  exit 0
fi
gh auth status >/dev/null
is_admin="$(gh api "repos/${REPO}" --jq '.permissions.admin')"
[[ "${is_admin}" == "true" ]] || { echo "Le compte GitHub connecté doit être administrateur du dépôt." >&2; exit 1; }

ruleset_id="$(gh api "repos/${REPO}/rulesets" --jq '.[] | select(.name == "FWU main protection") | .id' | head -n1 || true)"
if [[ -n "${ruleset_id}" ]]; then
  method="PUT"
  endpoint="repos/${REPO}/rulesets/${ruleset_id}"
else
  method="POST"
  endpoint="repos/${REPO}/rulesets"
fi

# Par défaut (05/12, décision 120) : protection compatible avec Lovable et les fusions par PR :
# interdit seulement la suppression de main et la réécriture de l'historique (force-push).
# --strict : l'ancienne règle complète (PR obligatoire, historique linéaire, contrôles CI) ;
# elle bloque les envois directs de Lovable et les fusions « merge commit ».
if [[ "${1:-}" != "--strict" ]]; then
  gh api --method "${method}" "${endpoint}" --input - <<JSON
{
  "name": "${RULESET_NAME}",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": { "ref_name": { "include": ["refs/heads/main"], "exclude": [] } },
  "rules": [ { "type": "deletion" }, { "type": "non_fast_forward" } ]
}
JSON
  echo "Protection légère de main appliquée (ni suppression ni force-push)."
  gh api "repos/${REPO}/rulesets" --jq '.[] | select(.name == "FWU main protection") | {id, name, enforcement, rules}'
  exit 0
fi

gh api --method "${method}" "${endpoint}" --input - <<JSON
{
  "name": "${RULESET_NAME}",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [
    {
      "actor_id": ${OWNER_GITHUB_USER_ID},
      "actor_type": "User",
      "bypass_mode": "pull_request"
    }
  ],
  "conditions": {
    "ref_name": {
      "include": ["refs/heads/main"],
      "exclude": []
    }
  },
  "rules": [
    { "type": "update" },
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "required_linear_history" },
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "require_code_owner_review": false,
        "required_review_thread_resolution": true
      }
    },
    {
      "type": "required_status_checks",
      "parameters": {
        "do_not_enforce_on_create": false,
        "strict_required_status_checks_policy": true,
        "required_status_checks": [
          { "context": "Bot tests (Node 24 + PostgreSQL 16)" },
          { "context": "Dashboard tests, types, lint and build" },
          { "context": "Shell and packaging checks" },
          { "context": "Build and verify installable FWU packages" },
          { "context": "npm audit (bot)" },
          { "context": "npm audit (dashboard)" },
          { "context": "CodeQL (JavaScript, TypeScript and Python)" }
        ]
      }
    }
  ]
}
JSON

echo "Protection FWU main appliquée. Vérification :"
gh api "repos/${REPO}/rulesets" --jq '.[] | select(.name == "FWU main protection") | {id, name, enforcement, bypass_actors, conditions, rules}'
