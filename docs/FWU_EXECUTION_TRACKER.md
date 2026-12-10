# FWU — suivi d'exécution (reprise de session)

> **Document historique (10/12/2026).** Ne sert plus à ordonnancer le travail : références actuelles `docs/FWU_BACKLOG.md`, `docs/FWU_EXECUTION_ROADMAP.md`, `FWU_SESSION_HANDOFF.md` et `DECISIONS.md` (prioritaire en cas de contradiction). Conservé tel quel pour l'historique.

Branche : `claude/fwu-finalisation-2026-12-03` (créée depuis `main` 70d05e4, jamais poussée sur `main`).
Dernière mise à jour : 2026-12-03.

## Source de référence (décision d'audit)

| Source | Constat | Décision |
|---|---|---|
| `main` 70d05e4 | Console sécurisée, dépendances patchées. 1 commit après la base de #138. | Base. |
| PR #138 `work/fwu-ultimate-autonomous-2026-11-28` e146767 | 524 commits d'avance (WET/UNWET, musique durcie, SENTINEL, projection monobot, pack GIF monochrome, isolation PostgreSQL par profil). CI rouge : 2 tests bot, 1 test vitest, 1 erreur TS, audit npm. | **Fusionnée dans cette branche** (merge 095d3a1, seul conflit : `package-lock.json`, régénéré depuis celui de `main`). |
| `codex/fwu-hardening-2026-11-26` | Historique sans ancêtre commun avec `main` (`git merge-base` vide). | **Non fusionnée** (règle : ne pas copier un historique V3/V4). Consultable au cas par cas. |
| Dependabot #139–#148 | Montées de version isolées. | Non traitées ici (risque de rupture, à valider séparément). |

## Environnement de vérification local

- Node 24.23.0 (`/opt/node24`, archive officielle vérifiée par SHA-256), PostgreSQL 16 local (`fwu_test`), comme la CI.
- Commandes : `PATH=/opt/node24/bin:$PATH SHARED_DATABASE_URL_TEST=postgres://postgres:postgres@localhost:5432/fwu_test npm --prefix bot test` ; `npx vitest run` ; `npx tsc --noEmit` ; `npx eslint .` ; `npm run build` ; `npm --prefix bot run audit:commands|audit:replies|smoke` ; `python3 -m unittest scripts/test_*.py`.

## Tâches

