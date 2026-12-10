# FWU — architecture des agents IA (cible)

> Repris de la PR #243 (06/12/2026), non fusionnée, sans modification de fond. Les écarts constatés au 10/12/2026 sont dans `docs/FWU_AUDIT_2026-12-10.md` ; les priorités à jour sont dans `docs/FWU_BACKLOG.md`.

Version : 06/12/2026. **Code actuel** : `docs/FWU_CORE_AGENTS.md` (`bot/core-agents.js`, `/agents`). Ce document
décrit la cible et la façon d'y aller **en étendant ce code**, sans second système. Règles d'AGENTS.md prioritaires.

## 1. Point de départ (vérifié dans le code)

- 8 départements (`DEPARTMENTS`) et leurs capacités figées (`AGENT_CAPABILITIES`), toutes en **lecture seule**,
  limitées à un serveur, exécutées dans le processus FWU (aucun bot ni token en plus).
- Cycle : `/agents mission` → `planMission` (tâches département × capacité) → `assertAgentCapability` →
  `reviewDeliverable` (≤ 4 Ko, aucun ID Discord, secret ni lien) → `compileReport` → audit chaîné `agents.mission.*`.
- Reprise après redémarrage sans effet de bord. GROWTH SCOUT : fiche d'annuaire validée par l'OWNER, aucun contact.

## 2. Organisation cible (correspondance avec l'existant)

| Direction cible | Département existant | Agents cibles | Première capacité à ajouter (toujours lecture seule) |
|---|---|---|---|
| Direction générale | `direction` | coordination (= AUTOPILOT) | `missions.status` |
| Technique | `developpement` | backend, frontend, infra, QA | `ci.status` (résultats CI lus via le site), `health.fleet` |
| Sécurité | `securite` | audit, surveillance (SENTINEL), conformité | `security.score`, `agents.anomalies` |
| Commerciale | `commercial`, `marketing` | CRM, croissance, clientèle | `business.pipeline` (virtuel PND) |
| Financière | `finance` | économie, comptabilité | `economy.balance_sheet` |
| Opérations | `communaute`, `intelligence` | support, supervision, coordination | `tickets.backlog`, `incidents.open` |

On **ne crée pas** les 17 agents d'un coup : un agent n'existe qu'au moment où une capacité réelle et testée lui
est attribuée.

## 3. Fiche obligatoire d'un agent (registre en code)

| Champ | Règle |
|---|---|
| Mission | une phrase, dans le code (`DEPARTMENTS`) |
| Périmètre | un serveur ; plus tard un tenant (voir SaaS) |
| Permissions | liste `AGENT_CAPABILITIES` figée ; jamais lue en base ni dans une requête |
| Budget | jetons IA / mois et nombre de missions / jour, fixés par l'OWNER (backlog P3-04) |
| Mémoire | domaines BRAIN lisibles (§ 5), jamais la catégorie « sensible » |
| Historique | audit chaîné (`core-audit.js`) |
| Critères de réussite | livrable accepté par `reviewDeliverable`, métriques non nulles ou signalées « indisponibles » |
| Escalade | rapport → Direction → demande AUTHORITY → décision OWNER |

Un agent **ne peut pas** : s'attribuer une capacité, modifier le registre, agir sur des rôles, sanctions, soldes,
messages ou contacts sortants. Toute capacité qui agit exige une décision OWNER écrite dans `DECISIONS.md`
(AGENTS.md, règle FWU CORE).

## 4. Orchestration (AUTOPILOT)

```
déclencheur (OWNER/SYS+, planning, automatisation) → mission → core-queue (tâches)
  → agent (capacité figée) → reviewDeliverable → rapport
  → si une action est proposée : demande AUTHORITY → décision OWNER → commande existante
```

- Relance seulement des tâches marquées récupérables, plafond de tentatives, idempotence par identifiant.
- Blocage détecté = tâche sans progrès au-delà d'un délai → signalée, jamais forcée.
- Contrôle de budget avant chaque appel IA ; dépassement = refus propre et alerte OWNER à 80 %.

## 5. FWU BRAIN (mémoire partagée)

| Classe | Exemples | Lecture | Écriture |
|---|---|---|---|
| Public | aide, connaissances (`pnd-knowledge`) | membres via l'assistant borné | OWNER / SYS+ |
| Interne | décisions, procédures, incidents, résultats d'agents | agents par domaine, staff | Direction (après `reviewDeliverable`) |
| Sensible | secrets, tokens, données personnelles | **personne** : jamais stocké | refus automatique |

Chaque entrée : source, auteur, date, version, classe, serveur. Pas de nouveau moteur : une table versionnée
dans la base centrale, alimentée par les livrables déjà contrôlés.

## 6. FACTORY (préparation de PR)

Lecture seule (tests manquants, dette, demandes récurrentes) puis, plus tard, PR **brouillon** sur une branche
dédiée. Interdits : fusion, fichiers de sécurité (`AGENTS.md`, `owner-shield`, `tier0-shield`, `role-grant-guard`,
`shared/privileges.js`, workflows CI), secrets. Prérequis : protection effective de `main` (backlog P0-01).

## 7. Tests exigés à chaque extension

Capacité hors registre refusée · livrable avec ID/secret/lien refusé · budget dépassé refusé · reprise sans
double effet · aucune donnée d'un autre serveur lue.
