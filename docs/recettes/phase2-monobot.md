# Recette Discord : phase 2, une seule application en monobot (voie b, décision du 11/12)

Même serveur Test, même application de test, même simulateur que la phase 1 (`docs/recettes/prime.md`). Rien ne change en production.

## Activation

1. Arrêtez le bot (gardez le simulateur).
2. Dans `bot/.env` de la machine de test, ajoutez `FWU_MONOBOT=1`.
3. Relancez avec `npm start`.

Résultat attendu au démarrage : une seule application publie **toutes** les commandes, regroupées sous **30 commandes principales**. Les anciennes commandes de la phase 1 sont retirées de Discord ; les commandes personnalisées éventuelles sont conservées.

**Retour à la phase 1** : remettez `FWU_MONOBOT=0` et relancez.

## Correspondance des commandes

Les recettes utilisent les noms historiques. En monobot, tapez :

| Recette | En monobot |
|---|---|
| `/pv`, `/unpv` | `/vocal pv run`, `/vocal unpv run` |
| `/voice private …` (activer, mode, cohote, revoquer, historique…) | inchangé : `/voice private …` |
| `/access all` | `/vocal accessall run` |
| `/dog add`, `/dog all`, `/dog remove`, `/dog removeall`, `/dog info` | `/vocal dog run`, `/vocal dogall run`, `/vocal undog run`, `/systeme undogall run`, `/vocal doginfo run` |
| `/menotte add`, `remove`, `info` | `/vocal menotte run`, `/vocal unmenotte run`, `/vocal menotteinfo run` |
| `/rolepanel …` (panneau, durée…) | `/systeme rolepanel …` |
| `/facture …`, `/faillite …`, `/impots …` | `/finance facture …`, `/finance faillite …`, `/finance impots …` |
| `/event …`, `/equipe …` | `/jeux event …`, `/jeux equipe …` |
| `/music player …` | inchangé : `/music player …` |
| `=radio …` | `/musique radio …` |
| `/sysp config …`, `/quota …` | inchangés |
| `/tempmute`, `/warn`, `/setup`… | `/moderation tempmute run`, `/moderation warn run`, `/general setup run` |

Les commandes préfixées gardent le symbole du bot qui les porte (`bot/config/bots.example.json`, par exemple `;` pour les vocales).

## Ordre conseillé

1. **Contrôle rapide de la phase 1 en monobot.** Faites C2, H2, H4, H6 et W3 de `prime.md` avec les nouveaux chemins. Les droits et refus doivent être identiques.
2. **`vocal-prive-roles-perso-familles.md`**, avec ces écarts :
   - P16 : « arrêter le processus vocal » = arrêter le bot ;
   - F1 et F8 ne s'appliquent pas : la famille `/dog add|all…` n'existe que hors monobot. À vérifier plus tard, avec les bots dédiés ;
   - comptes : D (administrateur, P3) ne doit **pas** être l'OWNER configuré, qui décide toujours. Avec trois comptes, donnez la permission Administrator à S pour P3 seulement, puis retirez-la.
3. **`fisc-event.md`** : alimentez d'abord la caisse avec `/finance impots verser`.
4. **`musique-radio-discord.md`**, avec ces conditions :
   - `ffmpeg` avec `libopus` doit être installé sur la machine de test ;
   - un flux audio HTTPS autorisé doit être disponible.

## Limites connues de la voie b

- Les échanges entre bots (baux de domaine, relais IA, relais de logs, reprise par un autre bot) ne se testent pas avec une seule application. Ils feront l'objet de l'étape suivante, avec deux ou trois applications.
- Le simulateur n'a pas d'IA. Il ne relit pas Discord comme le site : seuls les contrôles de droits du bot sont testés.
- Les chemins des commandes diffèrent de la production, qui n'est pas en monobot. Les handlers, droits, quotas et journaux sont les mêmes.

Retour attendu : OK ou KO par ligne de recette, avec le message exact et une capture sans jeton.
