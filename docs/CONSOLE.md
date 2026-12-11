# Console (`/console/`)

Page de pilotage réservée à l'OWNER. Elle lit l'état réel des bots depuis le site et permet de redémarrer chaque bot sans terminal.

## Ce qui est branché

| Section | Source | Écriture |
| --- | --- | --- |
| Contrôle, Bots | `bot_runtime_status` (rapport des bots toutes les 20 s) | Redémarrage individuel |
| Journal | codes d'événements fixes des bots (50 derniers par bot) | non |
| Activité | `bot_activity_snapshots` (instantané du bot principal toutes les 15 min) | non |
| Commandes | commandes déclarées dans `bot/` (`SLASH_COMMAND_OWNERS`, `PREFIX_COMMAND_OWNERS`) | non (lecture seule) |
| Modération, Rôles, Vocal, Sécurité, Embeds | `bot_admin_snapshots` (instantané du bot principal toutes les 15 min) | non (lecture seule, actions dans Discord) |

### Instantané d'administration

Le bot principal lit la base SQLite partagée par tous les bots et la base centrale, puis envoie un instantané borné par serveur à `POST /api/public/admin-snapshot` (secret `BOT_SYNC_SECRET`, profil `fwu`) :

- Modération : sanctions sur 24 h, 50 dernières sanctions (dossier, action, durée, membre, modérateur, bot), sanctions prédéfinies, quotas par palier ;
- BLR actifs ; Rôles : paliers configurés, whitelist (bots et temporaire) ;
- Vocal : salons occupés, salons privés, laisses DOG, menottes ;
- Sécurité : verrouillage, mode raid, anti-nuke, salons pièges, quarantaine, bans temporaires ;
- Embeds : nom, titre, salon, état.

Jamais de raison de sanction, de contenu d'embed ni d'identifiant Discord (hors `guildId`) : seulement des noms affichés lus dans le cache. Le site refuse tout champ inconnu et tout nom contenant un identifiant (`src/lib/admin-snapshot.ts`). Base centrale injoignable : les sections concernées valent `null` et la console le dit. Instantané de plus de 45 min : marqué ancien.

Tant qu'aucun instantané n'est arrivé (migration non appliquée, bot pas encore à jour), ces sections restent des aperçus locaux, signalés comme tels, et n'envoient rien à Discord.

Hors du site (aperçu hébergé, fichier local) ou sans session, la page affiche des données de démonstration et le dit dans l'en-tête.

En démonstration, la liste des commandes (11 bots, catégories de `/menu`, préfixes) vient du vrai registre des bots, intégré à la page sur une seule ligne `const REG=`. Après tout ajout ou renommage de commande : `npx tsx scripts/sync-console-registry.ts`. Le test `src/test/console-registry.test.ts` échoue tant que la page n'est pas resynchronisée.

## Mise en route

1. Appliquer les migrations `supabase/migrations/202611270001_bot_control_commands.sql` et `202612110001_bot_admin_snapshots.sql` (table `bot_control_commands`, RLS activée, accès `service_role` uniquement). Sans la première, le redémarrage répond « migration non appliquée » ; sans la seconde, les sections d'administration restent en aperçu.
2. Déployer le site, puis les bots (`bot/remote-control.js` et `bot/index.js` changent).
3. Ouvrir `/console/` connecté en OWNER (lien « Console » dans la barre du site).

Rien de ce qui précède n'est appliqué automatiquement.

## Redémarrage individuel

1. Le site enregistre un ordre `restart` (OWNER connecté, double confirmation dans la page).
2. Le bot le reçoit dans la réponse de son prochain rapport de statut (20 s au plus), l'enregistre (`remote_restart`), envoie un dernier rapport puis s'arrête proprement.
3. PM2 le relance (`autorestart`), ce qui prend 20 à 40 s. La console suit les étapes : ordre déposé, reçu, redémarré.

Garde-fous :

- un seul ordre existe : `restart`. Aucun texte reçu n'est exécuté ;
- ordre périmé au bout de 2 min côté site, ignoré après 5 min côté bot ;
- 60 s minimum entre deux redémarrages du même bot, un seul ordre en attente par bot ;
- le site refuse l'ordre si le bot ne transmet plus son statut depuis 70 s (il ne pourrait pas le lire) ;
- CSRF : cookie `SameSite=Lax`, en-tête `X-Console-Action: restart` obligatoire, JSON obligatoire, requête inter-sites refusée ;
- `PND_REMOTE_RESTART=off` dans le `.env` d'un bot l'empêche d'obéir (il signale `remote_command_ignored`).

## Limites

- Un bot **totalement arrêté** ne peut pas être démarré depuis le site : il ne lit plus rien. Sur le serveur : `pm2 restart her-v5-bot` (bot principal) ou `pm2 restart fwu-<bot>`.
- Le redémarrage suppose que PM2 relance les processus (`autorestart: true`, déjà le cas dans `ecosystem.v5.config.cjs`). Un bot arrêté avec un code listé dans `stop_exit_codes` n'est pas relancé.
- La latence n'est pas remontée par les bots : la console affiche la durée de fonctionnement et l'âge du dernier signal.

## Fichiers

- Site : `src/lib/admin-snapshot.ts`, `src/lib/admin-snapshot.server.ts`, `src/routes/api/public/admin-snapshot.ts`, `src/lib/bot-control.ts`, `src/lib/bot-control.server.ts`, `src/lib/console-state.ts`, `src/lib/console-state.server.ts`, `src/routes/api/console/state.ts`, `src/routes/api/console/restart.ts`, `src/routes/api/public/bot-status.ts`.
- Bots : `bot/admin-snapshot.js` (lecture), `bot/admin-snapshot-shape.js` (mise en forme pure, testée), `bot/remote-control.js` (décision pure, testée), `bot/index.js` (`handleRemoteCommand`).
- Page : `public/console/index.html` (une seule page, sans dépendance hors polices).
- Tests : `src/test/admin-snapshot.test.ts` (contrat bot → site), `bot/admin-snapshot.test.js`, `src/test/bot-control.test.ts`, `src/test/console-state.test.ts`, `bot/remote-control.test.js`.
