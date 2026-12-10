# FWU SaaS — architecture multi-tenant (cible, phase 6)

> Repris de la PR #243 (06/12/2026), non fusionnée, sans modification de fond. Les écarts constatés au 10/12/2026 sont dans `docs/FWU_AUDIT_2026-12-10.md` ; les priorités à jour sont dans `docs/FWU_BACKLOG.md`.

Version : 06/12/2026. **Rien de ce document n'est implémenté.** Démarrage seulement après la sortie de la phase 4
(`FWU_EXECUTION_ROADMAP.md`) et une décision OWNER sur le modèle commercial.

## 1. Existant réutilisable

| Besoin SaaS | Déjà dans le code |
|---|---|
| Isolation | toutes les données clés par `guild_id` ; gate des serveurs autorisés (`bot/interaction-gate.js`) ; MZ désactivé tant que non validé |
| Activation de modules | coupure de commande sans redémarrage, modules V4 |
| Licences | `bot/entitlements.js` (packs attribués à la main par l'OWNER) |
| Quotas | `bot/shared/quotas.js`, `action-quotas.js` (par serveur, palier, membre) |
| Journalisation | audit chaîné, Logs Hub (identité du serveur source conservée) |
| Console | site TanStack, OAuth, routes signées |

## 2. Modèle cible

```
tenant (organisation cliente) ─┬─ 1..n guilds (serveurs Discord)
                               ├─ licence (plan, modules, date de fin)
                               ├─ quotas (par module) et consommation
                               └─ administrateurs (comptes du site, jamais OWNER FWU)
```

- **Clé d'isolation** : `tenant_id` ajouté aux tables, toujours accompagné de `guild_id` ; une guild n'appartient
  qu'à un tenant. Les requêtes passent par une fonction d'accès qui exige les deux (test d'architecture).
- **Base** : PostgreSQL central avec RLS par `tenant_id` côté site (Supabase) ; côté bots, rôles SQL par profil
  (décision 107) + filtre obligatoire. La SQLite partagée reste mono-tenant (FWU) : les tenants clients vivent en
  PostgreSQL uniquement.
- **Bots** : mêmes 11 applications, installées sur plusieurs serveurs ; aucune copie du dépôt par client.
- **OWNER FWU** : opérateur de la plateforme, unique. Un administrateur client ne devient jamais OWNER et ne voit
  jamais les données d'un autre tenant.

## 3. Licences, abonnements, quotas, facturation

| Élément | Règle |
|---|---|
| Plan | liste fermée en code (modules autorisés, quotas par défaut) |
| Licence | active/expirée/suspendue ; expiration = modules en lecture seule, aucune suppression de données |
| Quotas | par tenant et par module ; dépassement = refus explicite, jamais de coupure silencieuse |
| Consommation | agrégats journaliers (commandes, appels IA, stockage), sans contenu de message |
| Facturation | **flux réel séparé** de l'économie PND (aucune table commune) ; prestataire de paiement externe, aucune donnée de carte stockée ; activation 🔒 OWNER |

## 4. Onboarding

Inscription → création du tenant → invitation des applications choisies (parcours officiel Discord) → `/setup`
guidé → vérification des permissions → licence d'essai. Désinscription : export puis purge planifiée et journalisée.

## 5. Critères de sortie de phase

Deux tenants en staging ; tests croisés (lecture, écriture, logs, IA, sauvegarde) : 0 fuite ; restauration d'un
tenant seul prouvée ; licence expirée testée.
