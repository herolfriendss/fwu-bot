# FWU V2 — suivi de la finalisation (document unique)

Mission : « Finalisation complète de FWU » (10/12/2026). Objectif : la seule action manuelle restante est `/maj lancer`
sur Discord (bot SUCK ME). Travail séquentiel, une tâche à la fois. Références conservées : `DECISIONS.md`,
`docs/FWU_BACKLOG.md`, `docs/FWU_AUDIT_2026-12-10.md`, `FWU_SESSION_HANDOFF.md`. Ce document ordonne le travail.

## Point de départ (constaté le 10/12/2026)

| Élément | Constat | Classement |
|---|---|---|
| `main` 6fa1091 | Base de production, inchangée. | Référence |
| PR #268 (`claude/zealous-knuth-i0c39p`, brouillon) | 46 commits d'avance, aucun de retard ; CI verte à chaque commit (B-12, B-13, décision 146). | Fait, **non déployable tant que non fusionné** : `/maj` n'installe que `main` ou une version publiée |
| PR #267 (audit documentaire, 1 fichier) | Ouverte, fusionnable. | Doc seule |
| PR #265 (configuration Copilot, 1 fichier) | Ouverte, brouillon. | Hors périmètre produit |
| Chaîne `/maj` | `bot/features/self-update.js` → `fwu-auto-update.sh` → `update-1942.sh` + `fwu-maj-un-bot.sh` (sauvegarde, verrou, retour arrière par bot). | Partiel |
| Migrations Supabase dans `/maj` | Le script avertissait puis passait `PND_SUPABASE_MIGRATIONS_APPLIED=YES` sans vérifier. | **Incorrect → corrigé (T1)** |
| `202612100001_bot_ai_memory_audit.sql` | Absente du registre du projet Supabase lu en lecture seule (dernière inscrite : `ai_slots_server_only_policy`). Idempotente, non destructive. | Prête, non appliquée en production |
| Site (Render) | Se déploie seul à chaque push sur `main` selon `docs/MODE_EMPLOI.md`. Non vérifiable depuis cette session. Le VPS fait aussi tourner un site local (`her-v5-web`, port 3000) que `/maj` met à jour. | Distinct du VPS |

## Tâches (ordre d'exécution)

