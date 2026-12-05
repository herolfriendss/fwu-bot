# LOGS V2 — bot installateur du serveur de logs (décision 113)

Le serveur privé de logs existe déjà : on ne le recrée jamais. L'installateur est une application
Discord séparée, lancée **à la main par l'OWNER** sur le VPS, qui prépare ce serveur puis s'en va.
Il ne tourne pas sous PM2 et ne reste pas connecté.

## Comment les journaux arrivent

Un seul bot écrit dans le serveur de logs : celui qui porte `/logs` (SUCK ME). Les 10 autres bots
lui **relaient** leurs journaux (file `enqueueRelayedLog`, `bot/bot-runtime.js`) ; ils n'ont donc
rien à faire sur le serveur de logs et l'installateur les signale s'ils y sont.

| Besoin du cahier des charges | Où c'est fait |
|---|---|
| Identifiant du bot, date, catégorie, gravité, description, correlation ID | `logEvent` / `systemLogEmbed` (pied de page : serveur source) ; numéro de dossier `/dossier` |
| Aucun secret dans les logs | codes fixes uniquement côté surveillance ; jamais de contenu brut (AGENTS.md) |
| Stockage hors Discord, recherche | copie en base `archiveRawLog`, recherche `/logs rechercher`, `/logs chronologie`, `/dossier` (`bot/log-events.js`) |
| Rotation, rétention | `pruneLogArchive` (`/logs conservation`), rotation PM2 (`pm2-logrotate`, PR #211) |
| Buffer et retry si Discord est indisponible | file relayée persistante, pertes comptées par raison (`/sysp diagnostic bots`) |
| Alertes, déduplication | salon `logs-alertes`, réglage `/logs alertes`, alertes d'abus avec délai de 30 min |
| Détection des logs manquants | `/sysp diagnostic logs-couverture`, `inspectLogsHub` (salons obligatoires) |

## Structure

La structure créée est **celle que les bots utilisent vraiment** (`LOG_CHANNELS`, `bot/logs-hub.js`) :
ADMINISTRATION, MODERATION, MEMBRES, VOCAL, ECONOMIE, SÉCURITÉ, STAFF, AUTOMATISATIONS, RECRUTEMENT,
SUPPORT, SYSTÈMES, INTELLIGENCE, COMMUNAUTÉ. Les 20 salons de la proposition du 05/12 (system-overview,
bot-status…) y correspondent tous (ex. `bot-status` → `logs-bot`, `security-alerts` → `logs-alertes`,
`economy-transactions` → `logs-pnd`, `errors-exceptions` → `logs-erreurs`). Les renommer aurait coupé
le routage existant sans rien apporter.

Chaque catégorie est fermée à `@everyone` ; seuls les rôles « Logs … » prévus pour elle et le bot qui
écrit la voient. Ce bot reçoit 4 permissions (voir, envoyer, intégrer des liens, historique), jamais
Administrateur. Rien n'est jamais supprimé : les anciens salons sont seulement signalés.

## Procédure OWNER (🔒)

1. Developer Portal → ton application installateur → Bot → *Reset Token*, copie-le (ne le colle nulle part ailleurs).
2. Sur le VPS :

   ```bash
   cd ~/her-v5-production/bot
   read -rs LOGS_INSTALLER_TOKEN && export LOGS_INSTALLER_TOKEN   # colle le token, rien ne s'affiche
   node --env-file=.env scripts/logs-installer.mjs --ecrivain <ID de SUCK ME>
   ```

   L'ID de SUCK ME : mode développeur Discord → clic droit sur SUCK ME → *Copier l'identifiant*.
   Le rapport donne, si besoin, le lien pour inviter l'installateur (Administrateur, le temps du
   passage) et celui pour inviter SUCK ME (4 permissions).
3. Relance la même commande avec `--appliquer`. Le rapport doit finir par **PRÊT**.
4. Retire Administrateur à l'installateur ou exclus-le, puis `unset LOGS_INSTALLER_TOKEN`.
   Donne les rôles « Logs … » aux personnes qui doivent lire.
5. Vérifie sur Discord : `/logs statut` et `/sysp diagnostic logs-couverture`.

Retour arrière : l'installateur ne supprime rien ; les rôles et salons créés peuvent être retirés à la main.
