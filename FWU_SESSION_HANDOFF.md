# FWU — passation de session

Dernière synchronisation : 05/12/2026, après la fusion de la PR #224.
Dépôt : `herolfriendss/fwu-bot` · branche de référence : `main`
Dernier HEAD vérifié : `d0a7628efe27236abb86a684dc02496e6aecd0cc`
Suivi central : `FWU_V3_V4_MASTER_TRACKER.md` · décisions : `DECISIONS.md` (jusqu’à la n° 125).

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

