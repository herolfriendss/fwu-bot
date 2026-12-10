# FWU V3/V4 UNIFIED — suivi central

> **Document historique (10/12/2026).** Ne sert plus à ordonnancer le travail : références actuelles `docs/FWU_BACKLOG.md`, `docs/FWU_EXECUTION_ROADMAP.md`, `FWU_SESSION_HANDOFF.md` et `DECISIONS.md` (prioritaire en cas de contradiction). Conservé tel quel pour l'historique.

Mission OWNER du 05/12/2026 (unification V3/V4, industrialisation, GROWTH SCOUT, LOGS V2).
Dernière synchronisation documentaire : après la fusion de la PR #224 sur `main` (`d0a7628`).
Ce fichier remplace les suivis comme point d'entrée ; les détails historiques restent dans
`docs/FWU_EXECUTION_TRACKER.md`, `docs/V2_PROGRESS.md`, `docs/V2_COMPLETUDE.md` (générée) et
`DECISIONS.md` (source des décisions, prioritaire en cas de contradiction).

Légende : ✅ fait et vérifié · 🟡 en cours · ⏳ à faire · 🔒 validation OWNER requise · 🧪 staging/manuel requis.

## Phase 0 — inventaire (05/12, vérifié)

### État réel des 11 applications (source : `bot_runtime_status`, 05/12 08:28 UTC)

| Application | Processus | Connectée à Discord | Serveurs | Remarque |
|---|---|---|---|---|
| Bot principal (prime) | ✅ | ✅ | 1 (fwu) | base partagée OK |
| GUARD | ✅ | ✅ | 1 | 🔒 `SHARED_DATABASE_URL_GUARD` absente : quotas/paliers centraux indisponibles → modération gardée refusée (« base injoignable ») |
| FDPDLAVOC | ✅ | ✅ | 1 | |
| SUCK ME | ✅ | ✅ | 1 | |
| LE FISC | ✅ | ✅ | 1 | 🔒 `SHARED_DATABASE_URL_FISC` absente (même effet pour ses actions gardées) |
| Invest + | ✅ | ✅ | 1 | |
| SOCIAL | ✅ | ✅ | 1 | |
| EVENT | ✅ | ✅ | **0** | 🔒 installée nulle part : l'inviter sur « fwu » (lien via `~/liens.mjs`) |
| DISPATCH | ✅ | ✅ | 1 | |
| ARCADE | ✅ | ✅ | 1 | relancée le 05/12 |
| AUTHORITY | ✅ | ✅ | 1 | |

Aucune application n'est encore sur le serveur de logs (Phase 6).

### Qualité (exécuté le 05/12)

