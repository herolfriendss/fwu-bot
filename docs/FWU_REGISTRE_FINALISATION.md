# FWU V2 — registre central de finalisation

Mission « Finalisation intégrale FWU » (11/12/2026), mission 01. Ce registre est **la** matrice de suivi : chaque
fonctionnalité du cahier des charges y figure une fois, avec sa preuve. Il complète, sans les remplacer,
`docs/FWU_FINALIZATION_TRACKER.md` (historique des tâches T1–T10), `docs/FWU_BACKLOG.md` (priorités B-xx) et
`DECISIONS.md` (décisions 1–173).

## Règles de lecture

Statuts : **NON COMMENCÉE** · **EN COURS** · **DÉVELOPPÉE** (code présent, tests partiels) · **TESTÉE AUTOMATIQUEMENT**
(tests du dépôt verts) · **VALIDÉE EN STAGING** · **DÉPLOYÉE** · **BLOQUÉE** (décision ou accès OWNER).

Colonnes « Validée staging » et « Déployée » : **rien n'a été constaté depuis cette session** (pas d'accès au VPS, ni à
un serveur Discord de recette, ni à Render : hôte refusé par le réseau). « main » signifie « fusionné dans `main`, donc
installé par le prochain `/maj lancer` réussi » ; ce n'est pas une preuve d'exécution en production. Dernier état
connu du VPS (11/12) : `/maj lancer` arrêté avant changement, en attente du fichier témoin de la migration
`202612110001_bot_admin_snapshots` (migration appliquée sur Supabase par le connecteur, accord OWNER).

Preuves automatiques au commit `32d19b4` (branche `claude/zealous-knuth-i0c39p`) : suite bot 2069/2069 (avec
PostgreSQL réel), Vitest 413/413, `tsc` sans erreur, `eslint .` sans problème, smoke 0 anomalie, audit des commandes
et des réponses d'interaction sans écart, tests Python de l'archive OK.

## Matrice

