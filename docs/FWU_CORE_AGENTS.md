# FWU CORE — agents et entreprise virtuelle

Code : `bot/core-agents.js` (moteur), `bot/features/agents-commands.js` (Discord). Tests : `bot/core-agents.test.js`, `bot/features/agents-commands.test.js`.

## Principe

Les agents sont des services internes du processus FWU : pas de bot, de jeton ou de processus supplémentaire. Ils **lisent et analysent** ; ils n'agissent jamais. Une mission produit un rapport (constats et recommandations) ; toute action passe ensuite par les commandes existantes et leurs contrôles (AUTHORITY, OWNER, permissions Discord).

## Départements et capacités (figées dans le code)

| Département | Agent | Capacités (lecture seule, un serveur) |
|---|---|---|
| Direction | DIRECTION | `authority.pending` + contrôle des livrables et rédaction du rapport |
| Développement | ATELIER | `queue.health` (file persistante CORE) |
| Sécurité | SENTINEL | `events.security`, `audit.integrity` (journal chaîné) |
| Communauté | ANIMATION | `community.activity`, `staff.missions` |
| Commercial | PARTENARIATS | `community.activity` |
| Marketing | CAMPAGNES | `community.activity` |
| Finance | TRÉSOR | `economy.flows` (agrégats du registre `economy_ledger`) |
| Intelligence | INSIGHT | `events.security`, `community.activity`, `economy.flows` |

## Projets

| Projet | Départements | État |
|---|---|---|
| GROWTH OS | Commercial, Marketing, Intelligence | Analyse interne de croissance. **Aucun contact sortant** (consentement + décision OWNER avant toute capacité de contact). |
| INSIGHT | Intelligence | Synthèse transversale. |
| STAFF CENTER | Communauté | Missions du staff (s'appuie sur `/staff`). |
| FLOW | Développement | Santé des traitements ; les règles d'automatisation restent dans `bot/automation-rules.js`. |
| AUTHORITY | Direction | Dérogations en attente/actives ; décisions toujours par l'OWNER (`/authority`). |
| SENTINEL | Sécurité | Sanctions et intégrité de l'audit. |
| RECOVERY | Sécurité, Développement | Intégrité de l'audit et échecs de la file ; aucune restauration automatique. |
| Bilan général | Développement, Sécurité, Communauté, Finance, Direction | Point hebdomadaire. |
| MEMORY | — | Déjà couvert par `bot/pnd-knowledge.js` et la mémoire IA (préférences par membre) : pas d'agent dédié. |

Étudiés, non créés (un module existant remplit la fonction ou une décision OWNER est nécessaire) : ACADEMY (`/staff formation`), MARKET (`/sysp market`, désactivé), IDENTITY (OAuth du site), FEEDBACK et CASES (dossiers d'intervention `/staff intervention`), CREATOR (`creator-studio.js`), LIVE (`live-alerts.js`), NOTIFICATION CENTER (alertes ops + Logs Hub), KNOWLEDGE CENTER (`/knowledge`), SEARCH CENTER, MISSION CENTER (`/agents missions` + `/staff mission`), BRIDGE, LAB.

## Cycle d'une mission

1. `/agents mission projet objectif` (OWNER ou SYS+) : la mission est enregistrée et **décomposée** en tâches département × capacité (`planMission`).
2. Chaque tâche passe le garde-fou `assertAgentCapability`, puis s'exécute sur les seules données du serveur.
3. **Contrôle des livrables** (`reviewDeliverable`) : objet JSON ≤ 4 Ko, nombres finis, aucun identifiant Discord, jeton, secret ni lien. Un livrable refusé apparaît dans le rapport, jamais ses données.
4. La Direction compile le rapport (`compileReport`) ; les métriques absentes restent `null` et sont signalées « indisponibles ».
5. Journal d'audit chaîné : création, fin et annulation (`agents.mission.*`). Après un redémarrage, les missions interrompues sont reprises sans effet de bord.

Commandes : `/agents departements · mission · missions · rapport · annuler`.
