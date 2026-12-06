# FWU — passation de session

Dernière synchronisation : 06/12/2026 ~01:00 (Paris).
Dépôt : `herolfriendss/fwu-bot` · branche de référence : `main`
Dernier HEAD vérifié : `9447408` (PR #241), CI verte (quality gates, CodeQL, audit npm).
Programme : `docs/FWU_MASTER_PLAN.md` · backlog : `docs/FWU_MASTER_BACKLOG.md` · ordre : `docs/FWU_EXECUTION_ROADMAP.md`
Suivi opérationnel : `FWU_V3_V4_MASTER_TRACKER.md` · décisions : `DECISIONS.md` (jusqu'à la n° 126 sur `main`, 127 dans la PR #242).

## Session du 06/12 (nuit)

**Travaux effectués**

| Branche / PR | Contenu | État |
|---|---|---|
| `claude/hotfix-mute-vocal` · PR #242 | Mute au clic droit annulé : cause identifiée (quota « tempmute » refusé → SUCK ME rétablit le micro ; palier illisible lu comme « aucun »), contrôle hiérarchique central, démute contrôlé, bypass OWNER, MP d'explication. Décision 127. | CI 3/3 verte, **non fusionnée** |
| `claude/fwu-master-plan-2026-12-06` · PR #243 (documentation) | 6 documents du programme consolidé, bannières « historique » sur les anciens plans, rapport final corrigé (rotation de secrets caduque), ce handoff | ouverte, non fusionnée |

**Fichiers modifiés (documentation)** : `docs/FWU_MASTER_PLAN.md`, `docs/FWU_MASTER_BACKLOG.md`,
`docs/FWU_AGENT_ARCHITECTURE.md`, `docs/FWU_SAAS_ARCHITECTURE.md`, `docs/FWU_SECURITY_TARGET.md`,
`docs/FWU_EXECUTION_ROADMAP.md`, `FWU_SESSION_HANDOFF.md`, `FWU_RAPPORT_FINAL.md`, `docs/archives/README.md`,
bannières dans `docs/FWU_ULTIMATE_MASTER_PLAN.md`, `docs/ECOSYSTEME_FWU_V2_MASTER_PLAN.md`,
`docs/FWU_ULTIMATE_BACKLOG.md`, `docs/FEUILLE_DE_ROUTE.md`.

**Tests exécutés (Node 22 local, sans PostgreSQL)** sur `main` 9447408 : bot 1761 réussis / 0 échec / 36 ignorés (PG) ;
Vitest 372/372 ; tsc OK ; ESLint 0. Sur la PR #242 : bot 1773 / 0 échec / 36 ignorés, smoke et audit des réponses
0 anomalie, CI GitHub complète verte (avec PostgreSQL).

**Problèmes découverts**

1. **`main` non protégée** : le ruleset « fwu » est actif mais sa cible (`ref_name.include`) est vide ;
   `GET /repos/herolfriendss/fwu-bot/rules/branches/main` renvoie 0 règle. Contredit la décision 120.
   Correction OWNER : Settings → Rules → « fwu » → Target branches → *Include default branch*.
2. Documents contradictoires : stratégie monobot (remplacée par la décision 72), rotation de secrets « à faire »
   (caduque, décision 120), handoff figé sur `d0a7628` — corrigés dans la PR de documentation.
3. Bouclier 0 % vs OWNER : un mute de l'OWNER sur un membre 0 % est rétabli (règle AGENTS.md) → 🔒 décision OWNER.
4. Environnement local : `engines` exige Node ≥ 24 ; sans PostgreSQL 36 tests bot sont ignorés.

**PR ouvertes de cette session (aucune fusionnée)** : #242 mute vocal · #243 documentation · #244 P0-13 préflight
tests · #245 P1-01 registre d'état · #246 P1-06 score de sécurité. #242 et #246 régénèrent toutes deux
`public/downloads/bot-oracle.zip` : fusionner l'une, puis relancer `python3 scripts/package-bot.py` sur l'autre.

**Prochaine tâche exacte (agent)** : **P1-03** — test d'architecture : tout module de `bot/features/` qui exécute une
action sur un membre passe par `core-permissions.decide()` ou `openModerationGate` (liste blanche des modules
historiques figée). Puis P2-03 (file d'approbation AUTHORITY), P2-01 (vue COMMAND affichant `getFleetRegistry` et le
score), P1-04/P1-05. Côté OWNER : P0-01, fusions, `/maj`, `/quota palier`, scripts VPS.

**Reprendre sans refaire l'analyse** : lire ce bloc, puis le backlog (colonne État) ; vérifier seulement
`git log -5 origin/main`, la liste des PR ouvertes et `rules/branches/main`. Ne pas relire les anciens plans.

## Session du 05/12 après-midi (branche `claude/fwu-pg-roles-logs-v2`, empilée sur la PR #225)

- PR #225 : CI 8/8 verte, mergeable « clean », diff documentaire conforme ; non fusionnée (consigne OWNER).
- Base `main` revérifiée : bot 1734/1734, smoke, audits, Vitest 370, tsc, eslint, Python 23.
- Phase 3 faite côté code (décision 107) : `bot/shared/privileges.js`, `bot/scripts/pg-privileges.mjs`,
  `deploy/oracle/install-profile-db-roles.sh`, tests `bot/shared/privileges.test.js` (9).
- Musique (capture OWNER, décision 108) : `bot/music/music-resolver.js`, `scripts/installation/fwu-auto-update.sh`.
- Ajouts OWNER du 05/12 : `/wl` (109), radio 24/7 `/radio playlist` (110), preuves WET en fichier (111), alerte d'abus des outils 6+ (112).
- LOGS V2 (113) et sorties de sanction (114) fusionnés (#227, #228). TypeScript 7 (#159) testé : bloqué par typescript-eslint.
- **Rapport final : `FWU_RAPPORT_FINAL.md`** (matrice des 11 applications, livré, bloqué et pourquoi, essais Discord).
- Audit point par point de la mission : `docs/AUDIT_MISSION_2026-12-05.md` (manques classés : SECURITY SCORE, factures/faillites, équipes/résultats EVENT, planificateur de sanctions, réservations/groupes vocaux, console modifiable, Invest +).

## État des dernières PR fusionnées

Les PR #214 à #224 sont fusionnées dans `main`.

| PR | Résultat |
|---|---|
| #214 | Identité graphique des 11 bots, logos et import idempotent des emojis |
| #215 | Correction du conflit DOG et intégration des tests Python à `verify-all.sh` |
| #216 | Quotas configurables pour les outils 6+ via le moteur existant |
| #217 | Pause du budget de connexions Discord visible dans la console |
| #218 | 264 emojis et thème de réponses centralisé |
| #219 | Correction du « réfléchit… » infini avec filtre d'interactions et watchdog finalisé |
| #220 | Matrice de complétude des 11 bots, archivage des documents obsolètes et revue technique |
| #221 | HELP CENTER : questions privées à l’assistant et option de salon en lecture seule |
| #222 | Test de restauration de bout en bout SQLite/PostgreSQL ; procédure corrigée |
| #223 | GROWTH SCOUT : fiche d’annuaire préparée et validée par l’OWNER, aucune publication ni prospection automatique |
| #224 | Passe qualité : les 54 commandes jusque-là non testées répondent correctement |

## Dernière validation automatisée connue

La PR #224 rapporte, après démarrage de PostgreSQL local, le succès de `scripts/verify-all.sh` :
- Bot : 1734/1734 tests.
- Smoke tests, audits des commandes et des réponses : réussis, 0 constat.
- Vitest : 370/370.
- TypeScript : réussi.
- ESLint : réussi.
- Python : 23 tests.

Le premier lancement avait échoué uniquement parce que PostgreSQL local était arrêté ; le lancement complet après redémarrage a réussi. Les résultats sont ceux de la CI et de la session de travail de la PR, pas une exécution actuelle dans l’environnement de cette passation.

## Priorités encore ouvertes

Les dernières informations consolidées sont dans `FWU_V3_V4_MASTER_TRACKER.md`. Les principales validations OWNER recensées sont :

1. **PostgreSQL GUARD / LE FISC** : valider la matrice de privilèges et les scripts SQL, créer les rôles/credentials dédiés hors dépôt, puis configurer les variables privées sur le VPS. Ne pas appliquer de modification en production sans validation explicite.
2. **EVENT** : installer l’application sur le serveur Discord principal via le parcours officiel d’invitation/consentement.
3. **LOGS V2** : créer l’application Discord du bot installateur dédié. Le serveur de logs existant doit être conservé ; ne pas créer un second serveur.
4. **Quotas 6+** : définir les valeurs basses souhaitées avec `/quota action`. Aucune limite numérique n’est imposée par le code.
5. **Secrets** : planifier la rotation des secrets qui ont été exposés dans l’historique, sans jamais demander, afficher ou committer leurs valeurs.
6. **TypeScript 7** : PR #159 toujours à évaluer séparément ; ne pas fusionner une mise à jour majeure sans validation complète.

## Recette réelle encore nécessaire

- Sur Discord, tester le bouton « Poser une question » du HELP CENTER et le mode `lecture_seule` de `/aide-publier`.
- Sur Discord, vérifier le correctif de l’interaction bloquée dans le serveur de logs après `/maj`.
- Tester GROWTH SCOUT : brouillon, validation OWNER et règles des annuaires. La soumission reste manuelle par l’OWNER.
- Vérifier les états runtime actuels des 11 applications ; ne pas déduire « opérationnel » du seul fait qu’un profil existe dans le catalogue.
- Exécuter un cycle de sauvegarde/restauration dans l’environnement de production uniquement selon la procédure documentée et avec fenêtre/validation appropriée.

## Règles de reprise

- Lire `AGENTS.md`, `DECISIONS.md` et `FWU_V3_V4_MASTER_TRACKER.md` avant tout nouveau chantier.
- Les 11 profils sont définis dans `src/lib/bot-profiles.ts`. Un profil enregistré, une application créée, une application installée sur un serveur, une Gateway connectée et un service opérationnel sont cinq états distincts.
- Travailler une tâche à la fois, sur une branche dédiée, avec changements atomiques et PR.
- Ne pas réécrire l’historique Git, ne pas pousser directement sur `main`, ne pas inclure de secrets.
- Ne pas toucher au VPS, à Supabase de production, aux permissions Discord, aux invitations d’applications ni aux secrets sans la validation OWNER requise.
- Exécuter les tests ciblés puis `scripts/verify-all.sh` lorsque l’environnement PostgreSQL de test est disponible.
- Ne fusionner qu’après CI verte et vérification du diff ; ne pas fusionner automatiquement la PR #159.

