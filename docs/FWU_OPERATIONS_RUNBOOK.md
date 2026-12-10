# FWU — runbook d'exploitation

Point d'entrée des opérations. Chaque action ci-dessous touche la production : **elle est faite par l'OWNER**, jamais par un agent sans autorisation explicite.

## 1. Documents de référence existants

| Sujet | Document |
|---|---|
| Installation et mise à jour du VPS | `DEMARRAGE_FWU.md`, `docs/VERSIONS_ET_MAJ.md`, `scripts/installation/` |
| Flotte PM2 | `ecosystem.v5.config.cjs`, `MULTI_BOTS_FWU.md` (photo du 25/11, à actualiser) |
| Rôles PostgreSQL par profil | `deploy/oracle/install-profile-db-roles.sh`, `docs/POSTGRESQL_CREDENTIAL_MIGRATION.md` |
| Sauvegardes | `docs/SAUVEGARDES.md`, `scripts/installation/fwu-sauvegarde.sh` |
| Surveillance | `docs/SURVEILLANCE.md`, `docs/CONSOLE.md` |
| Logs Hub | `docs/LOGS_V2.md` |
| Durcissement VPS | `deploy/oracle/security-audit.sh` (lecture seule), `deploy/oracle/harden-host.sh` (modifie le système) |

`MISE_EN_PRODUCTION.md` et `RECETTE_STAGING.md` décrivent l'ancienne phase monolithique : ne pas les suivre tels quels.

## 2. Vérifications à faire par l'OWNER (aucune n'a pu être faite depuis le dépôt)

1. Version déployée : sur le VPS, `git -C <dossier FWU> log -1 --oneline` doit afficher le commit de `main` attendu (aujourd'hui `6fa1091`).
2. Processus : `pm2 ls` — 11 profils attendus ; noter ceux qui sont arrêtés ou en boucle.
3. Sauvegardes : date et résultat du dernier passage, présence de la copie distante, clé de chiffrement conservée hors VPS, date de la dernière restauration d'essai.
4. Lecture seule : `bash deploy/oracle/security-audit.sh`.
5. GitHub : règles de `main` (force-push et suppression interdits).

Ne jamais coller de secret, de jeton ou de contenu de `.env` dans une conversation ou un ticket.

## 3. Incident : comportement différent du code

Si un comportement observé contredit `main` (exemple : `/access all` qui ouvrirait la vocale à tous), vérifier d'abord le point 1. Une version ancienne sur le VPS explique la plupart de ces écarts.

## 4. Ordre de mise à jour site / bot (décision 137)
Publier d'abord le site (Lovable), puis mettre à jour le bot sur le VPS. Si le bot passe en premier, le site encore ancien refuse le champ `quotas` de son rapport (HTTP 400) : le bot renvoie alors aussitôt le même rapport sans quotas (il reste vu en ligne) et retente les quotas une heure plus tard. Rien à faire à la main dans ce cas.
