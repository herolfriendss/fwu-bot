# FWU — matrice des permissions

État au 10/12/2026 (`main` = `6fa1091`). Colonne **Code** = ce que le code fait réellement ; colonne **Cible** = cahier des charges. Les écarts sont en gras.

## 1. Niveaux

| Niveau | Comment il est reconnu (code) | Code | Cible |
|---|---|---|---|
| OWNER | `PND_OWNER_DISCORD_ID`, un seul ID (multi-owner refusé, testé) | Contrôle global, exempté de quotas, `/pnd-add`, `/wl` | Identique. Unique, jamais déduit d'un rôle |
| Propriétaire du serveur | `guild.ownerId` | Exempté de quota au clic droit ; compte comme « admin » dans plusieurs modules | Ne vaut pas OWNER (déjà respecté pour `/pnd-add`) |
| SYS+ | Rôle configuré par ID (`sysPlus.roleId`), `isSysPlus()` | **Booléen unique : toutes les capacités SYS+, plus config GUARD, webhooks, approbation de déplacements de masse** | Capacités individuelles attribuées par l'OWNER, sans pouvoir administratif |
| ADMIN+ | Rôle configuré par ID (`adminPlus.roleId`), portées activables (`admin-plus-scopes.js`) | Sous SYS+ ; portées explicites | Identique (administration limitée aux portées) |
| WHITELIST | Rôle géré par `/wl` | Exemption de limites internes ; seule permission Discord : Stream | Identique |
| Paliers 0/1/5/10/50/70/80/100 | Association explicite rôle → palier (`/quota palier`), jamais le nom | Quotas de modération et hiérarchie | Identique |
| Tier 0 | OWNER ou rôle mappé palier 0 | Bouclier (`tier0-shield.js`) | **Doit rester actif si PostgreSQL est indisponible — pas le cas à froid** |

## 2. Actions sensibles

| Action | Contrôles appliqués dans `main` | Écart |
|---|---|---|
| Commandes de sanction (slash / préfixe) | Porte de modération : palier → quota → action → journal ; remboursement en cas d'échec ; base injoignable = refus | Hiérarchie de cible à vérifier commande par commande (mission 02) |
| **Mute / casque / timeout / ban / kick / déplacement au clic droit** | Auteur via audit log → quota ; annulation si `quota`, `command_forbidden`, `no_access`, `frozen` | **Pas de comparaison auteur ↔ cible ; annulation abusive sur `no_access`** (régression mute/démute) |
| Donner un rôle | `role-grant-guard.js` : rôles protégés (SYS+, ADMIN+, WL, paliers 0/1/5/10/50, permissions privilégiées) donnables seulement par l'OWNER ; jamais par une automatisation | Conforme |
| Rôle personnel | `%` refusé, pas de permission, passe par le garde | Conforme ; upload d'image absent |
| `/pnd-add` | ID OWNER configuré uniquement | Conforme |
| WAOUF | SYS+ et salons autorisés de la guilde | Conforme |
| `=accessall` | « Gérer les salons » sur la vocale, ou SYS+/OWNER ; accès individuels | Conforme (voir audit §3.3) |
| Config GUARD | OWNER, **SYS+**, Administrator, « Gérer le serveur » | **SYS+ ne devrait pas configurer** |
| Webhooks gérés | **SYS+** | **Intégrations hors SYS+ dans la cible** |
| Dérogation | AUTHORITY : demande → OWNER, actions et durées bornées, preuve signée, pas d'auto-validation | Pas de double validation, suspension, recherche |
| Console web | Session OWNER par mot de passe ; seule action réelle = redémarrage d'un bot | Pas de RBAC, pas d'OAuth Discord |
| Interactions Discord sur le site | Signature Ed25519, anti-rejeu | Conforme |
| bot-sync | Bearer par profil ; secret commun historique encore accepté | Retirer le repli |

## 3. Capacités SYS+ (implémentées le 10/12, décision 131)

En place : `/sysp config capacites` (OWNER) retire ou rend une capacité à un membre ou à un rôle ; rien n'est retiré par défaut. Liste : DOG, WOUAF, MENOTTE, WAKEUP, LOCKNAME, Anti-Move, GARDE, TIPEU, Malus, Webhooks.

Cible initiale :

`dog`, `wouaf`, `menotte`, `wakeup`, `lockname`, `antimove`, `garde`, `moderation.<action>` — chacune attribuable et retirable par l'OWNER, par membre ou par rôle, avec quota propre (moteur `shared/action-quotas.js` déjà présent). Aucune capacité n'ouvre config, intégrations, rôles protégés ou permissions d'autrui.
