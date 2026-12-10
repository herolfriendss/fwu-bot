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
| T5 | Fonctionnalités : état réel et manques (vocal privé, studio de rôles, FISC, Invest +, EVENT, quotas, IA) | Terminé (reste bloqué OWNER) | Faits : musique (choix, favoris, playlists, erreurs : B-18), image du rôle perso (136), quotas et simulateur (137, 142), relais IA et effacement de mémoire (146), demande d'accès `/pv` en salle d'attente. **Bloqués, aucune règle inventée** : `/pv` mode détection-déconnexion et co-hôtes (Q4), modèles et expiration des rôles perso (Q6), LE FISC factures et faillites, EVENT équipes et calendrier (Q8), Invest + abonnements ou investissements (B-22), familles de commandes (Q7). |
| T6 | Console et site : accès, autorisations serveur, synchronisation, santé | Terminé | Décision 151 : test d'accès de toutes les fonctions serveur et routes API, vérifié par mutation. Existant : OAuth réservé à l'OWNER, `/statut` (quotas 137, sanctions 141, registre d'état 138), console AUTHORITY. Reste facultatif (B-25) : reprendre quotas et sanctions dans `/console/`, déjà visibles sur `/statut`. Vitest 407/407, tsc OK. |
| T7 | Base : RLS, droits, sauvegarde et restauration | Terminé | Décision 152. Supabase lu en lecture seule : 13 tables, RLS partout, 0 alerte. Test RLS des migrations. Sauvegarde vérifiée lancée par `/maj` avant toute modification. Bot 1937/1937, scripts Python 7/7. |
| T8 | Infrastructure : PM2, journaux, surveillance, sauvegardes chiffrées, alertes | Terminé | Décision 153 : `/maj` planifie la sauvegarde et la surveillance (idempotent). Existant vérifié : PM2, `pm2-logrotate`, alertes disque, mémoire et charge, sauvegarde chiffrée hors du VPS, yt-dlp vérifié par SHA-256. Configuration propre au VPS, non vérifiable ici : webhook d'alerte, destination rclone, clé de chiffrement (`docs/SAUVEGARDES.md`). |
| T9 | Vérification complète : bot, smoke, Vitest, tsc, `eslint .`, scripts d'audit | À faire | — |
| T10 | Mise en `main` de la version validée (PR #268) | Bloqué (OWNER) | Fusion interdite sans validation ; déclenche aussi Render et Lovable. |

## Interventions externes identifiées

1. **Fusion de la PR #268 dans `main`** : accord de l'OWNER. `/maj lancer` n'installe que `main` ou une version publiée.
2. **Identifiant de base Supabase sur le VPS**, une seule fois : chaîne de connexion PostgreSQL du projet dans
   `/home/opc/fwu-data/.supabase-db-url` (mode 600). Sans lui, `/maj lancer` s'arrête proprement avant tout
   changement dès qu'une version apporte une migration. Celle du 10/12 en apporte une.
