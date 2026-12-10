# FWU — plan maître (vision, architecture cible, piliers)

> Repris de la PR #243 (06/12/2026), non fusionnée, sans modification de fond. Les écarts constatés au 10/12/2026 sont dans `docs/FWU_AUDIT_2026-12-10.md` ; les priorités à jour sont dans `docs/FWU_BACKLOG.md`.

Version : 06/12/2026 · base vérifiée : `main` `9447408` (PR #241), CI des trois workflows verte.
Ce document est le **point d'entrée de la vision**. Il remplace comme référence `docs/FWU_ULTIMATE_MASTER_PLAN.md`
(30/11, stratégie monobot, remplacée par la décision 72 « flotte de 11 bots ») et `docs/ECOSYSTEME_FWU_V2_MASTER_PLAN.md`,
conservés pour l'historique. En cas de contradiction : `DECISIONS.md` > ce plan > les anciens plans.

Documents liés :

| Sujet | Document |
|---|---|
| Chantiers, statuts, critères | `docs/FWU_MASTER_BACKLOG.md` |
| Ordre d'exécution et jalons | `docs/FWU_EXECUTION_ROADMAP.md` |
| Agents IA | `docs/FWU_AGENT_ARCHITECTURE.md` (cible) · `docs/FWU_CORE_AGENTS.md` (code actuel) |
| Sécurité | `docs/FWU_SECURITY_TARGET.md` |
| SaaS | `docs/FWU_SAAS_ARCHITECTURE.md` |
| État opérationnel du jour | `FWU_V3_V4_MASTER_TRACKER.md` · passation : `FWU_SESSION_HANDOFF.md` |

## 1. Vision

Faire de FWU un écosystème Discord **multi-applications, multi-agents, sécurisé et commercialisable**, administré
d'abord depuis Discord (règle « Discord First »), observé et piloté depuis la console, sans jamais céder le contrôle
exclusif de l'OWNER. La croissance se fait **par extension de l'existant** : aucune refonte massive, aucun second
système concurrent d'un système déjà en place.

## 2. Ce qui existe réellement (06/12)

Échelle de preuve utilisée partout : ① code · ② testé automatiquement · ③ fusionné sur `main` · ④ déployé ·
⑤ configuré en production · ⑥ vérifié en conditions réelles.

| Bloc | Réalité | Niveau prouvé |
|---|---|---|
| 11 applications (`src/lib/bot-profiles.ts`) : PRIME, GUARD, FDPDLAVOC, SUCK ME, LE FISC, Invest +, SOCIAL, EVENT, DISPATCH, ARCADE, AUTHORITY | processus PM2 sur Oracle VPS, base SQLite partagée + PostgreSQL central (quotas, paliers, sanctions) | ③ ; ④/⑥ : 9/11 opérationnelles au 05/12 17:05 (PRIME déconnecté, EVENT token refusé et non installé) |
| FWU CORE : event bus, file de tâches, audit chaîné, service de permissions, agents lecture seule | `bot/event-bus.js`, `core-queue.js`, `core-audit.js`, `core-permissions.js`, `core-agents.js` | ③ |
| AUTHORITY : demandes/dérogations, décisions OWNER | `bot/authority.js`, `/api/public/authority-sync` | ③ ; ⑥ partiel |
| Hiérarchie OWNER → SYS+ / ADMIN+, Tier 0, garde d'attribution de rôles | `owner-shield.js`, `tier0-shield`, `role-grant-guard.js`, `hierarchy-guard.js` | ③ |
| Console / site (TanStack, Lovable) : statut des 11 bots, réglages, analyses | `src/routes/*`, routes publiques signées | ③ ; écrans de gestion en lecture seule |
| LOGS V2 (installateur du serveur de logs) | `bot/logs-installer.js` | ③ ; ⑤ non prouvé |
| Sauvegardes chiffrées + restauration testée | `fwu-sauvegarde.sh`, `scripts/test_backup_restore.py` | ② ; copie hors VPS non configurée |
| Qualité : `scripts/verify-all.sh`, CI (quality gates, CodeQL, audit npm) | ~1800 tests bot, 372 Vitest, tsc, eslint, 23 Python | ③ |

## 3. Architecture cible

```
                         OWNER (unique, non transférable)
                                     │  validations explicites
┌────────────────────────────── FWU COMMAND (console) ──────────────────────────────┐
│  supervision 11 apps · incidents · tâches · agents · journaux · actions validées   │
└──────────────┬───────────────────────────┬───────────────────────────┬────────────┘
        FWU AUTOPILOT (orchestrateur)  FWU SENTINEL (sécurité)   FWU PERFORMANCE (mesure)
               │  missions bornées          │ alertes/enquêtes          │ propositions
        FWU FACTORY (branches + PR)          │                           │
               └──────────────┬─────────────┴───────────────┬───────────┘
                      FWU BRAIN (mémoire partagée, classée, tracée)
                              │
      FWU CORE : event bus · core-queue · core-audit · core-permissions · AUTHORITY
                              │
   11 applications Discord ── SQLite partagée (VPS) ── PostgreSQL central ── Supabase (site)
                              │
             FWU BUSINESS (entreprise virtuelle, PND)  ·  FWU SaaS (tenants, licences)
```

Principes structurants :

1. **Une seule couche de contrôle** : toute action passe par `core-permissions.decide()` / AUTHORITY, jamais par une
   règle locale propre à un nouveau module.
2. **Les agents proposent, les humains disposent** : lecture seule par défaut, capacités figées dans le code,
   toute capacité qui agit exige une décision OWNER écrite dans `DECISIONS.md`.
3. **Isolation par serveur (guild) aujourd'hui, par tenant demain** : la clé `guild_id` devient `tenant_id + guild_id`
   sans dupliquer le code (voir `FWU_SAAS_ARCHITECTURE.md`).
4. **Preuve avant statut** : rien n'est « opérationnel » sans niveau ⑥.
5. **Réutiliser avant de créer** : chaque nouveau système ci-dessous s'appuie sur un module existant nommé.

## 4. Piliers et ancrage dans l'existant

| Pilier | Ancrage existant (à étendre) | Ce qui manque |
|---|---|---|
| FWU CORE | event bus, core-queue, core-audit, core-permissions | registre d'état des 11 apps unifié, contrat d'API inter-modules |
| SECURITY / SENTINEL | `guardian-risk.js`, `staff-abuse.js`, alertes `member_flow_abnormal`, agent SENTINEL, `acl-risk.js` | SECURITY SCORE, corrélation des signaux, enquête guidée, signaux sur les agents |
| STAFF CENTER | `/staff centre`, interventions, missions | rien de bloquant (en place) |
| ECONOMY / BUSINESS | `economy.js`, ledger, `business-*`, `organization.js`, agent TRÉSOR | factures, faillites, bilan, CRM/catalogue/commandes (virtuel PND) |
| AUTOMATION | `automation-rules*.js` | intégration au futur AUTOPILOT (déclencheurs → missions) |
| LOGS V2 | `logs-hub*.js`, `logs-installer.js` | exécution OWNER sur le VPS |
| HEALTH / PERFORMANCE | `health-report.js`, `fleet-watch.js`, `gateway-watchdog.js`, `ai-usage.js`, page statut | collecte CPU/RAM/latence/coût dans une série temporelle bornée, rapport d'optimisation |
| BRAIN | `pnd-knowledge.js`, `/knowledge`, mémoire IA par membre (`ai-memory-policy.js`), `DECISIONS.md` | magasin unifié classé (public/interne/sensible), ACL par agent, traçabilité |
| COMMAND | console `src/routes/statut.tsx`, `admin.tsx`, panneau AUTHORITY | écrans d'action (quotas, modules) avec validation, file d'approbation |
| AUTOPILOT / FACTORY | `core-agents.js` (missions, `planMission`, `reviewDeliverable`), core-queue | orchestration multi-missions, budgets de tokens, génération de PR sous garde |
| GROWTH OS | `growth-scout.js` (fiche validée OWNER, aucun contact sortant) | rien sans consentement et décision OWNER |
| SaaS | isolation par `guild_id`, gate des serveurs autorisés, `entitlements.js` (packs manuels) | tenants, licences, quotas par client, facturation, onboarding |

## 5. Objectifs mesurables

| Horizon | Objectif | Mesure |
|---|---|---|
| Phase 0 (stabilisation) | `main` réellement protégée ; 11/11 applications connectées et installées ; rôles SQL dédiés actifs | API GitHub `rules/branches/main` non vide ; `bot_runtime_status` ; `/sysp diagnostic bots` |
| Phase 1-2 | Un registre d'état unique et une console capable d'actions validées | tests + capture de recette |
| Phase 3-4 | BRAIN + AUTOPILOT pilotant les agents lecture seule avec budgets | journal chaîné des missions, coût mensuel ≤ budget fixé par l'OWNER |
| Phase 5-6 | BUSINESS virtuel complet ; un second tenant isolé en staging | tests d'isolation croisée à 0 fuite |

## 6. Hors périmètre (ne pas faire sans décision OWNER)

Fusion automatique sur `main` ; activation de MZ ; contact sortant automatique (GROWTH) ; flux financiers réels ;
promotion de quiconque au rang OWNER ; toute modification de production, de secrets ou de permissions Discord réelles.
