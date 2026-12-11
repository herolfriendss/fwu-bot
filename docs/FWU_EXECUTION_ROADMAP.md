# FWU — feuille de route d'exécution

Ordre des missions du programme (§41 du cahier des charges), une seule mission sensible à la fois. Détail des éléments : `docs/FWU_BACKLOG.md`.

| Mission | Objet | État au 10/12 |
|---|---|---|
| 01 | Audit intégral | **Fait** — `docs/FWU_AUDIT_2026-12-10.md` (+ #267) |
| 02 | Sécurité fondamentale | **Faite** (PR #268, décisions 128–131) ; Q1 tranchée et faite (décision 154) |
| 03 | Dérogations | **Faite** (décision 132) — AUTHORITY conservé comme moteur |
| 04 | CORE | #244 et #245 intégrées (registre affiché, 138) ; B-12 découpage `index.js` fait (143) ; B-13 : contrats bot-sync (144) et Logs Hub (145) testés, relais IA de SUCK ME (146) ; mission close |
| 05 | Commandes | B-17 fait (205 = 202 + 3 communes), 202/202 commandes testées ; familles : `/dog` et `/menotte` faits (157), autres familles par vagues |
| 06 | Musique et radio | Livré : choix des résultats `/play` (134), favoris `/playlist ajouter/voir/retirer` (135). Radio non modifiée. |
| 07 | Vocaux | `=accessall annuler` ciblé fait (133) ; `/pv` : salle d'attente et mode détection avec co-hôtes, accès 1 h, révocation, historique (155) ; reste la validation staging |
| 08 | Personal Role Studio | Image d'icône (136), puis modèles, palette, GIF, durée et suppression (156) ; reste la validation staging |
| 09 | Complétude des 11 bots | Simulateur `/quota simuler` (142) ; FISC (B-23 : factures et faillite faites, recette staging à faire) et EVENT (B-24 : `/event` unique, calendrier, rappels, équipes, résultats et récompenses faits ; recette staging à faire), règles tranchées (décision 159) —, Invest+ 🔒 |
| 10 | Console | Écrans quotas (137), sanctions (141) et registre d'état (138) sur `/statut` ; AUTHORITY déjà dans `/console/` |
| 11–13 | Communauté, intelligence, automatisation | — |
| 14 | Infrastructure | Accès VPS OWNER requis |
| 15–17 | Growth, SaaS, audit final | — |

## Mission 02 — plan détaillé

**Objectif.** Une action de modération autorisée d'un supérieur n'est plus annulée ; une action d'un inférieur sur un supérieur l'est ; Tier 0 reste protégé si PostgreSQL tombe ; SYS+ cesse d'être un rôle d'administration implicite.

**Point de départ.** Branche de #264 (contient #242 + #263), rebasée par fusion de `main` si besoin — jamais de réécriture d'historique publié.

**Étapes (une par commit, tests à chaque étape).**

1. B-01 : `loadRoleTiersStrict` considère la base configurée si le pool est initialisé. Rejouer `bot/shared/shared.test.js` puis toute la suite.
2. B-02 : séparer « refus de quota » et « pas de palier » dans `applyNativeQuota`. Sans palier mappé, l'action native est conservée et journalisée (« quota non vérifié »), comme lorsque la base est indisponible.
3. B-03 : contrôle de hiérarchie auteur ↔ cible avant de conserver l'action native (palier explicite, puis rôle le plus haut). OWNER et cible = auteur exclus. Annulation journalisée.
4. B-04 : table SQLite `tier0_snapshot(guild_id, role_id, updated_at)` écrite à chaque lecture PostgreSQL réussie ; lue par `tier0RolesOf` et `primeTier0Members` quand la base est injoignable sans cache ; alerte code fixe `tier0_degraded`.
5. B-08 : tests de non-régression (voir `docs/FWU_TEST_STRATEGY.md` §3).
6. B-06/B-07 **seulement après réponse Q1** : capacités SYS+ ; défaut rétrocompatible.
7. Régénérer et inspecter `public/downloads/bot-oracle.zip` (allowlist explicite, sans `.env` ni données).

**Critères d'acceptation.** Suite bot complète verte sous Node 24 + PostgreSQL 16, CI verte sur la PR, aucun test ignoré masqué, plan de recette staging écrit (pas de validation sur le serveur de production).

**Risques.** Faux positifs de hiérarchie si l'audit log Discord attribue mal l'auteur (déjà géré : pas d'auteur = pas d'action) ; dépendance PostgreSQL de la porte stricte (cache court à arbitrer).

**Hors périmètre.** Déploiement VPS, redémarrage des bots, modification des rôles Discord réels.
