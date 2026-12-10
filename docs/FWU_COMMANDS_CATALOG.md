# FWU — catalogue des commandes

État au 10/12/2026 (`main` = `6fa1091`).

## Sources de vérité

- Définitions slash : `src/lib/slash-commands.ts` — **205 commandes racines définies** (107 de base + 98 supplémentaires, aucun doublon de nom).
- Matrice générée par profil : `docs/V2_COMPLETUDE.md` (`node bot/scripts/completeness-matrix.mjs`) — **202 commandes racines cataloguées**, 202/202 citées dans un test depuis la mission 05 (`/aide-publier` et `/tagserveur` couvertes le 10/12), 59 avec logs typés, 6 avec réglage `/setup`.
- Documentation membre : `docs/COMMANDES.md`.
- Audit de surface : `npm --prefix bot run audit:commands`.

**Écart expliqué (mission 05, B-17).** 205 définies = 202 rattachées à un bot (`SLASH_COMMAND_OWNERS`) + 3 communes à tous les bots (`SHARED_SLASH_COMMANDS` : `aide`, `status`, `menu`), que la matrice ne compte pas car elles n'appartiennent à aucun profil. Aucune commande orpheline, aucune commande rattachée à deux bots. Le « 212 » de l'audit du 10/12 était une erreur de comptage. Vérification : script de comparaison entre `SLASH_COMMANDS + EXTRA_SLASH_COMMANDS` et `SLASH_COMMAND_OWNERS`.

## Limites Discord à respecter

100 commandes globales par application ; 25 sous-commandes ou groupes par commande ; 25 options ; 25 choix ; descriptions ≤ 100 caractères. Le profil le plus chargé est SUCK ME (50).

## Familles à simplifier (mission 05)

Proposition, rien n'est supprimé sans analyse d'usage ni alias de transition. **🔒 Décision OWNER requise** : regrouper des racines change les commandes visibles des membres et impose de réenregistrer les commandes sur Discord (production). Rien n'a été fusionné.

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
