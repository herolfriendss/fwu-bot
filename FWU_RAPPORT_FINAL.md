# FWU V2 — rapport final de la mission du 05/12/2026

État au 05/12/2026 17:05 (heure de Paris). Code écrit ≠ testé ≠ déployé ≠ opérationnel : chaque ligne dit lequel.
Décisions : `DECISIONS.md` (jusqu'à la n° 114). Suivi : `FWU_V3_V4_MASTER_TRACKER.md`.

## 1. Les 11 applications (source : `bot_runtime_status`, 05/12 16:02 UTC)

| Application | Déclarée (code) | Processus actif | Connectée à Discord | Installée sur « fwu » | Remarque |
|---|---|---|---|---|---|
| Bot principal (PRIME) | ✅ | ✅ | ❌ **déconnecté** | — | à vérifier en priorité (voir §5) |
| GUARD | ✅ | ✅ | ✅ | ✅ | base : rôle SQL dédié prêt, à appliquer |
| FDPDLAVOC | ✅ | ✅ | ✅ | ✅ | correctif YouTube livré (`/maj`) |
| SUCK ME | ✅ | ✅ | ✅ | ✅ | bot qui écrit dans le serveur de logs |
| LE FISC | ✅ | ✅ | ✅ | ✅ | base : rôle SQL dédié prêt, à appliquer |
| Invest + | ✅ | ✅ | ✅ | ✅ | |
| SOCIAL | ✅ | ✅ | ✅ | ✅ | |
| EVENT | ✅ | ✅ | ❌ token refusé | ❌ | token réinitialisé par l'OWNER, puis invitation |
| DISPATCH | ✅ | ✅ | ✅ | ✅ | |
| ARCADE | ✅ | ✅ | ✅ | ✅ | |
| AUTHORITY | ✅ | ✅ | ✅ | ✅ | |

« Opérationnel » = connecté et installé : 9 sur 11 à cette heure.

## 2. Livré et fusionné ce jour (tests automatisés verts, CI GitHub 8/8)

| PR | Contenu | Décisions |
|---|---|---|
| #225 | Documentation alignée sur les 11 profils | — |
| #226 | Rôles PostgreSQL dédiés à privilèges minimaux (refus 42501 prouvés) ; musique YouTube réparée ; `/wl add\|temp\|remove\|list` avec stream ; radio 24/7 `/radio playlist` ; preuves WET en fichier ; alerte d'abus des outils 6+ | 107 à 112 |
| #227 | LOGS V2 : bot installateur du serveur de logs existant | 113 |
| #228 | Sorties de sanction « @membre a été bl par @staff », `/blacklist add` retiré, hiérarchie sur `/bl`, registres privés | 114 |

Vérification finale sur `main` : bot 1770/1770 · Vitest 370/370 · smoke 5028 exécutions, 0 anomalie · tsc · eslint 0 · Python 23 · CodeQL et npm audit verts.

**Déployé** : seulement après `/maj` (l'OWNER en a lancé un vers 16h20 : tout sauf EVENT). **Testé sur Discord** : rien de ce lot n'a encore été essayé en vrai par l'OWNER (🧪).

## 3. Ce qui reste bloqué, et pourquoi

| Point | Pourquoi c'est bloqué | Qui débloque |
|---|---|---|
| Rôles SQL GUARD / LE FISC | production + secrets VPS | OWNER : `sudo bash deploy/oracle/install-profile-db-roles.sh` puis `/maj` |
| Serveur de logs | token de l'installateur, exécution sur le VPS | OWNER : `docs/LOGS_V2.md` |
| EVENT | token refusé par Discord, puis invitation sur « fwu » | OWNER |
| Limites des outils 6+ | choix de valeurs (aucune imposée) | OWNER : `/quota action` |
| Protection de `main` sur GitHub | l'outil de l'agent a refusé la modification des réglages | OWNER : Settings → Branches (interdire force-push et suppression, sans contrôles obligatoires à cause de Lovable) |
| Rotation des secrets exposés dans l'historique (T13) | **caduc** : historique analysé le 05/12, aucun secret réel (décision 120) | — |
| TypeScript 7 (#159) | typescript-eslint ne prend pas encore en charge TS 7 (tsc, tests et build passent) | attendre la mise à jour de typescript-eslint |

## 4. Essais Discord à faire après `/maj` (🧪)

`/music player recherche` · `/radio playlist` · `/wl temp` · `/bl` (doit afficher « @membre a été bl par @toi ») ·
`/wet ajouter` avec `fichier` puis `/wet verifier` · `/sysp diagnostic bots` (ligne « Base centrale »).

## 5. Point urgent constaté en fin de session

Le bot principal était **déconnecté de Discord** à 17h02 (processus vivant, 0 serveur), avec un compteur de
redémarrages élevé. À vérifier : `grep -hE "\[discord|❌|⏳" ~/.pm2/logs/her-v5-bot-*.log | tail -n 10`.
`TokenInvalid` → même réparation que pour EVENT (variable `DISCORD_TOKEN` dans `~/her-v5-production/bot/.env`) ;
`⏳` → attente volontaire du budget de connexions, il se reconnecte seul.
