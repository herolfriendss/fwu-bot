# FWU — backlog maître consolidé

Version : 06/12/2026 · base : `main` `9447408`. Remplace comme référence `docs/FWU_ULTIMATE_BACKLOG.md` (01/12)
et la liste « Plus gros manques » de `docs/AUDIT_MISSION_2026-12-05.md`. Le suivi opérationnel du jour reste
`FWU_V3_V4_MASTER_TRACKER.md` ; les décisions restent dans `DECISIONS.md`.

Statuts : ✅ fait (niveau de preuve entre parenthèses, ①–⑥ : code · tests · `main` · déployé · configuré · vérifié réel)
· 🟡 partiel · ⏳ à faire · 🔒 OWNER requis · 🧪 recette Discord requise.
Complexité : S (≤ ½ j) · M (1–2 j) · L (3–5 j) · XL (> 1 semaine, à découper).

## P0 — Sécurité et stabilité

| ID | Chantier | État réel / preuve | Dépendances | Cx | Critères d'acceptation |
|---|---|---|---|---|---|
| P0-01 | **Protection effective de `main`** | ❌ **Constat 06/12** : le ruleset « fwu » est `active` mais sa condition `ref_name.include` est **vide** → il ne cible aucune branche ; `GET /repos/.../rules/branches/main` renvoie 0 règle, `branches/main.protected=false`. La décision 120 et la passation présentent pourtant la protection légère comme en place. | 🔒 OWNER (droit admin) | S | `rules/branches/main` liste `deletion` et `non_fast_forward` ; procédure : Settings → Rules → « fwu » → Target branches → *Include default branch*, ou `bash scripts/protect-main-ruleset.sh` |
| P0-02 | Rôles PostgreSQL dédiés GUARD / LE FISC | ✅ ①②③ (décision 107) · 🔒 non exécuté en production | VPS | S | `sudo bash deploy/oracle/install-profile-db-roles.sh` puis `/maj` ; `/sysp diagnostic bots` ligne « Base centrale » OK pour les deux bots |
| P0-03 | PRIME déconnecté (05/12 17:02, compteur de redémarrages élevé) | ❓ état actuel inconnu | VPS (lecture des logs PM2) | S | cause identifiée (`TokenInvalid` ou attente budget) ; PRIME connecté > 24 h sans boucle |
| P0-04 | EVENT : token refusé, installé nulle part | 🔒 | P0-03 (même procédure de token) | S | EVENT connecté et présent sur « fwu » |
| P0-05 | Durcissement du VPS | ✅ ①②③ `deploy/oracle/harden-host.sh` (décision 119) · 🔒 non exécuté | — | S | sortie de `security-audit.sh` sans avertissement critique (firewalld actif, MAJ de sécurité appliquées) |
| P0-06 | Copie de sauvegarde hors VPS | 🟡 script + restauration testée (②) ; destination distante non configurée | 🔒 choix du stockage | M | une restauration depuis la copie distante réussie et archivée |
| P0-07 | Boucles de redémarrage / budget de connexions Discord | ✅ ①②③ vérifié le 06/12 : `bot/session-budget.js` impose une attente croissante (`start_backoff`) après trop de redémarrages locaux et garde une réserve de sessions Discord ; `bot/fleet-watch.js` signale aux SYS+, dans Discord, tout bot en attente, arrêté ou tombé (PRIME surveille les autres, SUCK ME surveille PRIME) ; pause visible en console (T4) · 🧪 | — | S | recette : redémarrages répétés en staging → alerte « en attente » reçue, reprise seule |
| P0-08 | Recette des lots du 05/12 (musique, radio, `/wl`, `/bl`, WET fichier, WAKEUP, TIPEU, tag serveur) | ✅ ①②③ · 🧪 rien d'essayé en réel | `/maj` | M | `RECETTE_STAGING.md` coché, captures archivées |
| P0-09 | Musique : YouTube bloque l'IP du VPS | 🟡 repli SoundCloud (décision 115) · 🧪 | — | M | taux de lecture réussie mesuré ; cookies facultatifs documentés |
| P0-10 | TypeScript 7 (#159) | ⏳ bloqué par typescript-eslint | amont | S | ne pas fusionner avant support officiel ; CI verte complète |
| P0-11 | Contradictions documentaires | 🟡 corrigées partiellement le 06/12 (voir handoff) | — | S | aucun document actif n'affirme une rotation de secrets due ni un monobot ; handoff = HEAD réel |
| P0-14 | Mute vocal au clic droit annulé | ✅ ①② PR #242 (décision 127), CI verte · 🔒 fusion, `/maj`, `/quota palier` des rôles staff · 🧪 | — | M | ADMIN+→SYS+ annulé, SYS+→ADMIN+ maintenu, démute par un inférieur remis |
| P0-12 | Valeurs des quotas 6+ | 🔒 aucune limite imposée par le code | — | S | `/quota action` réglé pour WAKEUP, DOG, WAOUF, LOCKNAME, TIPEU |
| P0-13 | Environnement de test local aligné CI | ✅ ① PR #244 : préflight Node 24 / PostgreSQL dans `verify-all.sh`, `VERIFY_REQUIRE_PG=1` | — | S | message clair avant les tests ignorés ; base arrêtée = échec explicite |

## P1 — Architecture commune FWU CORE

| ID | Chantier | État | Dépendances | Cx | Critères d'acceptation |
|---|---|---|---|---|---|
| P1-01 | Registre d'état unique des 11 apps (déclarée / processus / Gateway / installée / configurée / vérifiée) | ✅ ①② PR #245 : `src/lib/fleet-registry.ts` + `getFleetRegistry` (owner-only), 5 tests | P0 | M | affichage console → P2-01 |
| P1-02 | Contrat inter-modules (event bus + core-queue) | ✅ ③ vérifié le 06/12 : `EVENT_KINDS` fermé (type inconnu refusé), `EVENT_SCHEMA_VERSION`, idempotence, UID. `core-queue` n'a encore **aucun producteur** en production (seulement les tests) : son catalogue fermé sera créé avec le premier producteur réel | — | S | premier producteur = ajout d'un `CORE_JOB_KINDS` fermé + test |
| P1-03 | `core-permissions.decide()` comme passage obligé pour tout nouveau module | 🟡 utilisé par les nouveaux modules seulement | — | M | test d'architecture : nouveau module sans `decide()` = échec |
| P1-04 | CONFIG CENTER : versions restaurables de la configuration | 🟡 `config_changes` existe, pas de restauration globale | P1-01 | L | snapshot + diff + restauration d'une version, owner-only, audité |
| P1-05 | MODULE SYSTEM : écran unique d'activation | 🟡 coupure de commande sans redémarrage | P1-04 | M | activer/désactiver un module par serveur, journalisé |
| P1-06 | SECURITY SCORE | ✅ ①② PR #246 : `bot/security-score.js`, affiché en tête de `/sysp diagnostic acl`, 5 tests | P1-01 | S | affichage console → P2-01 |

## P2 — Supervision et FWU COMMAND

| ID | Chantier | État | Dépendances | Cx | Critères |
|---|---|---|---|---|---|
| P2-01 | Vue COMMAND : 11 apps, incidents, tâches core-queue, missions agents, journaux | 🟡 page statut + panneau AUTHORITY | P1-01 | L | une page owner-only agrège ces flux, rendu client après loader protégé |
| P2-02 | Actions validées depuis la console (quotas, modules) | ❌ lecture seule | P1-05, P2-03 | L | toute action passe par une file d'approbation et l'audit chaîné |
| P2-03 | File d'approbation des actions sensibles (réutilise AUTHORITY) | 🟡 AUTHORITY couvre les dérogations | — | M | une action sensible = demande AUTHORITY + décision OWNER prouvée (actor-proof) |
| P2-04 | FWU PERFORMANCE v1 : séries bornées CPU/RAM/latence/redémarrages/coût IA | 🟡 `ai-usage.js` (mensuel), health-report | P1-01 | M | 30 jours glissants, agrégats seulement, aucune donnée membre |
| P2-05 | Rapport d'optimisation (requêtes lentes, dépendances obsolètes, coûts) | ⏳ | P2-04 | M | rapport hebdo en lecture seule ; aucune modification automatique |
| P2-06 | Alertes de panne hors Discord (si Discord ou le VPS tombe) | 🟡 `bot_outage_alerts` (Supabase) | P0-03 | S | alerte reçue lors d'un arrêt simulé en staging |

## P3 — FWU BRAIN et gestion des agents

| ID | Chantier | État | Dépendances | Cx | Critères |
|---|---|---|---|---|---|
| P3-01 | Magasin BRAIN classé (public / interne / sensible-interdit) | 🟡 `pnd-knowledge`, mémoire IA, `DECISIONS.md` | P1-02 | L | table versionnée avec classification, auteur, source ; refus d'écriture de secrets (réutilise `reviewDeliverable`) |
| P3-02 | ACL BRAIN par agent / département | ⏳ | P3-01 | M | un agent ne lit que ses domaines ; test de refus |
| P3-03 | Registre des agents (mission, périmètre, budget, critères, escalade) | 🟡 capacités figées dans `core-agents.js` | P3-01 | M | voir `FWU_AGENT_ARCHITECTURE.md` §3 ; registre en code, pas en base |
| P3-04 | Budgets de tokens par agent et par mois | 🟡 compteur `ai-usage` global | P2-04 | M | refus propre au dépassement, alerte OWNER à 80 % |
| P3-05 | Signaux SENTINEL sur le comportement des agents | ⏳ | P3-03 | S | alerte si un agent tente une capacité hors registre |

## P4 — FWU AUTOPILOT et FWU FACTORY

| ID | Chantier | État | Dépendances | Cx | Critères |
|---|---|---|---|---|---|
| P4-01 | AUTOPILOT : orchestration des missions (suivi, blocages, relance des tâches récupérables) | 🟡 missions + reprise après redémarrage dans `core-agents` | P3 | L | relance idempotente, plafond de tentatives, rapport quotidien |
| P4-02 | Demandes de validation AUTOPILOT → AUTHORITY | ⏳ | P2-03 | M | aucune étape sensible sans décision OWNER |
| P4-03 | FACTORY : détection (tests manquants, dette, demandes récurrentes) | 🟡 audits de commandes existants | P4-01 | M | rapport en lecture seule, sans ID Discord |
| P4-04 | FACTORY : branche + PR brouillon sous garde | ⏳ | P4-03, P0-01 | L | PR brouillon uniquement, jamais de fusion ; fichiers sensibles (`AGENTS.md`, shields, privilèges, workflows) interdits |

## P5 — FWU BUSINESS (entreprise virtuelle, PND uniquement)

| ID | Chantier | État | Dépendances | Cx | Critères |
|---|---|---|---|---|---|
| P5-01 | Factures virtuelles | ❌ | ledger | M | facture liée au ledger, intégrité vérifiée par `economy-integrity` |
| P5-02 | Faillites simulées | ❌ | P5-01 | M | procédure réversible par l'OWNER, journalisée |
| P5-03 | Bilan / comptabilité d'entreprise | 🟡 soldes seulement | P5-01 | M | bilan mensuel par entreprise |
| P5-04 | CRM, catalogue, commandes, contrats virtuels | 🟡 `/job contract`, `/shop` | P5-01 | L | aucun lien avec un paiement réel |
| P5-05 | EVENT : équipes et résultats | ❌ | — | M | équipes, scores, récompenses via ledger |
| P5-06 | SUCK ME : planificateur de sanctions | ❌ | P2-03 | M | sanction programmée annulable, rejoue tous les contrôles à l'exécution |
| P5-07 | FDPDLAVOC : réservations et groupes vocaux | ❌ | — | M | réservation d'un salon à une date, conflits refusés |
| P5-08 | Invest + : abonnements vs investissements | 🟡 décision 118 a déplacé `/invest` | 🔒 précision OWNER | S | périmètre écrit dans `DECISIONS.md` |

## P6 — FWU SaaS

Voir `FWU_SAAS_ARCHITECTURE.md`. Chantiers : P6-01 modèle tenant (L) · P6-02 isolation des données et tests croisés (L)
· P6-03 licences et activation de modules (M, étend `entitlements.js`) · P6-04 quotas par tenant (M, étend
`action-quotas`) · P6-05 console administrateur tenant (L) · P6-06 facturation réelle (🔒 XL, séparée de PND) ·
P6-07 onboarding (M). **Aucun ne démarre avant la sortie de la phase 4.**

## P7 — Expansion et croissance

GROWTH OS au-delà de la fiche d'annuaire (🔒 consentement), activation de MZ (🔒), nouvelles applications,
contenus communautaires. Uniquement après P6 ou sur décision OWNER explicite.

## Doublons à ne pas créer

| Demandé | Existe déjà → étendre |
|---|---|
| SENTINEL | agent SENTINEL + `guardian-risk.js` + `staff-abuse.js` |
| Mémoire / BRAIN | `pnd-knowledge.js`, mémoire IA, `DECISIONS.md` |
| Orchestrateur | `core-agents.js` (missions) + `core-queue.js` |
| Validation des actions sensibles | AUTHORITY |
| Journal d'audit | `core-audit.js` (chaîné) + Logs Hub |
| Licences | `entitlements.js` |
| Quotas | `bot/shared/action-quotas.js`, `quotas.js` |
| Santé / alertes | `health-report.js`, `fleet-watch.js`, `bot_outage_alerts` |
