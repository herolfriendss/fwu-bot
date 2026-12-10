# FWU — matrice de la flotte (11 profils)

État au 10/12/2026, `main` = `6fa1091`. Source : `src/lib/bot-profiles.ts`, `docs/V2_COMPLETUDE.md` (généré par `bot/scripts/completeness-matrix.mjs`), code.

**Attention :** « présent dans le code » ≠ « connecté à Discord » ≠ « validé sur serveur ». La colonne *Runtime* ne peut pas être remplie depuis le dépôt : dernier relevé connu = 05/12 (`FWU_RAPPORT_FINAL.md` : 9/11 connectés, PRIME déconnecté, EVENT jeton refusé). **État au 10/12 : inconnu.**

| Profil | id | Jeton | Statut registre | Commandes (catalogue) | En test | Logs typés | `/setup` | Rôle réel dans le code | Écart avec le cahier des charges |
|---|---|---|---|---:|---:|---:|---:|---|---|
| PRIME | `fwu` | `DISCORD_TOKEN` | cœur | 27 | 26 | 7 | 1 | Centre OWNER, SYS+, permissions, modération, supervision, IA ; reprend les domaines sans détenteur | Assistant/mémoire communautaire partiels |
| GUARD | `guard` | `PND_GUARD_TOKEN` | cœur | 27 | 27 | 13 | 1 | Ban/kick, purge, lock, automod, raid, anti-nuke, quarantaine, pièges | Pas de simulateur de permissions ni de mode simulation ; SYS+ = staff de config |
| FDPDLAVOC | `fdpdlavoc` | `PND_FDPDLAVOC_TOKEN` | cœur | 26 | 26 | 10 | 1 | Musique, radio, vocaux privés/temporaires, accès, `mv`, `accessall` | `/pv` en mode salle d'attente (demande d'accès présente) ; pas de réservation/conférence ; musique à fiabiliser |
| SUCK ME | `suckme` | `PND_SUCKME_TOKEN` | cœur | 50 | 49 | 25 | 2 | DOG, MENOTTE, WAKEUP, WOUAF, LOCKNAME, Anti-Move, rôles, tickets, IA, bouclier Tier 0 | Trop large (tickets, social, IA) ; pas de panneau « toolbox » par capacité |
| LE FISC | `fisc` | `PND_FISC_TOKEN` | cœur | 30 | 30 | 1 | 0 | Économie PND, banque, métiers, entreprises, impôts, casino, cartes, investissements virtuels | Factures/faillites absentes ; logs typés quasi absents |
| Invest + | `investplus` | `PND_INVESTPLUS_TOKEN` | facultatif | 3 | 3 | 0 | 0 | Formules/abonnements, espaces privés | Le registre dit « investissements », le code fait des abonnements ; les investissements sont dans LE FISC |
| SOCIAL | `social` | `PND_SOCIAL_TOKEN` | facultatif | 14 | 14 | 2 | 0 | Profils, bio, réputation, familles, clans | Agrégateur, digest, clubs, mentorat absents |
| EVENT | `event` | `PND_EVENT_TOKEN` | facultatif | 14 | 14 | 0 | 1 | Événements, inscriptions, saisons, giveaways, quêtes | Équipes, résultats, calendrier, réservations absents |
| DISPATCH | `dispatch` | `PND_DISPATCH_TOKEN` | facultatif | 5 | 5 | 1 | 0 | Tickets, candidatures, suggestions | Le cahier des charges y place les dérogations (portées par AUTHORITY) |
| ARCADE | `arcade` | `PND_ARCADE_TOKEN` | facultatif | 5 | 5 | 0 | 0 | Mini-jeux, duels, défis, tournois | Recherche de groupe absente |
| AUTHORITY | `authority` | `PND_AUTHORITY_TOKEN` | facultatif | 1 | 1 | 0 | 0 | Dérogations temporaires bornées, approuvées par l'OWNER, preuve signée, historique | C'est le moteur de dérogations réel (voir audit §3.2) |
| **Total** | | | | **202** | **200** | **59** | **6** | | |

## Mécanismes communs vérifiés dans le code

- Sélection de profil et baux de domaine SQLite (TTL 60 s, renouvelés toutes les 20 s) : `bot/bot-runtime.js`.
- Un profil spécialisé exige son propre jeton ; un profil « futur » ne démarre pas.
- PostgreSQL partagé : une URL par profil (`SHARED_DATABASE_URL_<PROFIL>`), privilèges minimaux (`bot/shared/privileges.js`), 7 migrations versionnées.
- Relais de logs vers le bot central : file bornée (5 000, 24 h, 3 essais).
- Garde-fous Gateway : délai de démarrage, déconnexion prolongée, arrêt après 5 échecs (pas de boucle PM2).

## À relever par l'OWNER (non vérifiable ici)

Pour chaque profil : jeton valide, application installée sur FWU, permissions natives accordées, process PM2 en ligne, rôle PostgreSQL dédié appliqué, version déployée = `main`.