| # | Fonctionnalité | Prévue | Développée | Testée | Validée staging | Déployée | Statut | Travail restant |
|---|---|---|---|---|---|---|---|---|
| **Hiérarchie et sécurité** |
| 1 | OWNER unique lu dans `PND_OWNER_DISCORD_ID` | oui | oui (`pnd-owner-policy.js`, `owner-config.js`) | oui (`security-invariants.test.js`) | non | main | TESTÉE AUTOMATIQUEMENT | Recette staging |
| 2 | SYS+ → ADMIN+ (rôle « asministrearjo » par ID) | oui | oui (`systems/sysplus/role-config.js`, décisions 131, 150, 154) | oui | non | main | TESTÉE AUTOMATIQUEMENT | Recette staging |
| 3 | WHITELIST = exemption de limites, jamais un rang (`/wl`, OWNER seul) | oui | oui (décision 109, 150) | oui | non | main | TESTÉE AUTOMATIQUEMENT | — |
| 4 | Palier 0 intouchable (SUCK ME, `tier0-shield.js`, instantané SQLite) | oui | oui (B-04, 171) | oui | non | main | TESTÉE AUTOMATIQUEMENT | Recette staging |
| 5 | Attributions de rôles via `role-grant-guard.js` | oui | oui (44 attributions auditées) | oui | non | main | TESTÉE AUTOMATIQUEMENT | — |
| 6 | Hiérarchie sur tous les chemins (slash, préfixe, boutons, menus, modales, console, automatisations, inter-bots) | oui | partiel (table centrale 168, `runAsActor`, clic droit B-02/B-03) | partiel | non | main | EN COURS | Mission 03 : relevé chemin par chemin |
| 7 | Bouclier Discord natif (clic droit : quota, gel, cible supérieure) | oui | oui (B-02, B-03) | oui | non | main | TESTÉE AUTOMATIQUEMENT | Recette staging |
| 8 | Dérogations bornées AUTHORITY | oui | oui (B-10, décision 132) | oui | non | main | TESTÉE AUTOMATIQUEMENT | — |
| 9 | Passerelle centrale d'interactions (`interaction-gate.js`, réponse garantie) | oui | oui (décision 101) | oui (audit des réponses) | non | main | TESTÉE AUTOMATIQUEMENT | — |
| **Rôles et permissions centralisés (mission 02)** |
| 10 | Familles `/dog`, `/menotte` | oui | oui (157) | oui | non | main | TESTÉE AUTOMATIQUEMENT | Réenregistrement après `/maj` |
| 11 | Familles `/bl`, `/tipeu`, `/warn`, `/access`, `/wet`, `/role` (+ `temp`, `access`) | oui | oui (173) | oui | non | non (branche) | TESTÉE AUTOMATIQUEMENT | PR, fusion OWNER, `/maj` |
| 12 | `/access reset` | oui | oui (173) | oui | non | non | TESTÉE AUTOMATIQUEMENT | idem |
| 13 | `/role list` | oui | oui (173) | oui | non | non | TESTÉE AUTOMATIQUEMENT | idem |
| 13b | `/rank` et `/unrank` pour les rangs (autorisés jusqu'au palier 1 %), `/role add` pour les rôles décoratifs | oui (OWNER 11/12) | oui (178, 179) | oui (`role-kind.test.js`, `rankall-runtime.test.js`) | non | non (branche) | TESTÉE AUTOMATIQUEMENT | PR, fusion OWNER, `/maj` |
| 14 | `/role history` | oui | oui (175, journal d'audit Discord, échantillon borné) | oui (`role-list.test.js`) | non | non (branche) | TESTÉE AUTOMATIQUEMENT | PR #276, fusion OWNER, `/maj` |
| 15 | `/warn remove` | oui | oui (174) | oui (`moderation-unwarn.test.js`) | non | non (branche) | TESTÉE AUTOMATIQUEMENT | PR, fusion OWNER, `/maj` |
| 16 | `/sanction add|remove|history` + `/sanction type` | oui | oui (176 ; existant : historique tous bots, sanctions prédéfinies) | oui | non | non (branche) | TESTÉE AUTOMATIQUEMENT | PR #276, fusion OWNER, `/maj` |
| 17 | `/malus` (poser, arrêter, modifier, liste) | oui | oui (168 : `stop` ; 177 : `modifier`) | oui (`systems/malus/runtime.test.js`) | non | non (branche) | TESTÉE AUTOMATIQUEMENT | PR #276, fusion OWNER, `/maj` |
| 18 | Rôles temporaires et rôles perso (modèles, palette, GIF, expiration) | oui | oui (156, `/roletemp`) | oui | non | main | TESTÉE AUTOMATIQUEMENT | Recette `docs/recettes/vocal-prive-roles-perso-familles.md` |
| 19 | `/access all` (membres présents seulement, jamais @everyone, annulation de ses propres accès) | oui | oui (133, 167) | oui (`voice-pv-audit.test.js`) | non | main | TESTÉE AUTOMATIQUEMENT | Recette staging |
| **Les 11 bots (mission 05)** |
| 20 | PRIME (centre OWNER, IA, relais) | oui | oui | oui | non | main | TESTÉE AUTOMATIQUEMENT | Connexion constatée le 05/12 : déconnecté ; à revérifier |
| 21 | GUARD | oui | oui (simulateur B-26) | oui | non | main | TESTÉE AUTOMATIQUEMENT | Recette staging |
| 22 | FDPDLAVOC (musique, vocal privé, accès) | oui | oui (134, 135, 155, 167, 170) | oui | non | main | TESTÉE AUTOMATIQUEMENT | Recette staging |
| 23 | SUCK ME | oui | oui | oui | non | main | TESTÉE AUTOMATIQUEMENT | Recette staging |
| 24 | LE FISC (factures, faillite, journal) | oui | oui (159, 161, 166) | oui (33 tests) | non | main | TESTÉE AUTOMATIQUEMENT | Recette `docs/recettes/fisc-event.md` |
| 25 | Invest + | oui | partiel (abonnements) | oui (partie existante) | non | main | BLOQUÉE | B-22 : choix OWNER abonnements / investissements |
| 26 | SOCIAL | oui | partiel (profils, réputation, clans) | oui | non | main | DÉVELOPPÉE | Agrégateur, clubs, mentorat : non spécifiés |
| 27 | EVENT (calendrier, équipes, résultats, saison) | oui | oui (162–164, 166) | oui (32 tests) | non | main | TESTÉE AUTOMATIQUEMENT | Jeton refusé le 05/12 ; recette |
| 28 | DISPATCH | oui | oui (tickets, candidatures, suggestions) | oui | non | main | TESTÉE AUTOMATIQUEMENT | — |
| 29 | ARCADE | oui | partiel (pas de recherche de groupe) | oui | non | main | DÉVELOPPÉE | Recherche de groupe |
| 30 | AUTHORITY | oui | oui | oui | non | main | TESTÉE AUTOMATIQUEMENT | — |
| **CORE et inter-bots (mission 04)** |
| 31 | Baux de domaine, relais en chaîne, reprise par PRIME/SUCK ME | oui | oui (`bot-runtime.js`) | oui | non | main | TESTÉE AUTOMATIQUEMENT | — |
| 32 | Contrats bot-sync et rapport de statut | oui | oui (140, 144) | oui | non | main | TESTÉE AUTOMATIQUEMENT | B-11 : retrait du secret commun (🔒 secrets) |
| 33 | Logs Hub (deux écrivains PRIME + SUCK ME) | oui | oui (172) | oui | non | main | TESTÉE AUTOMATIQUEMENT | OWNER : installateur `--ecrivain` après `/maj` |
| 34 | Agents CORE en lecture seule (`/agents`) | oui | oui | oui | non | main | TESTÉE AUTOMATIQUEMENT | — |
| **Console (mission 06)** |
| 35 | Accès OWNER seul, vérification serveur | oui | oui (151) | oui (test par mutation) | non | main | TESTÉE AUTOMATIQUEMENT | Constat sur le site |
| 36 | Instantané d'administration (lecture seule) | oui | oui | oui | non | main + migration appliquée | TESTÉE AUTOMATIQUEMENT | Attend le nouveau code bot (`/maj`) |
| 37 | Quotas et sanctions dans `/console/` | oui | partiel (sur `/statut`) | oui | non | main | EN COURS | B-25 |
| 38 | Actions console : confirmation, journal, pas de double exécution | oui | partiel (relais conditionnel Q9) | oui | non | main | EN COURS | Mission 06 : relevé action par action |
| **Communauté et vocal (mission 07)** |
| 39 | `/pv` détection, co-hôtes, accès 1 h, historique | oui | oui (155) | oui | non | main | TESTÉE AUTOMATIQUEMENT | Recette staging |
| 40 | WAKEUP, WOUAF/WAOUF, LOCKNAME, Anti-Move | oui | oui | oui | non | main | TESTÉE AUTOMATIQUEMENT | — |
| **GROWTH OS (mission 08)** |
| 41 | Contacts avec consentement explicite | oui | non (aucune capacité d'envoi ; agents en lecture seule) | — | non | non | BLOQUÉE | Décision OWNER requise avant toute action sortante (AGENTS.md) |
| **SaaS / FWU EXPERIENCE V2 (mission 09)** |
| 42 | Architecture multi-serveurs (FWU + MZ isolés) | oui | partiel (isolation par serveur, MZ désactivé) | oui | non | main | EN COURS | MZ reste désactivé tant que non validé |
| 43 | Offre SaaS | oui | non (plan `docs/FWU_SAAS_ARCHITECTURE.md`) | — | non | non | NON COMMENCÉE | Décision produit |
| **Infrastructure (mission 10)** |
| 44 | `/maj` : migrations, santé, retour arrière, rapport | oui | oui (147–149, 275) | oui | non | main | TESTÉE AUTOMATIQUEMENT | Résultat du prochain `/maj lancer` |
| 45 | Sauvegardes chiffrées, surveillance | oui | oui (153) | oui | non | VPS (non constaté) | DÉVELOPPÉE | Crontab : ligne de sauvegarde en double, surveillance avec Node 20 (à corriger) ; B-27 |
| 46 | Base Supabase : RLS partout | oui | oui (152) | oui | — | appliquée (2 migrations du 11/12, RLS vérifiée) | DÉPLOYÉE | — |
| 47 | Protection de `main` | oui | — | — | — | non constaté | BLOQUÉE | B-28 (🔒 réglage GitHub) |
| **Qualité (missions 11–12)** |
| 48 | Suite de vérification complète (`scripts/verify-all.sh`) | oui | oui | oui | — | CI 8/8 | TESTÉE AUTOMATIQUEMENT | — |
| 49 | Audit contradictoire final | oui | non | — | — | — | NON COMMENCÉE | Mission 12 |

## Actions OWNER en attente

1. Sur le VPS : créer le fichier témoin de la migration `202612110001_bot_admin_snapshots.sql`, puis `/maj lancer`.
2. Après un `/maj` réussi : installateur des Logs avec `--ecrivain` PRIME et SUCK ME (aperçu puis `--appliquer`).
3. Décisions : B-22 (Invest +), GROWTH OS (contacts sortants), offre SaaS.
4. Réglages : protection de `main` (B-28), retrait du secret bot-sync commun (B-11).
