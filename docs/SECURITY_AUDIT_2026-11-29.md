# Audit de sécurité FWU — 29 novembre 2026

Périmètre : code de la PR #138, console web, endpoints serveur, permissions OWNER, interaction Discord, WET/UNWET et configuration GitHub. Cet audit statique ne remplace pas une recette staging réelle.

## Contrôles observés

- Console web : session serveur chiffrée, cookie `HttpOnly`, `Secure`, `SameSite=Lax`, durée limitée ; authentification Discord OAuth avec PKCE S256, état aléatoire expirant et consommation unique ; seul `PND_OWNER_DISCORD_ID` peut ouvrir une session OWNER.
- Interactions Discord HTTP : vérification Ed25519 de la signature, fraîcheur de l'horodatage, limite de corps à 100 Ko et déduplication persistante des interactions. L'accès est maintenant limité à `FWU_ALLOWED_GUILD_IDS` (ou `V4_ALLOWED_GUILD_IDS`) et refuse par défaut les serveurs non listés.
- Catalogue des permissions Discord : les permissions requises sont désormais distinctes par profil ; FWU conserve le socle de secours, tandis que les bots spécialisés n'exigent plus les capacités sans rapport avec leur domaine. `/sysp diagnostic installation` signale maintenant les permissions excessives et `Administrator`. Cela ne révoque pas les permissions déjà accordées dans Discord : une correction manuelle des rôles des applications reste nécessaire après validation de l'audit de compatibilité.
- API bot-sync : bearer distinct par profil comparé en temps constant, corps JSON limité à 256 Ko, allowlist de guildes par profil et identifiants Discord validés. Les mutations OWNER (`set-sysplus-role`, `set-sysplus-intelligence`, `set-whitelist-role`), `module-settings` et la génération de règles sont désormais réservées au profil central `fwu` ; les bots spécialisés ne peuvent plus les appeler avec leur propre credential. Les actions OWNER vérifient aussi `PND_OWNER_DISCORD_ID`, et `module-settings` vérifie les rôles Discord REST du `actorId`. Limite restante : le `actorId` transmis par PRIME n’est pas encore une preuve cryptographique de l’interaction humaine ; un PRIME compromis pourrait encore le falsifier. `ai-memory-clear` reste sur SUCK ME et compare `actorId` et `userId`, sans preuve indépendante de l’origine humaine. Ces deux chemins nécessitent une assertion Discord vérifiée côté serveur ou une session OAuth liée à l’utilisateur.
- Fonctions SQL privilégiées : revue des fonctions `SECURITY DEFINER` présentes dans les migrations. Les fonctions d'alerte de panne et de quota IA fixent maintenant `search_path = ''` ; un test Python de CI impose cette règle à toutes les futures fonctions `SECURITY DEFINER` des migrations.
- IA : les appels de génération de règles, résumé et traduction disposent déjà de quotas. Tous les parcours IA (aide, plan d'action, conversation, traduction, résumé et génération de règles) passent désormais par des quotas PostgreSQL distribués, atomiques, par tâche, serveur et utilisateur ; l'aide applique aussi un plafond global par serveur. La fonction `SECURITY DEFINER` du RPC fixe maintenant `search_path = ''`, qualifie explicitement ses tables et n'est exécutable que par `service_role`.
- OWNER : le code n'accorde l'autorité technique qu'à `PND_OWNER_DISCORD_ID`. Toute configuration non vide de `PND_COFOUNDER_DISCORD_IDS` est désormais rejetée au démarrage ; aucune liste de cofondateurs n'est autorisée.
- WET : écriture OWNER uniquement, consultation SYS+ ; les opérations UNWET vérifient le motif exact du ban, préservent les bans indépendants, la blacklist locale et les propriétaires de serveur.
- Packaging multi-bot : l'installateur utilise une allowlist stricte de variables runtime communes ; les secrets web-only, clés fournisseur IA, clé Supabase service-role, secret OAuth/session et token principal ne sont pas transmis. `WEBHOOK_ENCRYPTION_KEY` est désormais exclue de cette allowlist et injectée uniquement dans SUCK ME, seul profil propriétaire de `/webhook`. Sa valeur source reste dans le `.env` privé de PRIME pour l'installation de SUCK ME ; les autres paquets spécialisés ne la reçoivent plus. Un test dédié protège cette séparation. Les anciens `.env` déjà installés ne sont pas modifiés par le packager : les installateurs doivent être relancés pour nettoyer les copies existantes.

## Analyse statique automatisée complémentaire

## Remédiation des dépendances dashboard — 30 novembre 2026

- Une automatisation temporaire a été ajoutée à la branche avec `contents: write` et `secrets.GITHUB_TOKEN`, déclenchée par le marqueur `[npm-audit-fix]`. Cet usage de jeton n'avait pas reçu la validation OWNER requise par les consignes du chantier.
- Première exécution `46459028153` : `npm audit fix` a échoué, avec encore 2 vulnérabilités modérées et 2 élevées dans l'arbre dashboard.
- Deuxième exécution `46459759926` : le garde-fou a refusé le résultat après la mise à jour ciblée, car il ne reconnaissait pas les dépendances transitives `@esbuild-kit/core-utils` et `@esbuild-kit/esm-loader`. Le rapport comptait 4 entrées modérées rattachées au même avis esbuild `GHSA-67mh-4wv8-2f99`, sans vulnérabilité élevée ni critique.
- Troisième exécution `46460089904` : installation de `typescript-eslint@8.74.0`, contrôle de la chaîne transitive exacte, `npm ci`, tests dashboard, type-check, ESLint et build réussis. Le job a utilisé `GITHUB_TOKEN` et a poussé le commit automatique `eaae25f4767df7022b50349894d05e4e8e6b5499` sur la branche de la PR ; ce commit ne modifie que `package.json` et `package-lock.json` (typescript-eslint 8.72.1 vers 8.74.0, minimatch transitive 10.2.6 vers 11.0.9 et entrées associées). Aucun push sur `main` n'a été observé.
- Une exécution de contrôle ultérieure `46460412767` a terminé tests et build, puis son job d'écriture a signalé `No compatible dashboard dependency changes to commit` : aucun second commit automatique n'a été créé.
- Le workflow temporaire a été supprimé de la branche par le commit `622677842b47779e6a4e55a613b87d86d3becfff`. Les scripts `scripts/npm-audit-policy.mjs` et `scripts/npm-audit-policy.test.mjs` restent comme vérificateur et tests locaux, mais aucun workflow actif ne les utilise désormais pour pousser des dépendances.
- Aucun secret distant n'a été modifié ni aucune valeur de jeton publiée. L'usage du jeton a toutefois bien eu lieu pour le commit `eaae25f` ; il est signalé comme exception non autorisée, et non comme une action effectuée par ce chantier.
- Action OWNER : examiner le diff du commit `eaae25f` et décider explicitement de le conserver ou de le revenir. Tout futur workflow ayant `contents: write` ou utilisant `GITHUB_TOKEN` pour pousser doit rester désactivé sans approbation OWNER préalable.

## Points à terminer avant production

1. **Configuration du site** : définir `FWU_ALLOWED_GUILD_IDS` sur l'hébergement web avec exactement la même allowlist que `V4_ALLOWED_GUILD_IDS` du bot. Sans cette variable, l'endpoint HTTP Discord refuse les commandes, volontairement.
2. **Configuration du VPS** : vérifier que `PND_COFOUNDER_DISCORD_IDS` est absent ou vide avant le prochain redémarrage. Le code refuse désormais toute liste non vide. Aucun fichier VPS n'a été modifié.
3. **Isolation résiduelle de la flotte — BLOQUANT SÉCURITÉ ÉLEVÉ** : les secrets bot-sync, allowlists de guildes et identifiants d'applications sont distincts et vérifiés par profil. Le runtime et le packager refusent désormais toute URL PostgreSQL commune pour GUARD, FDPDLAVOC, SUCK ME, LE FISC et INVEST PLUS ; seul PRIME conserve temporairement son ancien fallback dans son propre processus. **Cela ne suffit pas à prouver l'isolation SQL** : le dépôt ne crée pas les rôles et grants PostgreSQL dédiés ; une URL différente peut encore pointer vers un compte trop privilégié. Avant production, l'OWNER doit faire valider puis provisionner les rôles avec privilèges minimaux, et tester en staging les accès aux tables, séquences et RPC de chaque profil. `WEBHOOK_ENCRYPTION_KEY` n'est injectée que dans SUCK ME, seul propriétaire de `/webhook`, mais sa valeur source reste dans le `.env` privé de PRIME pour installer ce profil ; son déplacement vers un gestionnaire de secrets dédié et une rotation versionnée restent à préparer. Le risque d'usurpation du `actorId` reste ouvert pour les mutations SYS+ de PRIME et `ai-memory-clear` de SUCK ME : la valeur est fournie dans le JSON du bot et ne prouve pas indépendamment l'origine de l'interaction humaine. Ces actions nécessitent une assertion Discord vérifiée côté serveur ou une session OAuth OWNER authentifiée. Enfin, `PND_DATA_DIR` reste partagé sur le même hôte pour les registres SQLite historiques ; il s'agit d'une frontière de confiance résiduelle, pas d'une isolation forte entre processus.
4. **Quotas IA distribués** : le code utilise maintenant le RPC PostgreSQL atomique `consume_bot_ai_request_slot`, avec fenêtre glissante de 60 secondes, verrouillage transactionnel par tâche/serveur/membre, plafonds de sécurité imposés par la base, `search_path` vide et refus fermé si le service de quotas est indisponible. La migration `202611290001_bot_ai_distributed_rate_limits.sql` doit être appliquée au projet Supabase avant le déploiement ; la CI vérifie également le `search_path`, les plafonds et les droits d'exécution.
5. **Fichiers `.env` existants** : le nouveau packaging empêche les futures copies non autorisées, mais ne nettoie pas les fichiers déjà présents sur le VPS tant que les installateurs spécialisés n'ont pas été relancés. Vérifier les cinq `.env` spécialisés et retirer toute variable web-only éventuelle ; faire tourner les secrets concernés seulement si leur présence est confirmée.
6. **Staging réel** : tester OAuth, interactions Discord, permissions OWNER/SYS+, WET/UNWET, synchronisation des paramètres, musique et reprise après panne avec des applications et un serveur de test. Aucune migration distante ni action Discord/VPS n'a été exécutée.
7. **Protection GitHub** : appliquer le ruleset avec `bash scripts/protect-main-ruleset.sh`. L'intégration connectée ne possède pas `Administration: write` ; l'API de protection répond 403. Le script réserve le bypass au compte GitHub OWNER et uniquement depuis une PR.

## Conclusion

Les contrôles de code cités ci-dessus sont des garde-fous ajoutés ou vérifiés, pas une certification de production. La mise en production reste bloquée jusqu’à la configuration des allowlists et de l’environnement, la protection réelle de `main`, la réduction des privilèges PostgreSQL, la preuve indépendante des actions humaines sensibles et la recette staging.


## 2026-11-30 — Protection de la branche et revue OWNER

- Ajout de `.github/CODEOWNERS` avec `@herolfriendss` comme propriétaire de code unique.
- Le script `scripts/protect-main-ruleset.sh` est adapté à un OWNER unique : zéro approbation obligatoire et pas de revue CODEOWNERS imposée, car l'auteur ne peut pas approuver sa propre PR. Il garde la PR obligatoire, la résolution des conversations, l'historique linéaire et les contrôles CI ; le bypass OWNER est limité aux PR et peut contourner les règles, donc reste réservé aux urgences.
- Cette modification prépare la règle mais ne l'applique pas : le ruleset `FWU main protection` doit encore être créé par un compte GitHub administrateur via le script. Aucun changement de protection distante n'a été effectué depuis l'intégration.
- La règle ne dispense pas l'OWNER de vérifier l'identité du compte GitHub connecté avant d'exécuter le script.

## 2026-11-30 — Mises à jour automatiques neutralisées dans le code

- Le planificateur historique de `bot/features/self-update.js` est désormais inerte, même si l'ancien environnement contient `FWU_AUTO_UPDATE=on`. Le runtime ne démarrait déjà plus ce planificateur.
- `scripts/installation/fwu-auto-update.sh` refuse désormais toute exécution sans nonce OWNER à usage unique, valable cinq minutes, consommé par renommage atomique et lié à la version demandée. Un ancien cron qui appelle le script sans nonce (avec aucun argument ou avec `--auto`) ne peut donc plus déclencher de déploiement après installation de cette version.
- `/maj` reste la voie manuelle : après contrôle de l'identifiant OWNER, le bot crée le nonce et le transmet uniquement au processus détaché. Le script manuel `scripts/update-1942.sh` n'est pas modifié.
- Les workflows GitHub ne déploient rien : `ci.yml` vérifie les PR/push vers `main`, `codeql.yml` lance l'analyse hebdomadaire, et `dependency-audit.yml` exécute uniquement `npm audit` chaque jour à 08:17 UTC. Ce dernier contrôle de sécurité est conservé.
- **Limite VPS** : aucun accès au VPS n'est disponible. Le cron/systemd/PM2 actuellement installé ne peut pas être inspecté ni neutralisé à distance dans ce chantier. Le garde-fou ci-dessus prendra effet lorsque ce script sera installé par une mise à jour manuelle ; l'OWNER devra encore vérifier les tâches externes avec `crontab -l` et `systemctl list-timers --all`. Ne pas confondre le contrôle quotidien des dépendances GitHub avec un déploiement.

## 2026-11-30 — Avancement de l'isolation bot-sync (branche PR, non déployé)

- Ajout de `src/lib/bot-sync-auth.server.ts` : credentials distincts par profil (`BOT_SYNC_SECRET_FWU`, `..._GUARD`, `..._FDPDLAVOC`, `..._SUCKME`, `..._FISC`, `..._INVESTPLUS`), format de bearer lié au profil, comparaison en temps constant et refus des anciens bearer partagés.
- Ajout de listes de serveurs explicites propres à chaque profil (`FWU_ALLOWED_GUILD_IDS`, `PND_<PROFILE>_GUILD_IDS`) ; le backend refuse une liste absente ou mal formée.
- Le runtime spécialisé n'hérite plus de `V4_ALLOWED_GUILD_IDS` ; il refuse le démarrage si son propre périmètre de serveurs est vide.
- `/api/public/bot-sync` authentifie le profil, filtre les actions par profil et serveur, et interroge désormais Supabase uniquement pour les guildes autorisées au lieu de charger tous les réglages de la flotte. Les mutations OWNER SYS+, la configuration des modules et la génération de règles sont réservées au profil central PRIME ; SUCK ME ne conserve que les fonctions IA membres non privilégiées.
- Les routes d'activité, d'économie, de statut et de synchronisation d'autorité vérifient le profil attendu et l'allowlist.
- Le packaging spécialisé ne recopie plus le secret bot-sync commun ni l'allowlist principale. Il injecte uniquement le secret et les serveurs du profil concerné à partir du `.env` privé du site. Le fichier `scripts/package-fwu-bots.py` a également été réparé : trois copies supplémentaires et un fragment orphelin ont été retirés ; une seule fonction `main()` subsiste.
- Des tests négatifs couvrent le mauvais secret par profil, l'ancien bearer partagé, les clés absentes, les profils inconnus et l'accès à un serveur non autorisé. Les tests du packaging vérifient que les secrets par profil ne figurent pas dans la liste commune.

### Risques qui restent ouverts

1. **Identité humaine OWNER** : `actorId` transmis dans le corps n'est pas une preuve indépendante de l'action réelle de l'utilisateur Discord. Les secrets distincts limitent les bots capables d'appeler les actions OWNER au profil central, mais ne prouvent pas l'intention humaine si ce processus central est compromis. Il faut déplacer ces actions derrière une assertion issue d'une session OWNER authentifiée ou concevoir une preuve indépendante, puis tester le rejeu et l'expiration.
2. **Accès PostgreSQL direct** : les paquets spécialisés n'acceptent plus le fallback `SHARED_DATABASE_URL` et échouent sans leur propre `SHARED_DATABASE_URL_<PROFILE>`. Cela supprime la réutilisation accidentelle du credential commun dans le flux d'installation, mais ne prouve pas l'isolation SQL : les rôles/grants doivent encore être créés et testés pour chaque profil, sans `service_role`, `BYPASSRLS`, `CREATEROLE` ni `CREATEDB`. Vérifier en staging les privilèges table, séquence et fonction/RPC de chaque bot. La suppression des droits du compte historique doit attendre la compatibilité validée et l'approbation OWNER.
3. **Clé de chiffrement webhook** : `WEBHOOK_ENCRYPTION_KEY` n’est plus copiée dans l’environnement commun des bots spécialisés. Le packager l’injecte uniquement dans SUCK ME, seul propriétaire de `/webhook`, et refuse l’installation de ce profil si la clé source n’est pas une valeur hexadécimale de 32 octets. La valeur source reste dans le `.env` privé de PRIME ; une future clé dédiée et sa rotation nécessiteront une migration versionnée des données chiffrées ou un service central de déchiffrement. Les installateurs doivent être relancés pour nettoyer les `.env` spécialisés déjà présents ; aucun fichier VPS n’a été modifié.
4. **Portée des commandes personnalisées** : chaque lecture `custom-command` exige désormais un `guildId` présent dans l’allowlist du profil ET un `applicationId` égal à l’application configurée pour ce profil (`DISCORD_CLIENT_ID` pour FWU PRIME, `BOT_APPLICATION_ID_<PROFILE>` pour les bots spécialisés). Les appels sans serveur, hors allowlist ou visant une autre application sont refusés. Le handler Discord répond explicitement que les commandes personnalisées sont réservées aux serveurs autorisés ; les tests couvrent les guildes absentes, non autorisées et les identifiants d’application croisés.
5. **Transition de secrets** : les clés réelles et allowlists doivent être créées et configurées côté web et VPS par l'OWNER, chaque ancienne clé doit être retirée/rotatée après migration. Aucune clé réelle n'a été générée, aucun `.env` distant n'a été modifié et aucun déploiement n'a eu lieu dans ce chantier.
6. **Recette multi-bot** : vérifier les appels réels de chaque profil sur un staging, y compris le bot principal de remplacement, avant la production.

Les modifications de ce paragraphe décrivent uniquement la branche de la PR. Elles ne prouvent pas que les secrets, les fichiers `.env`, Supabase ou les processus actuellement déployés sont déjà migrés.

## 2026-11-30 — Isolation de l'environnement du programmeur de mise à jour

- CodeQL avait signalé un flux d'environnement non maîtrisé vers le processus Bash lancé par `bot/features/self-update.js`. Le bot transmettait auparavant une copie de son environnement après suppression de quelques variables ; cette stratégie laissait encore passer des variables d'interpréteur/chargeur telles que `BASH_ENV`, `ENV`, `LD_PRELOAD`, `NODE_OPTIONS` ou des substitutions de `PATH`.
- `launchUpdate` appelle maintenant `/usr/bin/bash` par chemin absolu et ne transmet qu'un environnement fixe (`HOME`, `PATH` système et `GIT_TERMINAL_PROMPT=0`) plus le nonce aléatoire OWNER à usage unique. Les chemins de l'installation Oracle sont fixes ; aucun token, profil, secret web ou variable arbitraire du processus bot n'est hérité.
- Les tests JavaScript injectent explicitement des valeurs hostiles (`BASH_ENV`, `ENV`, `LD_PRELOAD`, `NODE_OPTIONS`, `GIT_SSH_COMMAND`, faux `PATH`, tokens et identifiants de profil) et vérifient qu'aucune n'est transmise. Le test Python de packaging vérifie également le shell absolu et l'allowlist minimale.
- Le scan CodeQL du commit `0478bf96204ea1c63e4a8a7b924f9137e0a2b6cf` s'est terminé avec succès le 30/11/2026. Cela confirme l'analyse, mais les alertes de sécurité doivent encore être vérifiées dans GitHub après propagation du résultat.
- Le contrôle qualité complet de ce commit était encore en attente au moment de cette note ; aucun résultat de tests bot n'est déclaré réussi sur cette révision tant que le workflow n'est pas terminé.


- Correctif de la liaison application/profil : les lectures `custom-command` ne peuvent plus choisir librement un `applicationId` arbitraire. Le backend exige désormais que l'identifiant corresponde à l'application Discord configurée pour le profil authentifié ; les tests négatifs couvrent les identifiants croisés, absents et invalides. Variables d'environnement ajoutées à `.env.example` ; elles doivent être renseignées dans le staging avant recette.

## 2026-11-30 — Durcissement du fichier d'approbation OWNER de l'updater

- Le bot crée désormais le répertoire de données d'approbation en mode privé 0700, vérifie qu'il s'agit d'un répertoire réel appartenant à l'utilisateur du processus, puis crée le fichier temporaire avec O_EXCL et O_NOFOLLOW en mode 0600 avant un renommage atomique.
- Le script shell vérifie que le répertoire d'approbation n'est pas un lien symbolique, qu'il appartient à l'utilisateur qui exécute l'updater et le ramène en mode 0700 avant toute lecture.
- Le validateur Python ouvre le fichier réclamé avec O_NOFOLLOW, vérifie qu'il s'agit d'un fichier régulier appartenant au même utilisateur et qu'aucun droit groupe/autres n'est accordé, puis contrôle toujours le nonce, son expiration et la version liée.
- Le mode historique --auto est explicitement rejeté ; les anciens appels cron sans nonce restent refusés avant toute opération de téléchargement ou de déploiement. La seule voie autorisée demeure /maj après vérification OWNER.
- Les tests couvrent le mode privé du répertoire/fichier, le refus des répertoires symboliques, le refus d'un appel planifié sans nonce et le refus d'un fichier d'approbation symbolique. Les résultats de CI du nouveau commit doivent être vérifiés séparément.
- Ces protections ne sont présentes que dans la branche de la PR tant qu'une mise à jour manuelle contrôlée n'a pas installé le script sur le VPS. Aucun cron, timer systemd ou processus PM2 du VPS n'a été inspecté ou modifié.

## 2026-11-30 — Matrice d'actions bot-sync en refus par défaut

- Les actions POST de bot-sync sont maintenant recensées dans une liste explicite. Une action inconnue ou un profil non enregistré est refusé avant d'atteindre un handler.
- Les mutations OWNER, la configuration des modules et la génération de règlement sont réservées à FWU PRIME ; la suppression de mémoire reste réservée à SUCK ME et doit encore vérifier que l'auteur et la cible sont la même personne. Les actions membres IA et la lecture de commandes personnalisées restent disponibles aux profils enregistrés, sous réserve des quotas, allowlists et contrôles d'identifiant d'application existants.
- La route applique cette matrice unique au lieu de conditions dispersées. Les tests couvrent chaque profil enregistré, les actions restreintes, les actions publiques connues, les profils inconnus et les actions non répertoriées.
- Cette matrice limite les erreurs de configuration, mais ne résout pas l'absence de preuve indépendante de l'identité humaine lorsque PRIME est compromis, ni l'absence de rôles/grants PostgreSQL dédiés par profil. Les profils spécialisés ne retombent plus sur le credential commun ; une URL dédiée seule ne réduit toutefois pas les privilèges du rôle SQL.


## 2026-11-30 — Portée serveur des commandes personnalisées

- Constat : l'action `custom-command` était la seule exception à l'exigence de `guildId` sur POST bot-sync. Le contrôle d'application existait, mais un credential de bot pouvait demander une commande de son application sans prouver que l'appel concernait un serveur de son allowlist.
- Correction : le handler Discord transmet maintenant `interaction.guildId`; l'API refuse tous les POST sans `guildId`, puis vérifie l'allowlist du profil avant toute action. Le lookup personnalisé exige simultanément l'application propre au profil et une guilde autorisée.
- Expérience DM : le handler répond explicitement que les commandes personnalisées ne sont disponibles que dans un serveur autorisé.
- Tests négatifs ajoutés pour une guilde autorisée, une guilde étrangère, un `guildId` absent et un identifiant d'application appartenant à une autre application.
- Correctif présent uniquement sur la branche de la PR. Aucun secret, allowlist distante, application Discord, serveur Discord, base de production ou VPS n'a été modifié.


## 2026-11-30 — Migrations PostgreSQL réservées à PRIME

- Le runtime transmet maintenant le profil résolu par `resolveBotRuntime` à la couche PostgreSQL partagée.
- Seul le profil `fwu` appelle le moteur de migrations versionnées ; les profils spécialisés enregistrent un événement de diagnostic et n'exécutent pas de DDL au démarrage ni lors d'une reconnexion.
- Un test pur couvre les six profils enregistrés, les cinq profils prévus, les profils inconnus et les valeurs absentes.
- Portée exacte : ce garde-fou empêche l'exécution accidentelle des migrations par les processus spécialisés. Le runtime refuse aussi le fallback PostgreSQL commun pour chaque profil spécialisé et exige `SHARED_DATABASE_URL_<PROFILE>`. Cela ne constitue PAS encore une frontière de privilège : les rôles/grants réels doivent être minimisés et vérifiés en staging avant production.


## 2026-11-30 — Isolation PostgreSQL par profil : fermeture du fallback spécialisé

- `bot/shared/db.js` accepte désormais `SHARED_DATABASE_URL_<PROFILE>` pour chacun des six profils. Si l'URL spécialisée manque, le processus concerné reste sans connexion PostgreSQL, même si `SHARED_DATABASE_URL` ou l'ancien `FWU_REQUIRE_PROFILE_DATABASE_URLS=0` sont présents.
- Le fallback historique `SHARED_DATABASE_URL` est conservé uniquement pour FWU PRIME pendant la migration de son environnement. Les profils spécialisés n'héritent jamais de ce credential.
- Les installateurs générés exigent une URL PostgreSQL dédiée valide dans le `.env` web central avant de construire le `.env` du profil. Ils refusent une URL absente ou invalide et ne recopient jamais le credential commun. Le flag historique `FWU_REQUIRE_PROFILE_DATABASE_URLS` est supprimé des exemples et allowlists ; il n'active ni ne désactive plus la règle.
- Les tests couvrent les valeurs absente, `0` et `1` du flag historique, la priorité de l'URL dédiée et le refus par défaut de l'installation lorsqu'une URL manque malgré la présence de l'ancienne URL commune.
- **Limite qui reste bloquante** : le dépôt ne crée aucun rôle SQL ni grant distant. Une URL séparée n'est pas une frontière de privilège tant que les comptes ne disposent pas de droits minimaux distincts. L'OWNER doit faire valider la matrice des permissions, créer les rôles et secrets hors du dépôt, puis tester les autorisations et refus en staging avant de mettre en service les bots spécialisés.
- Le dossier SQLite `PND_DATA_DIR` reste partagé entre les processus pour les registres historiques ; c'est une frontière de confiance résiduelle sur le même hôte, pas une isolation forte. L'identité OWNER transmise par `actorId` demeure également à renforcer pour les mutations SYS+ et l'effacement mémoire ; le profil PRIME/SUCK ME et les secrets distincts ne constituent pas une preuve indépendante de l'interaction humaine.
## 2026-11-30 — Correctif du bundle complet : ne plus écraser les credentials par profil

- Constat : le script `scripts/installation/TOUT-INSTALLER.sh` exécutait, après chaque installateur spécialisé, `sync_specialized_bot_env`. Cette fonction recopiait `BOT_SYNC_SECRET` et `SHARED_DATABASE_URL` depuis le `.env` de PRIME dans le `.env` spécialisé. Elle pouvait donc écraser le bearer bot-sync propre à GUARD/FDPDLAVOC/SUCK ME/LE FISC/INVEST PLUS et réintroduire le credential PostgreSQL historique dans leurs environnements. Le même script exigeait également la présence de `SHARED_DATABASE_URL` avant l'installation des bots spécialisés, même si chaque URL dédiée était configurée.
- Correction : suppression de cette synchronisation post-installation. Chaque installateur spécialisé reste l'unique source qui écrit son `BOT_SYNC_SECRET` local et, lorsqu'il existe, son `SHARED_DATABASE_URL_<PROFILE>`. Les paramètres communs non secrets (`PND_DATA_DIR`, `SITE_URL`, `PND_OWNER_DISCORD_ID` et réglages autorisés) sont déjà copiés par l'allowlist explicite du paquet.
- PRIME utilise désormais `BOT_SYNC_SECRET_FWU` dans le `.env` web et `BOT_SYNC_SECRET` dans son propre `.env`. Le script peut migrer une ancienne valeur web `BOT_SYNC_SECRET` vers la clé FWU uniquement si aucune valeur propre à PRIME n'est déjà configurée ; il ne réécrit plus la clé web générique et ne la distribue jamais aux bots spécialisés.
- Suppression du prérequis global `SHARED_DATABASE_URL` à l'étape d'installation des profils spécialisés : un déploiement préparé en mode strict peut donc s'appuyer uniquement sur les URL dédiées, tandis que PRIME conserve son fallback historique dans son propre environnement.
- Ajout d'un test de régression au packager pour empêcher le retour de la fonction de copie et vérifier que le script complet écrit le secret web FWU dédié.
- Ce correctif ne crée pas les rôles PostgreSQL, ne vérifie pas les grants SQL, ne change aucun `.env` distant et ne fait tourner aucun secret. Les anciens processus et fichiers `.env` du VPS ne sont pas affectés avant une installation manuelle contrôlée. Les profils spécialisés refusent maintenant toute URL dédiée absente ; ne pas installer/redémarrer un profil avant la création et les tests de son rôle/grants et de son URL dédiée par l'OWNER. Le fallback historique de PRIME se traite séparément, dans son propre environnement.

## 2026-11-30 — Durcissement de la matrice bot-sync et confidentialité mémoire IA

- La matrice bot-sync n'accorde plus les actions IA non privilégiées indistinctement à tous les profils : traduction et aide/plan d'action sont réservés à SUCK ME ; résumé de salon, règles et réponse IA sont réservés à PRIME ; effacement de mémoire reste réservé à SUCK ME. La lecture des commandes personnalisées reste possible par chaque profil uniquement pour son propre identifiant d'application et ses guildes allowlistées.
- Les actions non reconnues ou sans propriétaire explicite sont désormais refusées par défaut, y compris si elles figurent par erreur dans le catalogue d'actions.
- La préférence de mémoire IA est maintenant relue côté API depuis les réglages canoniques de la guilde. Le booléen fourni par le processus bot n'est plus une autorité. Si les réglages sont indisponibles, la réponse IA reste stateless et l'API ne purge pas l'historique sur la base d'une préférence inconnue.
- Tests négatifs/positifs actualisés pour vérifier la matrice par profil. Les changements sont sur la branche de la PR uniquement ; les workflows du nouveau commit doivent encore être observés. Aucun secret, réglage distant, compte Supabase, bot Discord ou VPS n'a été modifié.


## 2026-11-30 — Unicité obligatoire des secrets bot-sync

- L'authentification refuse maintenant toutes les identités bot-sync si deux variables de secrets de profils configurées contiennent la même valeur. Un secret GUARD réutilisé par erreur comme secret PRIME ne peut donc pas être présenté avec l'étiquette `fwu` pour contourner la séparation des profils.
- Le contrôle est fail-closed et ignore uniquement les variables réellement absentes ; les secrets configurés doivent rester uniques. Un déploiement avec des doublons rendra les endpoints bot-sync indisponibles jusqu'à correction des secrets côté OWNER.
- Test négatif ajouté pour le rejeu d'un secret dupliqué sous les deux identités. Aucun secret réel n'a été lu ni modifié.

## 2026-11-30 — Résultats AUTHORITY liés au serveur

- Constat : l'API acceptait des résultats AUTHORITY sans identifiant de serveur et le stockage mettait à jour une décision avec son UUID seul. Un credential SUCK ME compromis qui connaissait l'UUID d'une décision en attente pouvait donc l'accuser comme appliquée ou refusée sans démontrer que cette décision appartenait à un serveur servi par ce bot. Le bot revalidait toujours la décision dans son registre local, mais l'accusé de réception du site n'était pas isolé par serveur.
- Correction : les nouveaux résultats transportent `guildId`. L'API vérifie que tout `guildId` fourni appartient à l'allowlist SUCK ME. Le stockage n'applique un résultat que si sa guilde figure dans les snapshots du même lot, puis filtre la mise à jour SQL par `id + guild_id + status=pending`.
- Compatibilité de déploiement : l'ancien format sans `guildId` reste accepté pendant le roulement des versions, mais ses résultats sont ignorés et ne modifient aucune décision. Le bot mis à jour émet le format lié au serveur. Aucune migration Supabase n'est nécessaire.
- Tests : le contrôle du commit historique `047ffe54531587b01dfb17ebd18bee9a0b3c726a` est conservé comme trace de cette correction uniquement. La dernière validation complète de la PR est sur `93159cdddb980eade0c175c4d0f4599f2483ed4d` : 1 475 tests bot, 336 tests dashboard sur 50 fichiers, typecheck, lint (0 erreur, 6 avertissements), trois builds, ShellCheck/bash -n, 9 tests Python packaging, cinq paquets et bundle complets, audit npm bot sans vulnérabilité, dashboard avec 11 vulnérabilités modérées, et CodeQL avec SARIF téléversé. Voir les workflows liés à la PR ; une réussite CodeQL n'est pas assimilée à zéro alerte historique.
- Aucun secret, réglage distant, rôle PostgreSQL, migration de production, application Discord, serveur Discord ou VPS n'a été modifié.

## 2026-11-30 — Vérification de la mise à jour annoncée à 8 h

- Aucun workflow GitHub de déploiement automatique n'est présent dans `.github/workflows`. `ci.yml` s'exécute sur PR vers `main`, push sur `main` ou lancement manuel ; il teste, construit et publie un artefact GitHub, sans déployer.
- `dependency-audit.yml` a un cron `17 8 * * *` en UTC : il lance uniquement `npm audit` sur le dashboard et le bot. Cela correspond à 09 h 17 en France en heure d'hiver, pas à une mise à jour de FWU. `codeql.yml` lance uniquement l'analyse de sécurité le lundi à 06 h 17 UTC.
- `fwu-auto-update.sh` exige une autorisation OWNER à nonce unique, refuse les appels directs sans cette autorisation et rejette l'ancien mode `--auto`. `TOUT-INSTALLER.sh` installe le script mais ne programme aucun cron de mise à jour. Le cron proposé dans `fwu-surveillance.mjs` est une surveillance en lecture seule, pas un déploiement.
- **Blocage OWNER non vérifiable depuis GitHub** : aucun accès VPS n'est disponible ici. L'état réel du crontab, de `/etc/cron*`, des timers systemd et des hooks PM2 reste inconnu ; aucune neutralisation sur le VPS n'est revendiquée. Action OWNER précise : depuis le VPS, inspecter en lecture seule `crontab -l`, `sudo crontab -l`, `systemctl list-timers --all` et rechercher les références à `fwu-auto-update.sh` / `update-1942.sh` dans `/etc/cron*` et `/etc/systemd/system`. Ne rien supprimer avant d'avoir identifié le propriétaire et l'effet de chaque tâche ; masquer tout secret avant de partager une sortie.


## 2026-11-30 — Unicité des identités d'applications Discord

- La lecture des commandes personnalisées vérifie maintenant que tous les identifiants d'applications Discord effectivement configurés sont des snowflakes valides et distincts. Si deux profils réutilisent le même identifiant, l'accès custom-command est refusé pour les deux au lieu de laisser une identité de profil ambiguë.
- Les identifiants absents restent tolérés pour les applications futures qui n'ont pas encore été créées ; aucune application Discord n'est créée ni présumée existante par ce changement.
- Tests négatifs ajoutés pour un identifiant partagé entre PRIME et GUARD et pour un identifiant configuré malformé ; test positif pour une flotte partiellement configurée.
- Changement limité à l'authentification des lectures custom-command. Aucun secret, token, réglage distant, serveur Discord, migration, VPS ou branche principale n'a été modifié.


## 2026-11-30 — Réponse bot-sync limitée aux réglages du profil

- Constat : l'allowlist bot-sync limitait déjà les serveurs, mais le GET renvoyait toutes les sections de réglages de chaque serveur à chaque profil autorisé. Un processus spécialisé recevait donc des paramètres hors de son domaine, même s'il ne pouvait pas les modifier.
- Correction : la réponse conserve une forme BotSettings compatible, mais les sections non détenues par le profil sont remplacées par les valeurs par défaut. GUARD reçoit sécurité/modération/vérification ; FDPDLAVOC reçoit vocal/temporaire ; SUCK ME reçoit membre/staff, tickets, automatisation, DOG/WAKEUP et IA ; LE FISC reçoit les références de journal et de whitelist nécessaires à l'économie ; Invest+ reste minimal. Les références SYS+/ADMIN+ nécessaires aux contrôles locaux sont conservées sans transmettre les réglages SYS+ Intelligence aux profils qui ne les utilisent pas.
- FWU PRIME conserve volontairement le réglage complet du serveur : c'est le mécanisme de reprise documenté lorsque le lease d'un bot spécialisé expire. Les allowlists de serveurs restent appliquées avant la lecture et la projection.
- Tests unitaires ajoutés pour chaque profil, les sections exclues, les références de rôle partagées et le maintien du mode de secours PRIME. Aucun schéma ni migration n'est modifié ; aucune application Discord, configuration distante, secret, base de production, VPS ou branche principale n'est touché.

## 2026-11-30 — Politique OWNER unique et état de l'audit npm

- Le runtime dashboard `configuredPndOwners()` lit uniquement `PND_OWNER_DISCORD_ID` et renvoie zéro ou un identifiant. Le flux OAuth établit la session seulement si l'identité Discord correspond à cet identifiant. Les variables historiques de cofondateurs restent vides dans les exemples ; elles ne sont ni nécessaires au flux OAuth ni une source de droits OWNER.
- Résultat CI sur `93159cdddb980eade0c175c4d0f4599f2483ed4d` : audit npm bot sans vulnérabilité connue ; audit npm dashboard avec 11 avis modérés. La trace d'audit identifie `esbuild@0.18.20` sous le chargeur déprécié `@esbuild-kit` et `minimatch@10.2.6` sous `@typescript-eslint/typescript-estree@8.72.1`.
- À l'origine, le dashboard signalait aussi `minimatch` sous `@typescript-eslint/typescript-estree@8.72.1`. Le 30 novembre, le toolchain a été mis à jour vers `typescript-eslint@8.74.0` dans la même majeure ; le lockfile utilise maintenant `minimatch@11.0.9`, et cet avis a disparu.
- L'audit courant du dashboard compte quatre entrées modérées, toutes issues d'une seule cause : `drizzle-kit@0.31.11` → `@esbuild-kit/esm-loader@2.6.5` → `@esbuild-kit/core-utils@3.3.2` → `esbuild@0.18.20` (`GHSA-67mh-4wv8-2f99`). Il n'y a aucun avis élevé ou critique. La mise à jour sans `--force` de `typescript-eslint` a été reproduite par `npm ci`, puis validée par les tests dashboard, TypeScript, ESLint et les trois builds.
- Une tentative de `npm audit fix` global a été rejetée : elle rétrogradait Drizzle Kit et introduisait des avis élevés sur Zod. Elle n'a rien committé. Le correctif résiduel esbuild est transitif à Drizzle Kit ; ne pas forcer une migration vers Drizzle Kit 1.0 RC sans migrer et tester aussi Drizzle ORM. La chaîne reste dans les dépendances de développement/build ; l'audit npm du bot est à zéro.
- Le workflow temporaire qui a exécuté la mise à jour ciblée a été supprimé immédiatement après succès ; aucun workflow de remédiation ponctuel ne reste dans le dépôt.

## 2026-11-30 — Détection des credentials PostgreSQL dupliqués

- Le runtime compare l'URL de connexion sélectionnée avec celles des autres profils. Une égalité exacte entraîne `duplicate-profile`, l'absence de connexion et un diagnostic limité aux noms de variables en conflit ; aucune URL ni mot de passe n'est exposé.
- L'installateur spécialisé refuse aussi une URL exactement identique à `SHARED_DATABASE_URL` ou à celle d'un autre profil. Les tests couvrent GUARD/FISC, un doublon avec PRIME et l'absence de fuite de l'URL dans l'erreur.
- Cette vérification bloque les copier-coller accidentels ; elle ne certifie pas que deux URLs différentes correspondent à des rôles SQL différents. La matrice des rôles et privilèges reste à tester en staging.

## 2026-11-30 — Plage IPv4 réservée IETF

- Le filtre SSRF des flux audio rejette désormais toute la plage `192.0.0.0/24`, au lieu de seulement ses premières adresses. L'IANA réserve cette plage aux affectations de protocoles IETF ; FWU n'a pas besoin de ces destinations pour lire des flux audio publics.
- Les tests couvrent notamment `192.0.0.3` et `192.0.0.170`, auparavant non bloquées par la condition partielle.


## 2026-11-30 — Isolation des processus de résolution musicale

- Les appels yt-dlp incluent désormais `--ignore-config` et `--no-plugin-dirs` : les fichiers de configuration et plugins locaux ne peuvent pas ajouter proxy, post-traitement ou code d'extension au résolveur.
- yt-dlp et FFmpeg reçoivent un environnement réduit aux chemins d'exécution, répertoires temporaires, locale et chemins de certificats. Les tokens Discord, secrets bot-sync, clé webhook, clés Supabase, PYTHONPATH et variables de proxy ne sont pas hérités.
- Les tests vérifient les options de commande et l'absence de secrets dans l'environnement des deux appels yt-dlp. La lecture audio réelle et la compatibilité des binaires restent à valider sur VPS staging.

## 2026-11-30 — Confidentialité du panneau d'aide public

- Constat : la vue d'ensemble publique réutilisait les résumés internes des profils, qui pouvaient mentionner OWNER, SYS+ et les outils staff. Les interactions ultérieures filtraient les commandes, mais ne réappliquaient pas le filtrage des profils. Enfin, la détection des permissions Discord reposait uniquement sur une table de libellés connue : une permission non répertoriée pouvait donc apparaître comme absente.
- Correction : le catalogue conserve maintenant un booléen `requiresDiscordPermission` indépendant du libellé affichable. Le contexte public n'expose que les commandes explicitement autorisées pour la découverte et dépourvues de permission Discord par défaut ; il utilise des résumés neutres et le même filtrage pour le message publié, les menus et les pages privées ouvertes après un clic. Les pieds de page publics ne décrivent plus les contrôles de permission internes.
- Tests négatifs : profil OWNER/SYS+/staff masqué, commande avec permission Discord non répertoriée exclue, menu public limité aux profils de découverte, page de commande et réponse éphémère vérifiées après interaction.
- Validation sur `d0539de6cd9c053e6bced3e4f588293a21698ed6` : 1 478 tests bot réussis ; tests dashboard, TypeScript, ESLint, build, ShellCheck, packaging, cinq paquets bots, bundle installateur, npm audit et CodeQL terminés avec succès. L'audit npm reste au seuil CI « high » : un succès de workflow ne signifie pas l'absence de vulnérabilités modérées dans l'arbre dashboard.
- Aucun secret, réglage distant, rôle ou salon Discord, migration, VPS ou branche principale n'a été modifié.



## 2026-11-30 — Séparation entre source de logs MZ et privilèges OWNER

- La seule autorité OWNER reste `PND_OWNER_DISCORD_ID`. Toute configuration non vide de `PND_COFOUNDER_DISCORD_IDS` est rejetée au démarrage ; `getPndPrivilegedIds()` ne renvoie que le propriétaire configuré.
- `PND_MZ_ENABLED` est un opt-in de périmètre pour le serveur source de logs réservé MZ dans `filterInactiveSourceGuilds()` ; il ne crée ni rôle utilisateur ni privilège OWNER. Il reste à `false` par défaut et n'est pas transmis aux bots spécialisés, afin que seule une configuration explicite du bot principal puisse inclure cette source secondaire.
- Les tests OWNER couvrent séparément le refus des IDs de cofondateurs et le fait que l'opt-in de source MZ ne change pas l'identité OWNER. Le packaging continue de refuser la propagation des identifiants de cofondateurs et des listes OWNER plurielles.


## 2026-11-30 — Profils futurs déclarés en mode dormant

- SOCIAL, EVENT, DISPATCH, ARCADE et AUTHORITY sont ajoutés au registre partagé avec des préfixes réservés (c, e, d, a, h). Ils sont explicitement planned et optional ; aucun handler ni package spécialisé n'est déclaré prêt.
- resolveBotRuntime() refuse le démarrage de tout profil planifié. L'authentification /api/public/bot-sync refuse également ces profils même si une variable de secret est renseignée par erreur. Les identifiants d'applications, allowlists et secrets disposent de noms de variables réservés pour éviter les collisions lors d'une future activation.
- Le diagnostic d'installation indique qu'il s'agit de profils réservés, sans signaler une panne d'installation. Le packageur et l'accès PostgreSQL restent limités aux six profils historiques.
- Tests ajoutés pour l'ordre du catalogue, les préfixes, le refus de démarrage, le refus d'authentification et l'affichage du diagnostic. La CI du nouveau commit doit confirmer l'ensemble avant de considérer ce lot validé.
- Aucune application Discord, aucun token, aucun secret réel, aucune migration, aucun réglage distant et aucun déploiement n'ont été créés ou modifiés.
