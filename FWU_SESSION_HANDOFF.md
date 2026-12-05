# FWU — passation de session

Dernière mise à jour : 2026-12-05, fin de quota. Suivi complet : `FWU_V3_V4_MASTER_TRACKER.md`.
Décisions : `DECISIONS.md` (jusqu'à la n° 106).

## Fait et fusionné dans `main` le 05/12

| PR | Contenu |
|---|---|
| 214 | Logos des bots (style A) + script `bot/scripts/import-emojis.mjs` |
| 215 | Bug DOG « modifié ailleurs » (cause : section absente = `undefined` perdu) + `scripts/verify-all.sh` complété + suivi de mission |
| 216 | Rôle 6+ = rôle SYS+ `1572780577696915556` ; `/quota action` (WAKEUP, DOG, WAOUF, LOCKNAME) par rôle/membre/serveur ; migration additive `006_action_quotas.sql` |
| 217 | Pause de connexion (`gateway_wait_*`) visible sur la page d'état |
| 218 | 264 emojis (`public/emojis`) + emojis animés en tête des réponses (`bot/emoji-theme.js`, `bot/reply-layer.js`) ✅ fusionnée |
| 219 | « Réfléchit… » infini dans le serveur de logs : filtre central `bot/interaction-gate.js` (refus privés), `watchdog.settle()` en fin de dispatcher, `/logs configurer` permise à l'OWNER dans le hub (décision 101) ; 6 avertissements eslint shadcn traités |
| 220 | T5 : matrice de complétude 11 bots, 10 documents obsolètes archivés, revue sécurité/stabilité/optimisation consignée dans le suivi |
| 221 | T6 HELP CENTER : bouton « Poser une question » (IA bornée au catalogue et à /knowledge) et option `lecture_seule` de `/aide-publier` |

## Consigne OWNER pour la reprise (05/12)

« Reprends tout le travail, vois ce qui a été fait et pas fait, fais-le, fais tous les tests, et
travaille maintenant sur toute l'optimisation, la sécurité et la stabilisation. »

Précision OWNER (05/12) : « à ta reprise, occupe-toi de tout le projet de A à Z » → après
stabilisation/sécurité/optimisation, enchaîner TOUS les chantiers du suivi (Phases 3 à 7), un par
un, sans attendre de nouvelle consigne ; ne demander que les validations sensibles listées plus bas.

## Prochaines actions, dans l'ordre

1. Vérifier la PR 218 (`gh api repos/herolfriendss/fwu-bot/pulls/218 --jq .merged`). Si non fusionnée :
   regarder la CI, corriger, refusionner.
2. Lancer `scripts/verify-all.sh` (PostgreSQL local : `service postgresql start`,
   `SHARED_DATABASE_URL_TEST=postgres://postgres:postgres@localhost:5432/fwu_test`, Node `/opt/node24/bin`).
3. STABILISATION (priorité) :
   - Les 6 avertissements eslint.
   - Redémarrages : `/maj` relance tous les bots d'un coup → pauses de budget de connexion.
     Étudier un redémarrage échelonné dans `scripts/installation/fwu-auto-update.sh` (un bot à la
     fois, attendre « connecté » avant le suivant) et ne relancer que les bots dont le code a changé.
   - Mémoire / CPU : `setInterval` sans `unref`, caches sans borne (Map qui grossit).
   - Erreurs silencieuses : `catch {}` qui masquent des pannes réelles dans les chemins critiques.
4. SÉCURITÉ :
   - P0 : GUARD et LE FISC sans `SHARED_DATABASE_URL_<PROFIL>` → sanctions gardées refusées.
     Préparer le SQL des rôles dédiés (grants minimaux, `docs/POSTGRESQL_CREDENTIAL_MIGRATION.md`)
     et le faire VALIDER par l'OWNER avant toute application (production).
   - Revue des routes `src/routes/api/public/*` (signature, secret, limites de taille, 401/403).
   - `npm audit` (racine et `bot/`) ; Dependabot #159 (TypeScript 7, majeure : tester à part).
   - Supabase : `get_advisors` (sécurité + performance), RLS de toutes les tables publiques.
5. OPTIMISATION : index manquants sur les chemins chauds (quota_usage, logs), taille de
   `bot-oracle.zip`, temps de démarrage des bots.
6. Fait le 05/12 : revue stabilité/sécurité/optimisation, T5, T6 ; T7 déjà en place.
   T8 tranché (décision 104), T12 test de restauration automatisé (décision 103).
   T10 GROWTH SCOUT fait (décision 105).
   T9 passe qualité par bot (décision 106).
   Reste : T11 LOGS V2 (application dédiée à créer par l'OWNER) et les validations OWNER ci-dessous.

## Validations OWNER en attente

1. Rôles SQL dédiés GUARD / LE FISC (production + secrets VPS).
2. Inviter EVENT sur le serveur « fwu » (installée nulle part).
3. Application Discord du bot installateur LOGS V2.
4. Valeurs de `/quota action` pour le rôle 6+ (aucune imposée).

## Actions VPS de l'OWNER après fusion

`/maj`, puis depuis `~/her-v5-production/bot` :
`node --env-file=.env scripts/import-emojis.mjs --guild 1562643485981544559 --confirm`
(boost de niveau 3 nécessaire pour les 163 emojis fixes).

## Procédure de fusion

Branche `claude/keen-planck-imynhs` → PR vers `main`, fusion seulement si la CI est verte.
Étapes : tests bot + eslint + Python, `git merge origin/main`, `python3 scripts/package-bot.py`
(régénère `public/downloads/bot-oracle.zip`), `npm --prefix bot run audit:commands`, commit, push,
PR, attente de la CI, merge.
