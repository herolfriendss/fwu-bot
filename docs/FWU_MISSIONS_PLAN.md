# FWU : plan des missions et journal (cahier des charges §11 à §38)

Source de vérité pour **l'ordre des missions et leur état**. Les décisions restent dans `DECISIONS.md`, l'état par chantier dans `docs/FWU_FINALIZATION_TRACKER.md`, la reprise dans `FWU_SESSION_HANDOFF.md`.

Règle d'état (§32) : une fonctionnalité codée et testée localement n'est **pas** « opérationnelle en production ». Elle l'est seulement après fusion, recette staging et déploiement autorisé par l'OWNER.

## Journal des missions

| # | Date | Mission | Statut réel | Fichiers | Tests | Commit / PR |
|---|---|---|---|---|---|---|
| M1 | 10/12 | Audit de reprise, simulation de fusion #270 → `bun.lock` → #269 (§38, points 1 à 7) | Terminé | `docs/FWU_AUDIT_FINALISATION_2026-12-10.md` §11 | Simulation sans conflit, 0 écart de versions | #269 |
| M2 | 10/12 | Factures : expiration à 7 jours, refus d'acceptation en faillite (décisions 1 et 2) | Développé, non testé staging | `bot/features/fisc-invoices.js`, `routers/ready-tasks.js` | 33 tests FISC + migration | #269 |
| M3 | 10/12 | Palmarès EVENT distinct dans `/saison cloturer` (décision 3) | Développé, non testé staging | `bot/features/clans.js`, `clans-commands.js`, `src/lib/slash-commands.ts` | 1 test ajouté, 29/29 dans le fichier | #269 |
| M4 | 10/12 | Retrait de `/pndevent` après 30 jours de service réel (décision 4) | Développé, non testé staging. Le compte à rebours démarre au premier lancement en production | `bot/features/pndevent-retirement.js`, `organization-commands.js` | 3 tests | #269 |
| M5 | 10/12 | Comparaison `agents-superviseur-observateur` / CORE (décision 5) | Terminé (abandon documenté, 3 idées gardées) | Rapport §12 | — | #269 |
| M6 | 10/12 | Liste de nettoyage des branches (décision 6), reprise du motif de sanction | Préparé, **rien n'est supprimé** | `docs/BRANCHES_NETTOYAGE_2026-12-10.md`, `bot/trust.js` | 1 test | #269 |
| M7 | 10/12 | Audit /pv, `/access all` et protection vocale (§11, ordre 3 et 4) | Développé, non testé staging | `bot/voice-access-requests.js`, `private-voice-access.js`, `voice-commands.js`, `voice-move.js`, `voice-v2.js` | 12 tests ajoutés (`voice-pv-audit`, `private-voice-access`, `voice-accessall-undo`) | Décision 167, PR dédiée |
| M8 | 10/12 | Hiérarchie (§13) : balayage des commandes qui visent un membre, `=undo` de masse (§11, conflits entre modérateurs) | Développé, non testé staging | `bot/hierarchy-guard.js`, `bot/voice-mass.js` | 2 tests ajoutés | Décision 168, PR #272 |

## Missions suivantes (ordre proposé)

Chaque mission suit la méthode du §37 : existant, dépendances, résultat attendu, risques, code, tests, vérifications, documentation, PR, compte rendu. La colonne « Point de départ » ne cite que ce qui est vérifié dans le dépôt. « À auditer » signifie qu'aucun audit récent n'en établit l'état.