| Commande | Résultat |
|---|---|
| `npm --prefix bot test` (PostgreSQL 16 local) | ✅ 1734/1734 (validation PR #224) |
| `npm --prefix bot run smoke` | ✅ (validation PR #224) |
| Audits des commandes et des réponses | ✅ 0 constat (validation PR #224) |
| `npx vitest run` | ✅ 370/370 (validation PR #224) |
| `npx tsc --noEmit` | ✅ (validation PR #224) |
| `npx eslint .` | ✅ (validation PR #224) |
| `python3 -m unittest discover -s scripts -p "test_*.py"` | ✅ 23 (validation PR #224) |

Note : le premier `verify-all.sh` de la PR #224 a échoué parce que PostgreSQL local était arrêté ; après son redémarrage, la suite complète a réussi.

### PR et branches

- Ouverte : #159 Dependabot TypeScript 5.9 → 7.0 (majeure, non fusionnée : à tester séparément).
- Dernier HEAD vérifié de `main` : `d0a7628efe27236abb86a684dc02496e6aecd0cc` (fusion PR #224). Les prochains changements doivent repartir de `main` sur une branche dédiée et passer par une PR avec CI verte.

### Problèmes prioritaires identifiés

| # | Prio | Problème | État |
|---|---|---|---|
| P0-1 | P0 | DOG : « modifié ailleurs » à la 1re modification du nombre de laisses (site **et** `/setup`) | ✅ cause trouvée et corrigée (voir T1) |
| P0-2 | P0 | GUARD et LE FISC sans identifiant SQL dédié : quotas, paliers et sanctions centrales refusés | ✅ code + tests (décision 107 : matrice `bot/shared/privileges.js`, refus 42501 prouvés sur PostgreSQL 16, script VPS testé de bout en bout en local) · 🔒 exécution OWNER : `sudo bash deploy/oracle/install-profile-db-roles.sh` puis `/maj` |
| P0-4 | P0 | Musique FDPDLAVOC : recherche OK mais « Impossible de récupérer ce morceau » (capture OWNER 05/12 14:02) | ✅ code + tests (décision 108 : yt-dlp autonome vérifié SHA-256 via `/maj`, `--js-runtimes node`, causes d'échec lisibles) · 🧪 rejouer `/music player recherche` après `/maj` |
| P0-3 | P0 | EVENT installée sur aucun serveur | 🔒 action OWNER (invitation) |
| P0-5 | P0 | WHITELIST : une seule commande, temporaire, stream (demande OWNER 05/12) | ✅ code + tests (décision 109 : `/wl add|temp|remove|list`) · 🧪 essayer sur Discord après `/maj` |
| P0-6 | P0 | WET : lien HTTPS imposé, pas d'envoi de fichier (OWNER 05/12) | ✅ code + tests (décision 111 : `fichier`, texte libre) |
| P0-7 | P0 | Outils 6+ illimités et invisibles sans `/quota action` | ✅ code + tests (décision 112 : usages notés, alerte de rafale aux SYS+) · 🔒 valeurs de limite à choisir par l'OWNER |
| P1-0 | P1 | Radio PND 24/7 sur playlist (demande OWNER 05/12) | ✅ code + tests (décision 110 : `/radio playlist`) · 🧪 essayer après `/maj` |
| P1-1 | P1 | `docs/V2_COMPLETUDE.md` ne couvre que 6 bots sur 11 | ✅ régénérée (11 profils) |
| P1-2 | P1 | Documents anciens et contradictoires (PND_V5_*, REPRISE, PROMPT_REPRISE_CHATGPT…) | ✅ 10 documents archivés, index `docs/archives/README.md` |
| P1-3 | P1 | `scripts/verify-all.sh` sans tests Python et résumé bot illisible | ✅ complété (T2) |
| P1-4 | P1 | Redémarrages répétés (`/maj`, `pm2 restart all`) déclenchent la pause de budget de connexions : bots « qui ne répondent pas » | ✅ pause affichée sur la page d'état (T4) |

## Plan par tâches (ordre d'exécution)

| T | Phase | Tâche | État | Fichiers / preuve |
|---|---|---|---|---|
| T1 | 1 | Correctif conflit DOG (section absente = `null`, côté site et bot-sync) | ✅ code + tests | `src/lib/bot-settings.ts`, `src/components/useSectionSettings.ts`, `src/test/bot-settings-sections.test.ts` (2 tests) |
| T2 | 2 | QUALITY ENGINE : `scripts/verify-all.sh` complété (tests Python, résumé du nombre de tests bot) | ✅ | `scripts/verify-all.sh` |
| T3 | 1 | Quotas : rôle 6+ = rôle SYS+ ; limites par action (WAKEUP, DOG, WAOUF, LOCKNAME) réglables par rôle / membre / serveur depuis Discord (`/quota action`) | ✅ code + tests / 🧪 staging · 🔒 valeurs à fixer par l'OWNER | `bot/shared/action-quotas.js` (+5 tests dont concurrence), migration `006_action_quotas.sql`, décision 99. Tout nouvel outil 6+ doit réutiliser `runWithActionQuota`. Les décisions 104 écartent les commandes distinctes SUMMON et VOICE CONTROL pour éviter les doublons. |
| T4 | 2 | Pause de connexion visible sur la page d'état de la console (événements `gateway_wait_restarts` / `gateway_wait_reserve`) ; `/status` inchangé (règle : aucun événement de surveillance montré aux membres) | ✅ | `bot/index.js`, `src/lib/bot-status.ts` |
| T14 | 2 | Interactions bloquées sur « réfléchit… » dans le serveur de logs (watchdog non désarmé après un `return` silencieux) | ✅ code + tests / 🧪 à revérifier sur Discord après `/maj` | `bot/interaction-gate.js`, `bot/interaction-watchdog.js`, décision 101 |
| T5 | 0/2 | Matrice de complétude sur 11 bots + archivage des documents obsolètes | ✅ | `docs/V2_COMPLETUDE.md`, `docs/archives/README.md` |
| T6 | 3 | HELP CENTER (salon lecture seule, parcours interactif, IA bornée à FWU KNOWLEDGE) | ✅ code + tests / 🧪 à essayer sur Discord | `/aide-publier salon lecture_seule:oui` ; bouton « Poser une question » (`bot/help-assistant.js`), décision 102 |
| T7 | 3 | STAFF CENTER (dossiers, statuts, affectations) | ✅ déjà en place (vérifié le 05/12) | `/staff centre` (`bot/staff-command-center.js`), dossiers d'intervention avec statuts ouvert/en cours/à valider/clos et affectation (`bot/staff-interventions.js`), missions et réunions (`bot/staff-missions.js`), tickets « Prendre en charge » et `/ticket assign` ; tests existants |
| T8 | 3 | Rôle 6+ (WAKEUP V2, VOICE CONTROL, MOVE, SUMMON…) avec quotas bas | ✅ décision 104 | SUMMON/MOVE = `mv`, VOICE CONTROL = `/voice`, `/pv`, `/unpv` ; outils 6+ (WAKEUP, DOG, WAOUF, LOCKNAME) limités par `/quota action` |
| T9 | 4 | Refonte par application (une à la fois) | ✅ passe qualité (décision 106) | 54 commandes jusque-là sans test, lancées par un membre ordinaire : une réponse complète chacune (`bot/command-lifecycle.test.js`) ; une refonte fonctionnelle d'un bot reste à décrire par l'OWNER |
| T10 | 5 | GROWTH SCOUT (annuaires autorisés, validation avant publication, aucun MP non sollicité) | ✅ code + tests / 🧪 à essayer | `/agents fiche`, `/agents fiche-valider` (OWNER), `/agents annuaires` ; `bot/growth-scout.js`, décision 105 |
| T11 | 6 | LOGS V2 : bot installateur dédié, ~20 salons / 6 catégories, file locale si Discord indisponible | ✅ code + tests (décision 113) · 🔒 exécution OWNER sur le VPS (`docs/LOGS_V2.md`) | `bot/logs-installer.js`, `bot/scripts/logs-installer.mjs`, `bot/logs-installer.test.js` |
| T12 | 2 | DISASTER RECOVERY : test de restauration réel | ✅ automatisé | `scripts/test_backup_restore.py` (vraie sauvegarde → restauration documentée → données identiques) ; doc corrigée (`--if-exists`), décision 103 |
| T13 | 2 | SECURITY : rotation des secrets exposés dans l'historique, RLS/grants | ✅ historique vérifié le 05/12 : aucun secret réel dans les 1 152 commits de `main` (seulement des valeurs « À REMPLACER » et une fausse clé de test), donc **aucune rotation nécessaire** ; grants PostgreSQL faits (décision 107) | `docs/AUDIT_MISSION_2026-12-05.md` |

## Revue stabilité / sécurité / optimisation (05/12, exécutée)

| Contrôle | Résultat |
|---|---|
| `npm audit --omit=dev` (racine, `bot/`) | 0 vulnérabilité |
| Supabase `get_advisors` sécurité | 0 alerte |
| Supabase `get_advisors` performance | 3 index jamais utilisés (INFO, gardés : tâches de rétention) |
| Routes `src/routes/api/public/*` | authentification par profil ou signature Ed25519, corps bornés (413), 401/403 corrects |
| `/maj` | déjà séquentiel ; bot dont le paquet est inchangé et en ligne non redémarré (`fwu-maj-un-bot.sh`) |
| eslint | 0 problème (6 avertissements shadcn traités) |
| `bot-oracle.zip` | 1,8 Mo, rien à réduire |

## Validations OWNER en attente

1. Rôles SQL dédiés GUARD / LE FISC : `sudo bash deploy/oracle/install-profile-db-roles.sh` sur le VPS puis `/maj` (P0-2, tout est prêt).
2. Inviter EVENT sur le serveur principal (P0-3).
3. LOGS V2 : application créée ; lancer l'installateur sur le VPS (`docs/LOGS_V2.md`).
4. TypeScript 7 (#159) : à tester avant fusion.