| # | Prio | Tâche | État | Preuve |
|---|---|---|---|---|
| T1 | P0 | Branche, préservation, fusion de #138 | ✅ | 095d3a1 ; `npm audit` dashboard 0 vulnérabilité |
| T2 | P0 | Racines mixtes normalisées (`/staff`, `/quota`, `/shop`, `/job`, `/automation` → groupe `commandes`) cassaient `=staff dispo` et les clés de hiérarchie | ✅ | 032f0d2 ; `bot/synthetic-group.js` + tests ; COMMANDES.md régénéré |
| T3 | P0 | Preuve d'identité OWNER pour les mutations bot-sync (backlog #138 « non résolu ») | ✅ | 199a9c6 ; `src/lib/actor-proof.server.ts`, 5 tests vitest (falsification, rejeu, application étrangère, péremption, message d'un autre auteur) |
| T4 | P0 | Monobot : enregistrement de la projection + routage runtime + permissions natives réappliquées | ✅ (code) / ⏳ staging | 37637f6 ; `bot/monobot-runtime.js`, 5 tests dont toutes les routes regroupées ; activé seulement par `FWU_MONOBOT=1` |
| T5 | P0 | Délégation de permissions | ✅ existant vérifié | `bot/authority.js` : dérogations par membre/serveur/action, durée 1 h–30 j, expiration à la lecture, suspension/révocation/prolongation, historique `authority_events`, signature HMAC, nonce à usage unique, double validation (demandeur ≠ OWNER), aucune action OWNER délégable ; matrice `permission-matrix.js` ; alertes d'abus staff. Manque : délégation par rôle (volontairement absente) |
| T5b | P0 | Hiérarchie demandée (« asministrearjo ») | ✅ décidé : ADMIN+ (décision 63), sous SYS+ (confirmé par l'OWNER le 03/12, aucun changement de privilèges) | Nom absent du code ; niveaux réels : OWNER, Propriétaire Discord, SYS+, ADMIN+, WHITELIST, Admin Discord, Membre (paliers par ID de rôle, jamais par nom) |
| T6 | P1 | Packaging monobot | ✅ | `monobot-slash.ts` livré dans `bot-oracle.zip` et les paquets ; `FWU_MONOBOT` documenté dans `bot/.env.example` ; 3 scripts de livraison CI exécutés localement |
| T6b | P1 | `/aide` en mode monobot affiche le chemin réellement enregistré | ✅ | `monobotSlashPaths` + test |
| T6c | P1 | Boutons décoratifs / « bientôt » dans le dashboard | ✅ aucun | scan script (0 `<Button>` sans action hors bibliothèque) |
| T6d | P1 | Migrations Supabase sur PostgreSQL 16 isolé | ✅ partiel | schéma Drizzle puis 16 migrations dans l'ordre : toutes passent sauf `bot_outage_alerts` (pg_cron/pg_net, Supabase seulement) ; 12/12 tables publiques avec RLS |
| T6e | P1 | Monobot : préfixes de tous les domaines, aide, menu « Signaler au staff » | ✅ | 24a7d1a ; `prefixCommandDomain` (pur, testé) ; menu contextuel enregistré en monobot |
| T6f | P1 | LE FISC : source unique des soldes | ✅ existant vérifié | table `wallets` seule source ; 11 modules en SQL atomique conditionnel ; chacun écrit `economy_ledger` |
| T8 | P3 | FWU CORE : agents (8 départements, missions, contrôle des livrables, rapports) | ✅ code + tests / ⏳ staging | `bot/core-agents.js`, `/agents` ; 9 tests ; doc `docs/FWU_CORE_AGENTS.md` ; décision 64 |
| T9 | P1 | Dashboard : panneau « Cœur et agents » (missions des agents, file de tâches, journal chaîné, AUTHORITY, missions staff, sanctions 7 j) | ✅ code + tests / ⏳ données réelles après mise à jour du VPS | `bot/core-snapshot.js` (2 tests), volet `core` optionnel et strict de l'instantané d'activité (3 tests vitest : forme bornée, texte libre/projet inconnu refusés, absent de la page publique), `src/components/CorePanel.tsx`, onglet de `/configuration`. Aucune table ni migration. |
| T10 | P1 | Dashboard : tickets, Guardian (anti-raid, verrouillage, quarantaine, file d'examen, incidents), sauvegardes de structure, flux de membres 24 h | ✅ code + tests / ⏳ données réelles après mise à jour du VPS | `bot/core-snapshot.js` (sections optionnelles, null si la table manque, aucun sujet de ticket ni identifiant), schéma strict + 1 test vitest, test de rendu `src/test/core-panel.test.tsx`. Onglet renommé « Cœur, Guardian et tickets ». |
| T11 | P1 | Dépendances | ✅ | #151 : ai, @ai-sdk/openai, @tailwindcss/vite, prettier, react-day-picker 10. Lot suivant : ESLint 10, `@types/node` aligné sur Node 24 (Dependabot ignore les majeures). Puis TanStack Start 1.169 (voir T12). |
| T12 | P1 | Migration TanStack Start 1.169 / Router 1.170.46 (#143, #145, #147) | ✅ | `inputValidator` → `validator` ; `useSession` (retiré) remplacé par `src/lib/owner-session.server.ts` : AES-256-GCM, clé HKDF-SHA256 de `SESSION_SECRET`, expiration dans le contenu scellé, écritures visibles dans la même requête, mêmes attributs (`HttpOnly`, `Secure`, `SameSite=Lax`, 7 j). 3 tests vitest + essai du build réel : cookie posé par `/api/auth/discord/start`, `state` faux ou cookie falsifié refusés, `state` consommé puis effacé, console 401 sans session / autre membre / autre clé, accès avec la session OWNER. **Effet : les sessions existantes sont invalidées, l'OWNER se reconnecte une fois.** |
| T13 | P1 | Synchronisation Supabase de production (projet « discord bot ») | ✅ | Seule migration manquante appliquée le 03/12 : `bot_ai_distributed_rate_limits` (ajout d'une table et d'une fonction, aucune donnée touchée), puis `202612030001_ai_slots_server_only_policy`. Vérifié : fonction refuse une entrée invalide, `anon` sans droit d'exécution, `service_role` autorisé, RLS active ; conseiller sécurité Supabase : 0 alerte. |
| T14 | P4 | Performance : vérification du journal chaîné dans l'instantané périodique | ✅ | `verifyAuditChainIncremental` (`bot/core-audit.js`) : seules les nouvelles entrées sont hachées après contrôle du point de contrôle ; passe complète au moins toutes les 24 h ; toute rupture oublie le point de contrôle. Mesuré sur 100 000 entrées : 562 ms → 3,8 ms par envoi. Les missions d'agents gardent la vérification complète. 1 test (falsification nouvelle ligne, point de contrôle, ancienne ligne détectée par la passe quotidienne). |
| T15 | P0 | `/maj lancer` échouait sur le VPS (« Configuration incomplète », retour automatique à l'ancienne version) | ✅ code + tests / ⏳ relancer `/maj lancer` | Mode compatible (décision 65) : `src/lib/bot-sync-auth.server.ts` (4 tests vitest), contrôle de `scripts/deploy-pnd-v5-oracle.sh` (6 tests Python qui exécutent le vrai validateur), installateur des bots spécialisés (2 tests Python). Aucun secret affiché ni copié hors du VPS. |
| T16 | P1 | Rôles, clic droit et visibilité des commandes (demande OWNER du 03/12) | ✅ code + tests / ⏳ mise à jour du VPS | `;pv` pour le staff (#166), annulation des changements de rôle manuels (#167, décision 66), quotas pour les actions au clic droit (#168, décision 67), commandes de staff masquées aux membres (décision 68, `bot/staff-command-visibility.test.js`), contrôle des permissions des salons dans `/scan` (décision 69, `bot/guard/channel-audit.test.js`). panneau de hiérarchie en tête de `/guide` (décision 70), arrêts de `/maj lancer` rendus visibles et verrou libéré pour les commandes enfants (décision 71, 4 tests dans `bot/features/self-update.test.js`). |
| T17 | P1 | Flotte de 11 bots (décision OWNER du 04/12) | ✅ code + tests / ⏳ installation des jetons sur le VPS | SOCIAL, EVENT, DISPATCH, ARCADE, AUTHORITY actifs ; commandes gardées par SUCK ME / LE FISC tant que le bot n'est pas en ligne ; paquets, mise à jour automatique et page de statut. |
| T7 | P2 | Contrôle du pack GIF + thème dashboard (résidus rouge/violet) | ✅ | 50aa2bf ; 25 bannières conformes ; jetons `styles.css`, GIF ville et favicon passés en gris |

## Résultats des tests (dernier passage complet)

- Bot : **1530/1530** (Node 24 + PostgreSQL 16).
- Dashboard : **354/354** (53 fichiers), `tsc` 0 erreur, ESLint 10 0 erreur (6 avertissements préexistants), build Vite/Nitro OK (TanStack Start 1.170).
- CI GitHub verte sur chaque PR fusionnée (#150 à #164).
- `audit:commands` OK, `audit:replies` 0 non sûr, smoke 0 anomalie, Python 9/9.
- `npm audit` : dashboard 0, bot 0.

## Décisions prises dans cette session

1. Le mode monobot est **opt-in** (`FWU_MONOBOT=1`) : il change la surface slash publiée sur Discord, donc son activation en production reste une action OWNER.
2. Les preuves d'acteur s'appliquent aux trois mutations OWNER (`set-sysplus-role`, `set-sysplus-intelligence`, `set-whitelist-role`). `module-settings` et `ai-rules` revérifient déjà les droits Discord de l'acteur côté serveur ; `ai-memory-clear` est limité à soi-même. Risque résiduel documenté ci-dessous.
3. La preuve d'interaction épingle l'application du profil (`DISCORD_CLIENT_ID` pour `fwu`) : si elle n'est pas configurée, les mutations OWNER échouent fermées.

## Risques résiduels connus

- `module-settings` / `ai-rules` : l'acteur déclaré n'a pas de preuve Discord indépendante (ses droits réels sont revérifiés). Un détenteur de `BOT_SYNC_SECRET` pourrait agir au nom d'un administrateur réel.
- Anti-rejeu des preuves en mémoire du processus web (fenêtre courte : 14 min pour une interaction, 5 min pour un message). Une seule instance web est supposée.
- Monobot non validé sur Discord réel (staging requis).
- Nouveau cookie de session OWNER (migration TanStack) : vérifié sur le serveur compilé, pas encore avec le vrai échange OAuth Discord.
- TypeScript 7 (#159) en attente du support de `typescript-eslint`.
- Mode compatible (décision 65) : tant que les valeurs dédiées manquent, un seul secret partagé authentifie tous les bots et les bots spécialisés partagent la base et la liste de serveurs de FWU (situation de production d'avant #138).

## Actions nécessitant l'OWNER

- `/maj lancer` sur Discord après la fusion du mode compatible, puis `/maj etat` (la mise à jour automatique de 08:00 s'arrête une fois sur les nouvelles migrations, déjà appliquées en production le 03/12).
- Plus tard, pour le durcissement : ajouter dans le `.env` web les `BOT_SYNC_SECRET_<PROFIL>`, `PND_<PROFIL>_GUILD_IDS` et `SHARED_DATABASE_URL_<PROFIL>` (procédure `docs/POSTGRESQL_CREDENTIAL_MIGRATION.md`).
- Se reconnecter au dashboard (nouveau cookie de session).
- Vérifier que `DISCORD_CLIENT_ID` est défini côté site (nécessaire aux preuves d'interaction OWNER).
- `/sysp config admin-role` → rôle « asministrearjo ».
- Recette staging (`RECETTE_STAGING.md`, points 14 à 17), puis décision d'activation du monobot.
- ~~Fusion vers `main`~~ : faite le 03/12 (#150 à #165).

## Rapport de fin de session (2026-12-03)

**Architecture obtenue.** Monorepo inchangé : dashboard TanStack Start (site + API `bot-sync`), bot Node 24 dans `bot/`, catalogue partagé `src/lib/slash-commands.ts`. Le mode monobot est complet côté code : une application, un processus `fwu`, projection de 190 commandes historiques en 29 racines et 762 routes exactes, handlers historiques réutilisés sans duplication, préfixes de tous les domaines servis. Les profils de flotte restent fonctionnels tant que `FWU_MONOBOT` vaut 0. SOCIAL, EVENT, DISPATCH, ARCADE et AUTHORITY restent des profils réservés (`planned`) refusés au démarrage.

**Commandes.** `audit:commands` (aucune commande sans propriétaire ni collision), smoke 4 929 exécutions, 0 anomalie, `audit:replies` 0 réponse non sûre. Les cinq racines mixtes normalisées gardent leurs anciens chemins (préfixe, hiérarchie, journaux).

**Sécurité.** Session OWNER du site : OAuth Discord + PKCE, `state` à usage unique, un seul OWNER (`PND_OWNER_DISCORD_ID`), cookie scellé `httpOnly`/`secure`/`SameSite=Lax`. Toutes les fonctions serveur appellent `requireOwner` (sauf `logout`). Routes publiques : bearer par profil comparé en temps constant, allowlist de serveurs par profil. **Nouveau :** les mutations OWNER via bot-sync exigent une preuve relue auprès de Discord. Dépendances : 0 vulnérabilité (bot et dashboard). RLS active sur les 12 tables publiques du schéma de test.

**Permissions et délégations.** AUTHORITY (dérogations temporaires signées, validées par l'OWNER, révocables, historisées) et matrice de permissions existantes et testées. Aucune action OWNER n'est délégable. « asministrearjo » = ADMIN+ (configuré par ID), placé sous SYS+ : décisions OWNER du 03/12.

**Dashboard.** Thème monochrome (jetons globaux), aucun bouton décoratif détecté, build OK. Nouveau : onglet « Cœur et agents » (lecture seule, alimenté par l'instantané d'activité authentifié). Les panneaux Guardian, tickets, flux et sauvegardes sont livrés dans le même onglet. Migration TanStack Start 1.169 faite (nouveau cookie de session scellé).

**Agents / FWU CORE.** Livrés le 03/12 (suite) : 8 départements, 8 projets, missions décomposées, capacités figées en lecture seule, livrables contrôlés, rapports de la Direction, audit chaîné, reprise après redémarrage. Voir `docs/FWU_CORE_AGENTS.md`.

**Non vérifié faute d'accès externe.** Comportement réel sur Discord (staging), lecture audio, Supabase réel (pg_cron/pg_net), CI GitHub de cette branche (déclenchée seulement par une PR vers `main`).

**Mise en production (OWNER).**
1. Ouvrir une PR de `claude/fwu-finalisation-2026-12-03` vers `main` et laisser la CI tourner.
2. Côté site, vérifier `DISCORD_CLIENT_ID` (preuves OWNER).
3. Staging : bot de test avec `FWU_MONOBOT=1`, puis contrôler `/aide`, une commande regroupée (`/moderation ban run`), une commande à permission (membre sans droit → refus), un préfixe de chaque domaine, et `/sysp role` (preuve OWNER).
4. Fusionner, puis mettre à jour le VPS (`/maj lancer`) ; activer `FWU_MONOBOT=1` seulement après la recette.
