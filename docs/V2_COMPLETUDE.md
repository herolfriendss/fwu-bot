# FWU V2 — matrice de complétude

Générée par `node --experimental-strip-types --no-warnings bot/scripts/completeness-matrix.mjs`. Ne pas éditer à la main.

Légende : ✅ présent · ▫️ absent ou non détecté · « pont » = la commande slash répond avec le préfixe du bot via `prefix-slash-bridge.js`.
Aide : toute commande du catalogue apparaît dans `/aide` et dans le guide. `/setup` : la commande a un réglage dans le panneau de configuration.
Logs typés : le module qui la traite journalise avec une catégorie. Tests : la commande est citée dans un test.

## Résumé par bot

| Bot | Commandes | Préfixe | Aide | /setup | Logs typés | Tests |
|---|---|---|---|---|---|---|
| FWU PRIME | 27 | slash seul (décision 21) | 27/27 | 1/27 | 7/27 | 26/27 |
| GUARD | 27 | 27/27 | 27/27 | 1/27 | 13/27 | 27/27 |
| FDPDLAVOC | 26 | 26/26 | 26/26 | 1/26 | 10/26 | 26/26 |
| SUCK ME | 50 | 50/50 | 50/50 | 2/50 | 25/50 | 49/50 |
| LE FISC | 30 | 30/30 | 30/30 | 0/30 | 1/30 | 30/30 |
| Invest + | 3 | 3/3 | 3/3 | 0/3 | 0/3 | 3/3 |
| SOCIAL | 14 | 14/14 | 14/14 | 0/14 | 2/14 | 14/14 |
| EVENT | 14 | 14/14 | 14/14 | 1/14 | 0/14 | 14/14 |
| DISPATCH | 5 | 5/5 | 5/5 | 0/5 | 1/5 | 5/5 |
| ARCADE | 5 | 5/5 | 5/5 | 0/5 | 0/5 | 5/5 |
| AUTHORITY | 1 | 1/1 | 1/1 | 0/1 | 0/1 | 1/1 |

## Détail