| Ordre | Mission (§) | Point de départ vérifié | Résultat attendu | Accord OWNER nécessaire |
|---|---|---|---|---|
| 1 | Fusion progressive #270 → #271 → #269 (§38) | Simulation M1 | `main` à jour | **Oui, à chaque fusion** |
| 2 | Staging (§35) | `RECETTE_STAGING.md`, `docs/recettes/*.md` | Serveur, base et variables de test distincts ; procédure par bot et pour le site | Oui : création d'une application Discord de test |
| 3 | Vocaux `/pv` et `/access all` (§11) | Décision 155. Tests `pv-accessall-separation`, `private-voice-*`, `voice-pv-hierarchy` | Audit point par point de la liste du §11 : transfert de propriété, plafond de 5 co-hôtes, nettoyage des demandes expirées, restauration après redémarrage | Seulement si une règle change |
| 4 | Protection vocale (§11) | `tier0-shield`, `hierarchy-guard`, anti-move SUCK ME | Matrice mute/deafen/move/déconnexion par rang, conflits entre modérateurs, quotas | Non (audit) |
| 5 | Hiérarchie et moteur de permissions (§13) | `security-invariants.test.js`, `role-grant-guard`, `/quota simuler`, `docs/FWU_PERMISSIONS_MATRIX.md` | Capacités indépendantes, tracées, mêmes refus partout ; matrice mise à jour | Oui pour toute capacité nouvelle |
| 6 | Studio de rôles (§12) | Décision 156 | Limites réelles de Discord (icônes, GIF, niveaux de boost) vérifiées sur staging ; validation des fichiers | Non |
| 7 | LE FISC et EVENT, recette (§18, §19) | Décisions 159 à 166, `docs/recettes/fisc-event.md` | Recette staging complète | Non, sauf règle économique |
| 8 | GUARD (§20) | Simulateur de permissions (142) | Mode simulation avant application, pour chaque action critique | Oui si le comportement par défaut change |
| 9 | CORE et inter-bots (§14), Logs Hub (§26) | `core-queue`, `core-audit`, `shared/`, décisions 144 et 145 | Matrice des communications ; idempotence, retry et contrats versionnés vérifiés ; isolation par serveur | Non |
| 10 | DISPATCH et AUTHORITY (§17) | AUTHORITY porte les dérogations (132) | Double validation, plafond « jamais plus que le validateur », anomalies | Oui (sensible) |
| 11 | Musique et radio (§15) | Recette `musique-radio-discord.md`, B-18 | `/play`, radio, flux morts, FFmpeg orphelins | Non |
| 12 | PRIME, IA et agents (§21, §22) | `help-assistant`, relais IA (146), agents CORE | Budget de jetons, validation humaine, relecture critique (idées M5) | Oui pour toute donnée nouvelle envoyée à l'IA |
| 13 | Audit des onze bots (§16) | `docs/FWU_BOT_FLEET_MATRIX.md`, `src/lib/bot-profiles.ts` | État individuel, chevauchements, architecture cible | Oui avant toute suppression |
| 14 | Console (§23), SENTINEL (§24), FLOW (§25) | Décisions 141, 151, 153 ; `docs/CONSOLE.md`, `docs/SURVEILLANCE.md` | Actions serveur réelles, sans faux succès ; alertes graduées ; moteur de workflows | Oui pour une action nouvelle |
| 15 | Infrastructure (§27) | `deploy/oracle/security-audit.sh`, `docs/SAUVEGARDES.md` | Audit en lecture seule du VPS | **Oui : accès au VPS** |
| 16 | Dette technique (§31), documentation (§32), identité visuelle (§33) | — (à auditer) | Inventaire, sans suppression non justifiée | Oui pour une suppression importante |
| 17 | Croissance (§28), SaaS (§29) | `docs/FWU_SAAS_ARCHITECTURE.md` | Études seulement | Oui |
| 18 | Livrables §36 | Voir ci-dessous | Dossier de synthèse | — |

## Livrables du §36 : correspondance avec l'existant

| Livrable | Document existant | État |
|---|---|---|
| 1, 2. Audit technique et sécurité | `docs/FWU_AUDIT_FINALISATION_2026-12-10.md`, `docs/FWU_AUDIT_2026-12-10.md`, `docs/SECURITY_AUDIT_2026-11-29.md` | À consolider (mission 18) |
| 3, 13. État des bots, onze bots | `docs/FWU_BOT_FLEET_MATRIX.md` | À vérifier (mission 13) |
| 4. Commandes | `docs/COMMANDES.md` (généré), `docs/FWU_COMMANDS_CATALOG.md` | À jour pour `docs/COMMANDES.md` |
| 5. Matrice des permissions | `docs/FWU_PERMISSIONS_MATRIX.md` | À vérifier (mission 5) |
| 6. Communications inter-bots | — | À créer (mission 9) |
| 7. Site et console | `docs/CONSOLE.md` | À vérifier (mission 14) |
| 8. Base de données | Décision 152, `docs/FWU_BASE_PARTAGEE.md` | À vérifier |
| 9 à 11. Tests, bugs corrigés, bugs restants | `DECISIONS.md`, rapports d'audit | À consolider |
| 13, 14. Branches et PR | `docs/BRANCHES_NETTOYAGE_2026-12-10.md`, rapport §2 | À jour au 10/12 |
| 15. Migrations | Rapport §3 (SQLite additives), `supabase/migrations/` | À jour au 10/12 |
| 16 à 18. Déploiement, retour arrière, exploitation | `MISE_EN_PRODUCTION.md`, `docs/VERSIONS_ET_MAJ.md`, `docs/FWU_OPERATIONS_RUNBOOK.md` | À vérifier |
| 19. Feuille de route | `docs/FWU_EXECUTION_ROADMAP.md` et ce plan | À réconcilier (mission 16) |
| 20. Passation | `FWU_SESSION_HANDOFF.md` | À jour au 10/12 |
