# FWU — roadmap d'exécution

Version : 06/12/2026. Remplace comme référence `docs/FEUILLE_DE_ROUTE.md` (27/11, conservée pour l'historique).
Les identifiants renvoient à `docs/FWU_MASTER_BACKLOG.md`. Règle : **une phase ne démarre que lorsque la
précédente a passé ses conditions de sortie** ; à l'intérieur d'une phase, une tâche = une branche = une PR.

Estimations en jours de travail agent (hors temps d'attente OWNER), à ± 50 %.

## Phase 0 — Stabilisation (P0) · ~4 j agent + actions OWNER

| Ordre | Tâche | Qui |
|---|---|---|
| 1 | P0-01 protection effective de `main` | 🔒 OWNER (5 min) |
| 2 | Fusion PR #242 (mute vocal) puis `/maj` et `/quota palier` des rôles staff | 🔒 OWNER |
| 3 | P0-03 / P0-04 PRIME et EVENT connectés, EVENT invité | 🔒 OWNER + agent (diagnostic) |
| 4 | P0-02 rôles SQL, P0-05 durcissement VPS | 🔒 OWNER (scripts prêts) |
| 5 | P0-08 / P0-09 recette Discord des lots du 05/12 | OWNER + agent |
| 6 | P0-06 copie hors VPS, P0-07 alerte de boucle de redémarrage | agent (M) |
| 7 | P0-11, P0-12, P0-13 cohérence docs, quotas 6+, environnement de test | agent (S) |

**Sortie** : `main` protégée (API) · 11/11 apps connectées et installées 24 h · rôles SQL actifs · recette cochée.

## Phase 1 — FWU CORE (P1) · ~8 j

P1-01 registre d'état → P1-02 contrat d'événements → P1-03 passage obligé `decide()` → P1-06 SECURITY SCORE
→ P1-04 CONFIG CENTER → P1-05 MODULE SYSTEM.
**Sortie** : registre à 6 états exposé et testé ; test d'architecture actif ; restauration d'une configuration prouvée.

## Phase 2 — Supervision et COMMAND (P2) · ~10 j

P2-03 file d'approbation → P2-01 vue COMMAND → P2-04 PERFORMANCE v1 → P2-02 actions validées → P2-05 rapport
d'optimisation → P2-06 alertes hors Discord.
**Sortie** : toute action console passe par AUTHORITY + audit ; 30 jours de métriques ; alerte de panne testée.

## Phase 3 — BRAIN et agents (P3) · ~8 j

P3-01 magasin classé → P3-02 ACL → P3-03 registre des agents → P3-04 budgets → P3-05 signaux SENTINEL agents.
**Sortie** : aucun agent ne lit hors domaine (tests) ; budgets appliqués ; zéro écriture « sensible ».

## Phase 4 — AUTOPILOT et FACTORY (P4) · ~12 j

P4-01 orchestration → P4-02 validations → P4-03 détection → P4-04 PR brouillon sous garde.
**Sortie** : un mois de missions sans action non validée ; PR FACTORY toujours brouillon, CI verte.

## Phase 5 — BUSINESS (P5) · ~12 j

P5-01 factures → P5-02 faillites → P5-03 bilan → P5-04 CRM/catalogue/commandes ; en parallèle (indépendants) :
P5-05 EVENT équipes, P5-06 planificateur de sanctions (après P2-03), P5-07 réservations vocales, P5-08 décision Invest +.
**Sortie** : intégrité du registre économique vérifiée ; aucun flux réel.

## Phase 6 — SaaS (P6) · ~25 j + 🔒 décision commerciale

Voir `FWU_SAAS_ARCHITECTURE.md` § 5.

## Phase 7 — Expansion · selon décisions OWNER

## Jalons

| Jalon | Contenu | Condition |
|---|---|---|
| J0 | Stable | sortie phase 0 |
| J1 | Socle commun | sortie phase 1 |
| J2 | Pilotable | sortie phase 2 |
| J3 | Autonome encadré | sorties phases 3 et 4 |
| J4 | Entreprise virtuelle | sortie phase 5 |
| J5 | Commercialisable | sortie phase 6 |

Total estimé hors SaaS : ~54 j agent ; avec SaaS : ~80 j, plus les validations OWNER.