| Bot | Commande | Slash | Préfixe | Aide | /setup | Logs typés | Tests |
|---|---|---|---|---|---|---|---|
| FWU PRIME | `/tempmute` | ✅ | — (slash seul) | ✅ | ▫️ | ✅ | ✅ |
| FWU PRIME | `/unmute` | ✅ | — (slash seul) | ✅ | ▫️ | ✅ | ✅ |
| FWU PRIME | `/warn` | ✅ | — (slash seul) | ✅ | ▫️ | ✅ | ✅ |
| FWU PRIME | `/warnings` | ✅ | — (slash seul) | ✅ | ▫️ | ✅ | ✅ |
| FWU PRIME | `/sanction` | ✅ | — (slash seul) | ✅ | ▫️ | ✅ | ✅ |
| FWU PRIME | `/sanction-type` | ✅ | — (slash seul) | ✅ | ▫️ | ✅ | ✅ |
| FWU PRIME | `/quota` | ✅ | — (slash seul) | ✅ | ▫️ | ✅ | ✅ |
| FWU PRIME | `/embed` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/reglement` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/screening` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/heure` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/citation` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/archive` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/resume-salon` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/salon-temp` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/sante` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/defi` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/export-config` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/snipe` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/sysp` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/setup` | ✅ | — (slash seul) | ✅ | ✅ | ▫️ | ✅ |
| FWU PRIME | `/wl` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/aide-publier` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ▫️ |
| FWU PRIME | `/aide-perm` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/accueil` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/ui` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| FWU PRIME | `/agents` | ✅ | — (slash seul) | ✅ | ▫️ | ▫️ | ✅ |
| GUARD | `/guildguard` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| GUARD | `/kick` | ✅ | ✅ dédié | ✅ | ✅ | ✅ | ✅ |
| GUARD | `/ban` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| GUARD | `/tempban` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| GUARD | `/bl` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| GUARD | `/unbl` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| GUARD | `/blacklist` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| GUARD | `/wet` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| GUARD | `/unwet` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| GUARD | `/purge` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| GUARD | `/clear` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| GUARD | `/slowmode` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| GUARD | `/lock` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| GUARD | `/unlock` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| GUARD | `/verify` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| GUARD | `/antinuke` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| GUARD | `/automod` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| GUARD | `/casier` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| GUARD | `/quarantaine` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| GUARD | `/bouclier` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| GUARD | `/piege` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| GUARD | `/raid` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| GUARD | `/scan` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| GUARD | `/panic` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| GUARD | `/doublecompte` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| GUARD | `/medias` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| GUARD | `/nuit` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| FDPDLAVOC | `/voice` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| FDPDLAVOC | `/voc` | ✅ | ✅ pont | ✅ | ✅ | ▫️ | ✅ |
| FDPDLAVOC | `/music` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| FDPDLAVOC | `/radio` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| FDPDLAVOC | `/effet` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| FDPDLAVOC | `/playlist` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| FDPDLAVOC | `/dj` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| FDPDLAVOC | `/pv` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| FDPDLAVOC | `/unpv` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| FDPDLAVOC | `/access` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| FDPDLAVOC | `/unaccess` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| FDPDLAVOC | `/accesliste` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| FDPDLAVOC | `/amis` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| FDPDLAVOC | `/blindtest` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| FDPDLAVOC | `/lecture` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| FDPDLAVOC | `/attente` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| FDPDLAVOC | `/accessall` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| FDPDLAVOC | `/mvall` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| FDPDLAVOC | `/mvrole` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| FDPDLAVOC | `/pull` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| FDPDLAVOC | `/swap` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| FDPDLAVOC | `/muteall` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| FDPDLAVOC | `/unmuteall` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| FDPDLAVOC | `/vclear` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| FDPDLAVOC | `/undo` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| FDPDLAVOC | `/vocal-plus` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/panel` | ✅ | ✅ pont | ✅ | ✅ | ✅ | ✅ |
| SUCK ME | `/knowledge` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/rank` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/rankacces` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/rankall` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/removerole` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/rolepanel` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/staffhistory` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/vocalpresence` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/lockname` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/webhook` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/automation` | ✅ | ✅ dédié | ✅ | ✅ | ▫️ | ✅ |
| SUCK ME | `/anti-moove` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/wakeup` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/malus` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/garde` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/dog` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/dogall` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/undog` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/doginfo` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/wouaf` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/menotte` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/unmenotte` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/menotteinfo` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/dmall` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/undogall` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/roletemp` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/annonce` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/staff` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/pseudo` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/maj` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/ia` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/niveau` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/rappel` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/stats` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/fwu` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/logs` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/dossier` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/blr` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/tipeu` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/untipeu` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/tagserveur` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ▫️ |
| SUCK ME | `/guide` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/pourquoi` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/presence` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/stabilite` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/smash` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| SUCK ME | `/compteurs` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/charte` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SUCK ME | `/courante` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/balance` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/daily` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/work` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/job` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/bank` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/history` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/rob` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/lottery` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/pay` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/leaderboard` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/inventory` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/shop` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/buy` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/pnd` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| LE FISC | `/roulette` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/blackjack` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/business` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/casino` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/impots` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/pret` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/duel` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/pari` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/avantage` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/cards` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/card` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/pack` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/trade` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/braquage` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/prime` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| LE FISC | `/largage` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| Invest + | `/abonnement` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| Invest + | `/investadmin` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| Invest + | `/invest` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SOCIAL | `/profil` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SOCIAL | `/bio` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SOCIAL | `/rep` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SOCIAL | `/toprep` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SOCIAL | `/color` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| SOCIAL | `/afk` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| SOCIAL | `/moi` | ✅ | ✅ pont | ✅ | ▫️ | ✅ | ✅ |
| SOCIAL | `/confession` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SOCIAL | `/famille` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SOCIAL | `/clan` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SOCIAL | `/anniversaire` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SOCIAL | `/membredumois` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SOCIAL | `/anciennete` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| SOCIAL | `/invitations` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| EVENT | `/giveaway` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| EVENT | `/event` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| EVENT | `/pndevent` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| EVENT | `/academy` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| EVENT | `/award` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| EVENT | `/story` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| EVENT | `/radar` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| EVENT | `/wrapped` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| EVENT | `/live` | ✅ | ✅ dédié | ✅ | ✅ | ▫️ | ✅ |
| EVENT | `/saison` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| EVENT | `/quete` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| EVENT | `/decompte` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| EVENT | `/sondage` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| EVENT | `/anim` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| DISPATCH | `/ticket` | ✅ | ✅ dédié | ✅ | ▫️ | ✅ | ✅ |
| DISPATCH | `/candidature` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| DISPATCH | `/suggestion` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| DISPATCH | `/outils` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| DISPATCH | `/rapportstaff` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| ARCADE | `/dice` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| ARCADE | `/coinflip` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| ARCADE | `/trivia` | ✅ | ✅ dédié | ✅ | ▫️ | ▫️ | ✅ |
| ARCADE | `/jeu` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| ARCADE | `/tournoi` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |
| AUTHORITY | `/authority` | ✅ | ✅ pont | ✅ | ▫️ | ▫️ | ✅ |

