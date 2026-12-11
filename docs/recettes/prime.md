# Recette Discord : PRIME seul (phase 1)

Serveur Test et application de test PRIME uniquement (procédure : `docs/PROCEDURES_FINALISATION_2026-12-11.md` §A).
Comptes : **O** (OWNER, `PND_OWNER_DISCORD_ID`), **S** (staff), **M** (membre).

**Ce que PRIME teste seul.** En mode normal (`FWU_MONOBOT=0`), PRIME publie seulement ses propres commandes : sanctions, quotas, `/setup`, `/sysp`, `/wl`, `/accueil`, l'aide, `/agents` et `/ui`. Les commandes `/pv`, rôles perso, `/dog`, LE FISC, EVENT et musique appartiennent aux autres bots. Elles se testent plus tard (voir la fin du document).

Pour chaque ligne, notez **OK** ou **KO**. Pour un KO, recopiez le message exact et joignez une capture **sans jeton**.

## 0. Démarrage et isolement

| # | Action | Attendu |
|---|---|---|
| D1 | `npm --prefix bot start` | Le bot passe en ligne dans Test ; le journal ne montre ni jeton ni erreur au démarrage |
| D2 | Taper `/` dans Test | Les commandes de PRIME apparaissent (`/setup`, `/sysp`, `/quota`, `/tempmute`, `/wl`…) |
| D3 | Arrêter le bot, puis le relancer | Il revient en ligne sans doublon de commandes |

## 1. Configuration depuis Discord (O)

| # | Action | Attendu |
|---|---|---|
| C1 | `/setup` | Parcours à boutons et menus ; chaque étape répond. Un clic de S ou M sur le panneau de O est refusé en privé |
| C2 | `/sysp role` (rôle SYS+), `/sysp admin-role` (rôle ADMIN+), `/sysp whitelist-role` (rôle WHITELIST) | Chaque rôle est enregistré et confirmé |
| C3 | S tente `/sysp admin-role` | Refus privé |
| C4 | `/quota palier role:<palier 0> palier:0 %`, puis `/quota paliers` | Association affichée |

## 2. Hiérarchie, sanctions, palier 0

Donnez à S le rôle SYS+ et à M un rôle ordinaire. Mettez le rôle palier 0 sur un compte de test (O ou M selon le cas).

| # | Action | Attendu |
|---|---|---|
| H1 | `/sanction-type liste` (O) | Sanctions prédéfinies avec leurs durées |
| H2 | S : `/tempmute membre:M sanction:<une>` | Exclusion temporaire, durée automatique, visible dans `/sanction` |
| H3 | S : `/unmute membre:M` | Sourdine retirée |
| H4 | M : `/tempmute membre:S …` | Refus privé (droits ou hiérarchie), rien ne change |
| H5 | S : `/warn membre:M raison:test`, puis `/warnings membre:M` | Avertissement enregistré et affiché |
| H6 | M porte le rôle palier 0. S le met en sourdine serveur ou l'exclut temporairement par clic droit | Action annulée aussitôt (bouclier palier 0) |
| H7 | S tente `/tempmute membre:<palier 0>` | Refus |
| H8 | `/quota moi` (S), puis `/quota voir` | Quotas cohérents avec le palier de S |

## 3. WHITELIST (OWNER seul)

| # | Action | Attendu |
|---|---|---|
| W1 | O : `/wl add membre:M` | M reçoit le rôle WHITELIST ; ce rôle ne porte que « Vidéo » |
| W2 | O : `/wl temp membre:M duree:…`, puis `/wl list` | Échéance affichée |
| W3 | S : `/wl add membre:M` | Refus privé (OWNER uniquement) |
| W4 | O : `/wl remove membre:M` | Rôle retiré |

## 4. Divers

| # | Action | Attendu |
|---|---|---|
| X1 | `/aide-perm` (S, puis M) | Aperçu des droits propre à chacun, en privé |
| X2 | `/accueil` (O) | Réglage de l'arrivée ; un compte qui rejoint Test reçoit le message configuré |
| X3 | `/ui membre:M` | Fiche du membre |
| X4 | `/agents` (O) | Rapport en lecture seule, sans identifiant ni lien |
| X5 | Pour toutes les lignes ci-dessus | Aucune interaction ne reste sur « L'application ne répond pas ». Aucun texte Discord ne contient « FWU » |

## Après la phase 1

Les recettes `vocal-prive-roles-perso-familles.md`, `fisc-event.md` et `musique-radio-discord.md` demandent les commandes des autres bots. Deux voies existent :

- **Voie a.** Créer les applications de test des bots concernés (FDPDLAVOC, SUCK ME, …), comme pour PRIME.
- **Voie b.** Activer `FWU_MONOBOT=1` **sur l'application de test seulement**. Une seule application publie alors toutes les commandes, regroupées sous au plus 100 commandes principales. Cela ne change rien à la production.
