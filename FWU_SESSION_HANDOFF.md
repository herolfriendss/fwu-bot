# FWU — passation de session

Dernière mise à jour : 2026-12-05 (mission FWU V3/V4 UNIFIED, Phase 0 terminée).
Suivi complet : `FWU_V3_V4_MASTER_TRACKER.md`.

## Dernière tâche terminée

- T1 : conflit « modifié ailleurs » à la première modification du nombre de DOG.
  Cause réelle : une section jamais enregistrée (`dog`, `wakeup`) vaut `undefined` ; côté site,
  `undefined` disparaît à la sérialisation et le serveur prenait l'absence de valeur de départ pour
  une modification concurrente ; côté `/setup`, le bot envoyait `null` et le serveur comparait à
  `undefined`. Correctif : `null` = « section absente » dans `sectionConflicts` et `applyModuleChanges`.
- T2 : `scripts/verify-all.sh` exécute aussi les tests Python et affiche le nombre de tests bot.

## Tests exécutés (05/12)

`npm --prefix bot test` 1641/1641 · smoke OK · `npx vitest run` 370/370 avant correctif, test ciblé
10/10 après · `npx tsc --noEmit` OK · `npx eslint .` 0 erreur (6 avertissements) · Python 21 OK.

## Blocages (validation OWNER)

1. GUARD et LE FISC n'ont pas `SHARED_DATABASE_URL_<PROFIL>` : leurs actions gardées par les
   quotas centraux sont refusées. Rôles SQL dédiés à créer (procédure
   `docs/POSTGRESQL_CREDENTIAL_MIGRATION.md`), puis variables dans leur `.env` sur le VPS.
2. EVENT n'est installée sur aucun serveur.
3. Bot installateur LOGS V2 : application Discord dédiée à créer.

## Ajout du 05/12 (suite)

- T3 : quotas par action pour le rôle 6+ (= rôle SYS+ `1572780577696915556`) : `/quota action`, `bot/shared/action-quotas.js`, migration 006 (appliquée par le bot principal au démarrage sur le VPS après `/maj`).

- T4 : pause de connexion visible sur la page d'état (`gateway_wait_*`).

## Prochaine action précise

T6 HELP CENTER : partir de l'existant (`/aide`, guide, `bot/knowledge*`, `/aide-publier`) ; panneau publié dans un salon en lecture seule, catégories interactives, réponses IA bornées à la base de connaissances et aux permissions du membre.
