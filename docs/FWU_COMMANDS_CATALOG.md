# FWU — catalogue des commandes

État au 10/12/2026 (`main` = `6fa1091`).

## Sources de vérité

- Définitions slash : `src/lib/slash-commands.ts` — **212 commandes racines définies**.
- Matrice générée par profil : `docs/V2_COMPLETUDE.md` (`node bot/scripts/completeness-matrix.mjs`) — **202 commandes racines cataloguées**, 200 repérées en test, 59 avec logs typés, 6 avec réglage `/setup`.
- Documentation membre : `docs/COMMANDES.md`.
- Audit de surface : `npm --prefix bot run audit:commands`.

L'écart 212/202 (commandes définies mais rattachées à aucun profil, ou alias) doit être expliqué en mission 05 avant toute suppression. Ce catalogue n'en recopie pas la liste : la matrice générée reste la référence, pour éviter un second document à maintenir à la main.

## Limites Discord à respecter

100 commandes globales par application ; 25 sous-commandes ou groupes par commande ; 25 options ; 25 choix ; descriptions ≤ 100 caractères. Le profil le plus chargé est SUCK ME (50).

## Familles à simplifier (mission 05)

Proposition, rien n'est supprimé sans analyse d'usage ni alias de transition.

| Famille actuelle (racines) | Proposition | Motif |
|---|---|---|
| `bl`, `blacklist`, `unbl` | `/bl add · remove · list` | Doublon `bl`/`blacklist` (même description) |
| `play`, `music`, `musicpanel`, `pause`, `skip`, `stop`, `queue`, `clearqueue`, `nowplaying`, `volume`, `loop`, `shuffle`, `playlist`, `dj`, `join`, `leave`, `lecture` | `/play` + `/music <sous-commande>` + panneau | 17 racines pour un seul domaine |
| `pv`, `unpv`, `lock`, `unlock`, `voc`, `voice`, `vocal-plus` | `/pv on · off · status · panel` + `/voc` | Recouvrements de verrouillage |
| `access`, `unaccess`, `accesliste`, `accessall` | `/access add · remove · list · all` | Même objet |
| `dog`, `dogall`, `undog`, `undogall`, `doginfo` | `/dog add · remove · all · info` | 5 racines |
| `menotte`, `unmenotte`, `menotteinfo` | `/menotte add · remove · info` | 3 racines |
| `tempmute`, `unmute`, `muteall`, `unmuteall` | `/mute add · remove · all` | 4 racines |
| `ban`, `tempban` | `/ban` avec durée facultative | Doublon fonctionnel |
| `tipeu`/`untipeu`, `wet`/`unwet` | sous-commandes `add · remove` | Paires |
| `rank`, `rankacces`, `rankall`, `removerole`, `roletemp`, `rolepanel` | `/role give · remove · temp · panel` + `/role perso …` | Rôles éclatés |
| `staff`, `staffhistory`, `rapportstaff` | `/staff view · history · report` | 3 racines |
| `card`, `cards` | `/cards` | Doublon apparent |
| `fwu`, `panel`, `outils`, `ui`, `guide`, `aide-perm`, `aide-publier` | un HUB `/fwu` + aide contextuelle | Points d'entrée multiples |

Les commandes préfixées (`=`, `;`, `+`, `*` selon le profil) sont centralisées et sans collision (fichier de préfixes partagé, testé) ; elles suivent la même refonte.