| # | Tâche | État | Changements / preuves |
|---|---|---|---|
| T1 | `/maj` : migrations Supabase automatiques, idempotentes, non destructives | Terminé | Décision 147. `bot/supabase-migrate.js`, `bot/supabase-migrate.test.js` (9 tests, dont PostgreSQL réel), `scripts/installation/fwu-auto-update.sh`, `docs/VERSIONS_ET_MAJ.md`, `MISE_EN_PRODUCTION.md`. Bot 1927/1927, smoke 0, scripts Python 7/7. |
| T2 | `/maj` : santé de chaque bot, communication inter-bots, retour arrière automatique, rapport | Terminé | Décision 148. Existant vérifié : verrou `flock`, sauvegarde et retour arrière par bot (`fwu-maj-un-bot.sh` : `.connected`, `online`, moins de 3 redémarrages), retour arrière de FWU (`update-1942.sh`), MP de résultat toutes les 2 min. Ajouté : `bot/fleet-health.js` (contrôle d'ensemble à 60 s, boucles de redémarrage, site local), version inscrite seulement après ce contrôle, rapport chiffré. Bot 1931/1931, smoke 0. |
| T3 | `/maj` : rapport distinguant VPS et Render ; pas de boucle de redémarrage ni de mise à jour concurrente | Terminé | Décision 149. `src/lib/site-version.ts`, `src/routes/api/public/version.ts`, ligne Render du rapport. Existant vérifié : `flock -n`, état « en cours » (90 min), `max_restarts`/`min_uptime` PM2. Bot 1932/1932, Vitest 405/405, tsc OK, build OK. |
| T4 | Sécurité et hiérarchie sur les six bots (OWNER, SYS+, ADMIN+, WHITELIST, palier 0, rôles protégés) | Terminé | Décision 150. Existant vérifié : B-01 à B-08 et B-10 (clic droit, rang, palier 0 durable, capacités SYS+, dérogations). Ajouté : `bot/security-invariants.test.js` (44 attributions auditées). Corrigé : `/wl` réservé à `PND_OWNER_DISCORD_ID`. Reste : B-07 (config GUARD par SYS+, question 1 de l'OWNER). Bot 1936/1936, Vitest 405/405. |
| T5 | Fonctionnalités : état réel et manques (vocal privé, studio de rôles, FISC, Invest +, EVENT, quotas, IA) | Terminé (reste bloqué OWNER) | Faits : musique (choix, favoris, playlists, erreurs : B-18), image du rôle perso (136), quotas et simulateur (137, 142), relais IA et effacement de mémoire (146), demande d'accès `/pv` en salle d'attente. `/pv` mode détection, co-hôtes, accès 1 h, révocation et historique (155, Q4 tranchée), rôles perso modèles, palette, GIF, durée et suppression (156, Q6 tranchée). LE FISC (factures, faillites) et EVENT (équipes, calendrier, résultats) : **codés après décision 159** (161 à 164), voir l'état ci-dessous. **Bloqué, aucune règle inventée** : Invest + abonnements ou investissements (B-22). Familles de commandes : `/dog` et `/menotte` (157), autres par vagues. |
| T6 | Console et site : accès, autorisations serveur, synchronisation, santé | Terminé | Décision 151 : test d'accès de toutes les fonctions serveur et routes API, vérifié par mutation. Existant : OAuth réservé à l'OWNER, `/statut` (quotas 137, sanctions 141, registre d'état 138), console AUTHORITY. Reste facultatif (B-25) : reprendre quotas et sanctions dans `/console/`, déjà visibles sur `/statut`. Vitest 407/407, tsc OK. |
| T7 | Base : RLS, droits, sauvegarde et restauration | Terminé | Décision 152. Supabase lu en lecture seule : 13 tables, RLS partout, 0 alerte. Test RLS des migrations. Sauvegarde vérifiée lancée par `/maj` avant toute modification. Bot 1937/1937, scripts Python 7/7. |
| T8 | Infrastructure : PM2, journaux, surveillance, sauvegardes chiffrées, alertes | Terminé | Décision 153 : `/maj` planifie la sauvegarde et la surveillance (idempotent). Existant vérifié : PM2, `pm2-logrotate`, alertes disque, mémoire et charge, sauvegarde chiffrée hors du VPS, yt-dlp vérifié par SHA-256. Configuration propre au VPS, non vérifiable ici : webhook d'alerte, destination rclone, clé de chiffrement (`docs/SAUVEGARDES.md`). |
| T9 | Vérification complète : bot, smoke, Vitest, tsc, `eslint .`, scripts d'audit | Terminé | `scripts/verify-all.sh` : 8/8 OK (bot 1938/1938, smoke 5115 exécutions et 0 anomalie, audits des commandes et des réponses, Vitest 407/407, tsc, `eslint .` sans problème, Python 25/25), build OK, shellcheck OK. CI GitHub 8/8 verte sur le commit du correctif. **Écart constaté puis corrigé :** de f1397b9 à 09de1d7, « Shell and packaging checks » (SC2046) et CodeQL (course entre contrôle et lecture du fichier d'identifiant) étaient rouges. Ces deux contrôles ne sont pas couverts par `verify-all.sh` : shellcheck est désormais lancé avant chaque envoi. |
| T10 | Mise en `main` de la version validée (PR #268) | Terminé | Accord OWNER le 10/12. #268 fusionnée (66d238d), puis #267 (audit documentaire) et #265 (instructions Copilot, conformes à AGENTS.md). CI de `main` b87a2de verte (8/8). Déploiement Render non vérifiable depuis cette session (hôte bloqué par le réseau) : à constater sur le site ou dans le rapport du prochain `/maj lancer`. |

## État par chantier (audit de finalisation du 10/12, décision 165)

Catégories : terminé · développé non testé staging · testé staging · en production · attend OWNER · bloqué · abandonné · nécessite migration · nécessite intervention VPS. Rapport détaillé : `docs/FWU_AUDIT_FINALISATION_2026-12-10.md`.

| Chantier | Catégorie | Preuve / condition |
|---|---|---|
| T1 à T10 (`/maj`, santé, sécurité, console, base, infrastructure) | En production via `main` b87a2de, **déploiement réel non constaté** d'ici | CI 8/8 de `main`. Le VPS reste à vérifier (runbook §2) |
| Q1 SYS+ sans GUARD (154) | Développé non testé staging · attend OWNER (fusion de #269) | Tests bot |
| Q4 `/pv` détection, co-hôtes (155) | Développé non testé staging · attend OWNER | `docs/recettes/vocal-prive-roles-perso-familles.md` |
| Q6 rôles perso (156) | Développé non testé staging · attend OWNER | idem |
| Q7 familles `/dog`, `/menotte` (157) | Développé non testé staging · attend OWNER | idem |
| LE FISC factures et faillite (159, 161, 166 : expiration à 7 jours, pas d'acceptation en faillite) | Développé non testé staging · attend OWNER | `docs/recettes/fisc-event.md` ; 33 tests + migration |
| EVENT `/event`, équipes, résultats (162 à 164), palmarès de saison (166) | Développé non testé staging · attend OWNER | idem ; 32 tests ; nécessite les permissions « Gérer les événements » et « Gérer les rôles » au-dessus du rôle de vainqueur |
| Migrations SQLite de #269 | Nécessite migration (automatique, additive, au démarrage du bot) | Aucune migration Supabase |
| Migration Supabase `202612100001_bot_ai_memory_audit.sql` | Nécessite migration · attend OWNER | Appliquée par `/maj lancer` si l'identifiant de base est posé |
| Identifiant Supabase sur le VPS | Nécessite intervention VPS | Intervention externe n° 2 ci-dessous |
| vite 8.4.1 (#270) | Terminé, attend OWNER (fusion) | CI 8/8 |
| `bun.lock` (#271) | Terminé, attend OWNER (fusion), à régénérer après #270 | `scripts/check-bun-lock.py` |
| Invest + (B-22) | Bloqué (décision produit) | — |
| Branche `agents-superviseur-observateur` | Abandonné (décision 166), suppression après étiquette d'archive, sur validation | Rapport §12 |
| Alias `/pndevent` (166) | Développé non testé staging ; les 30 jours démarrent à la mise en service réelle | `bot/features/pndevent-retirement.js` |
| Nettoyage des branches (166) | Préparé, attend validation finale | `docs/BRANCHES_NETTOYAGE_2026-12-10.md` |
| Audit /pv, `/access all` et protection vocale (167) | Développé non testé staging · PR dédiée en brouillon | Rapport d'audit §14 ; `bot/voice-pv-audit.test.js` ; 2 points à trancher (§14.3) |
| Audit hiérarchie (168) : `/rolepanel duree`, `/malus stop`, `/smash retirer`, `=undo` de masse | Développé non testé staging · PR #272 | Rapport d'audit §15 |
| Dependabot #256 (recharts 3), #159 (TypeScript 7) | Bloqué (migration dédiée, `typescript-eslint`) | — |

## Procédure `/maj lancer` (une fois les interventions faites)

1. Sur Discord, avec le bot SUCK ME : `/maj lancer` (OWNER uniquement). Sans argument, la dernière version publiée est installée, sinon `main`. Une version précise se passe en argument (`vX.Y.Z`).
2. Attendre le MP de résultat (10 à 40 min). Il annonce « Terminée … · n/n en ligne et stables … · VPS à jour · Render : … », ou l'étape en échec, sans rien laisser à moitié.
3. Suivre l'avancement à tout moment avec `/maj etat`.

## Interventions externes identifiées

1. ~~Fusion de la PR #268 dans `main`~~ : faite le 10/12 avec l'accord de l'OWNER.
2. **Identifiant de base Supabase sur le VPS**, une seule fois : chaîne de connexion PostgreSQL du projet dans
   `/home/opc/fwu-data/.supabase-db-url` (mode 600). Sans lui, `/maj lancer` s'arrête proprement avant tout
   changement dès qu'une version apporte une migration. Celle du 10/12 en apporte une.
3. Facultatif : webhook d'alerte (`fwu-data/.alerte-webhook`), destination rclone et clé de chiffrement des sauvegardes (`docs/SAUVEGARDES.md`). Sans webhook, la surveillance n'est pas planifiée ; sans destination rclone, la sauvegarde reste locale.
4. Décisions produit encore ouvertes (aucune règle inventée) : questions 1, 4, 6, 7 et 8 de `FWU_SESSION_HANDOFF.md`.
