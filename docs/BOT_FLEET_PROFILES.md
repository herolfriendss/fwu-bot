# Registre des profils de la flotte FWU

> Historique de compatibilité du code de la PR #138. Le déploiement prioritaire actuel est le monobot décrit dans [DECISION_ARCHITECTURE_MONOBOT.md](architecture/DECISION_ARCHITECTURE_MONOBOT.md); « actif/pris en charge » ne signifie pas qu’un profil doit être installé ou démarré.

Ce registre distingue les applications réellement prises en charge des profils réservés pour une phase future. Un profil présent dans le code ne signifie pas qu'une application Discord a été créée.

## Applications actives / prises en charge

| Bot | Profil | Préfixe | État |
|---|---|---:|---|
| FWU PRIME | `fwu` | `p` | Profil central, token et application à configurer par l'OWNER |
| GUARD | `guard` | `g` | Profil actif |
| FDPDLAVOC | `fdpdlavoc` | `v` | Profil actif |
| SUCK ME | `suckme` | `s` | Profil actif |
| LE FISC | `fisc` | `f` | Profil actif |
| INVEST PLUS | `investplus` | `i` | Profil facultatif, application éventuellement absente |

## Profils réservés — applications non créées

| Bot | Profil | Préfixe réservé | État |
|---|---|---:|---|
| SOCIAL | `social` | `c` | Réservé, aucune application Discord créée |
| EVENT | `event` | `e` | Réservé, aucune application Discord créée |
| DISPATCH | `dispatch` | `d` | Réservé, aucune application Discord créée |
| ARCADE | `arcade` | `a` | Réservé, aucune application Discord créée |
| AUTHORITY | `authority` | `h` | Réservé, aucune application Discord créée |

Les préfixes réservés sont des emplacements de catalogue, pas des commandes utilisables. Ils ne sont pas publiés dans `docs/COMMANDES.md`, ne créent aucune commande slash et ne rendent aucun bot installable.

## Garde-fous

- `ACTIVE_BOT_PROFILE_IDS` est la liste canonique des profils utilisables par la console, les redémarrages et les vues publiques.
- `planned: true` bloque le démarrage du processus, l'authentification bot-sync, l'accès aux applications/guildes, les actions POST et la projection des réglages.
- Les profils planifiés ne reçoivent aucune section de réglages serveur.
- Les préfixes sont validés par le catalogue commun ; un doublon ou un préfixe non conforme doit faire échouer la validation.
- La création d'une application Discord, l'ajout d'un token, l'allowlist de serveurs, le packaging et l'activation d'un profil restent des actions OWNER séparées.

Aucune application, aucun token, aucun secret, aucune configuration Discord et aucun serveur n'est créé ou modifié par ce registre.
