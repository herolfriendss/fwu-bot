# LOGS V2 — bot installateur du serveur de logs (décisions 113 et 172)

Le serveur privé de logs existe déjà : on ne le recrée jamais. L'installateur est une application
Discord séparée, lancée **à la main par l'OWNER** sur le VPS, qui prépare ce serveur puis s'en va.
Il ne tourne pas sous PM2 et ne reste pas connecté.

## Comment les journaux arrivent

Deux bots écrivent dans le serveur de logs (décision 172, qui amende 113) : **PRIME**, à qui les
10 autres bots **relaient** leurs journaux (file `enqueueRelayedLog`, `bot/bot-runtime.js`, vidée
par PRIME toutes les 2 s), et **SUCK ME**, qui porte `/logs`. Les autres bots n'ont rien à faire
sur le serveur de logs et l'installateur les signale s'ils y sont.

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

Chaque catégorie est fermée à `@everyone` ; seuls les rôles « Logs … » prévus pour elle et les deux
bots qui écrivent la voient. Chacun reçoit 4 permissions (voir, envoyer, intégrer des liens,
historique), jamais Administrateur, par son **rôle géré** (le rôle à son nom que Discord crée quand on
l'invite avec des permissions, porté par lui seul). Un rôle ordinaire, un membre humain ou une
permission en trop sur une catégorie cassent l'isolation : les bots refusent alors d'y écrire. Rien n'est jamais supprimé : les anciens salons sont seulement signalés.

## Procédure OWNER (🔒)

0. Les deux bots doivent d'abord tourner avec le code de la décision 172 (`/maj`) : l'ancien code
   refuserait d'écrire dans une catégorie ouverte au rôle géré de l'autre bot.
1. Developer Portal → ton application installateur → Bot → *Reset Token*, copie-le (ne le colle nulle part ailleurs).
2. Sur le VPS :

   ```bash
   cd ~/her-v5-production/bot
   read -rs LOGS_INSTALLER_TOKEN && export LOGS_INSTALLER_TOKEN   # colle le token, rien ne s'affiche
   node --env-file=.env scripts/logs-installer.mjs --ecrivain <ID de PRIME> --ecrivain <ID de SUCK ME>
   ```

   Les ID : mode développeur Discord → clic droit sur le bot → *Copier l'identifiant*.
   Le rapport donne, si besoin, le lien pour inviter l'installateur (Administrateur, le temps du
   passage) et ceux pour inviter PRIME ou SUCK ME (4 permissions). Un bot invité sans permissions
   n'a pas de rôle géré : exclus-le et réinvite-le avec le lien du rapport.
3. Relance la même commande avec `--appliquer`. Le rapport doit finir par **PRÊT**. L'ancien accès
   direct de SUCK ME est remplacé par les rôles gérés des deux bots.
4. Retire Administrateur à l'installateur ou exclus-le, puis `unset LOGS_INSTALLER_TOKEN`.
   Donne les rôles « Logs … » aux personnes qui doivent lire.
5. Vérifie sur Discord : `/logs statut`, `/sysp diagnostic logs-couverture` et, après quelques
   minutes, `/sysp diagnostic bots` (les journaux relayés perdus ne doivent plus augmenter).

Retour arrière : l'installateur ne supprime rien ; les rôles et salons créés peuvent être retirés à la main.
