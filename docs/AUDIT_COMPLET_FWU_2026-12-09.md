# Audit intégral FWU — 9 décembre 2026

**Dépôt :** herolfriendss/fwu-bot  
**Branche auditée :** main  
**HEAD audité :** 6fa1091f2e2c852c59340d6905ec76733e2c12e9  
**Dernier commit de main :** fusion de la PR #253, 7 décembre 2026 à 02:27 UTC  
**Mission :** issue #266 — audit documentaire et technique, sans modification applicative ni action en production.

> **Conclusion exécutive.** FWU est devenu un écosystème multi-profils cohérent, doté d'une vraie couche de contrôle des accès, d'un moteur de quotas partagé, de mécanismes de surveillance, d'une console OWNER et d'une chaîne CI assez complète. Le dépôt contient 11 profils et 202 commandes slash racines dans la matrice générée. En revanche, « présent dans le code », « validé par les tests », « déployé », « connecté à Discord » et « essayé sur un serveur réel » restent cinq états différents. Les preuves consultées ne permettent pas d'affirmer que les 11 applications sont actuellement opérationnelles. Deux chemins sensibles méritent une correction prioritaire : la hiérarchie des cibles pour la modération native au clic droit, qui n'est pas encore présente dans main, et la reconnaissance des rôles Tier 0 lorsque PostgreSQL n'est pas disponible au moment où le bot initialise son cache. Les correctifs correspondants sont encore dans des PR non fusionnées ; l'une échoue actuellement dans la CI.

## 1. Périmètre, méthode et limites

L'audit repose sur l'inventaire récursif du dépôt (1 762 entrées au HEAD consulté), puis sur la lecture ciblée des points d'entrée et des modules critiques de bot, du registre de profils, du catalogue et de la matrice de commandes, des couches SQLite/PostgreSQL/Supabase, des routes publiques et OWNER, des scripts de déploiement, sauvegarde et packaging, des workflows GitHub Actions et des PR récentes. Les documents principaux consultés comprennent AGENTS.md, README.md, DECISIONS.md, FWU_V3_V4_MASTER_TRACKER.md, FWU_RAPPORT_FINAL.md, FWU_SESSION_HANDOFF.md, MULTI_BOTS_FWU.md, docs/V2_COMPLETUDE.md, docs/CONSOLE.md, docs/SAUVEGARDES.md, docs/LOGS_V2.md, docs/AUDIT_MISSION_2026-12-05.md et docs/SECURITY_AUDIT_2026-11-29.md.

Les 11 profils et leurs catalogues ont été comparés à la matrice générée. Les contrôles de sécurité ont suivi les chemins sensibles identifiables dans le code : hiérarchie et paliers, garde des rôles, Tier 0, modération native, quotas, authentification des interactions, bot-sync, session OWNER et ordres distants de redémarrage. La vérification GitHub porte sur main, les workflows du HEAD, les PR ouvertes pertinentes et leur état de fusion/CI.

**Limites importantes :**
- Cet audit est statique et fondé sur le dépôt GitHub. Aucun accès opérationnel à Discord, au VPS Oracle/PM2, à Render ou au projet Supabase de production n'a été utilisé.
- Aucun test n'a été lancé sur les secrets de production, aucun bot n'a été arrêté/redémarré et aucune migration, permission Discord ou configuration serveur n'a été changée.
- Les états runtime consignés dans les rapports datent du 5 décembre 2026. Ils ne constituent pas une mesure de l'état réel du 9 décembre.
- Les API GitHub consultées ont refusé l'accès aux endpoints de protection de branche/règles avec HTTP 403. La protection effective de main n'a donc pas pu être confirmée.
- L'inventaire du dépôt est complet, mais cette revue n'est pas une lecture ligne par ligne de chacun des 1 762 éléments. Les constats portent sur les modules et chemins critiques indiqués ; les tests staging réels restent nécessaires.

## 2. État de main et architecture générale

### 2.1 Référence de code

Le HEAD de main est 6fa1091f2e2c852c59340d6905ec76733e2c12e9. Il correspond à la fusion de la PR #253, consacrée à l'audio : volume traité par FFmpeg et conversion des réponses vocales en Ogg/Opus sans dépendance de décodage Opus supplémentaire. Le dernier commit de main est daté du 7 décembre à 02:27 UTC. L'activité du 9 décembre observée dans GitHub concerne notamment la branche de la PR #263 ; elle ne signifie pas que main a été poussée ce jour-là.

### 2.2 Les couches du projet

Le dépôt rassemble quatre ensembles :

1. **Bot Discord :** code Node.js 24 et discord.js. bot/index.js est le point d'entrée de la Gateway et le répartiteur principal ; il assemble les commandes slash/préfixées, les événements Discord, les tâches planifiées et les systèmes spécialisés. Les fonctionnalités sont réparties dans des modules à la racine de bot/, puis dans features/, systems/, guard/, music/, casino/ et shared/.
2. **Flotte :** src/lib/bot-profiles.ts définit les 11 profils, leurs identifiants, leurs variables de jeton, leurs allowlists et leur rôle fonctionnel. bot/bot-runtime.js choisit le profil au démarrage et gère des baux de domaine pour éviter que deux processus traitent simultanément le même domaine. Les baux SQLite ont un TTL de 60 secondes et sont renouvelés toutes les 20 secondes. PRIME récupère les domaines sans détenteur dédié.
3. **Site et console :** application TanStack Start/React/TypeScript, avec routes serveur et API. La console OWNER consomme les statuts transmis par les bots et dépose un ordre explicite de redémarrage individuel.
4. **Données et synchronisation :** SQLite locale pour l'état durable du bot et une partie des données métier ; PostgreSQL partagé pour les quotas, sanctions, paliers et audits ; Supabase pour l'état exposé au site, les statuts runtime, les instantanés, les paramètres et les ordres de contrôle.

**Point d'architecture à surveiller :** bot/index.js fait environ 211 Ko. Il concentre encore beaucoup de branchements et d'orchestration. Les modules existent, mais le point d'entrée reste une zone fortement couplée : une modification de routage ou d'initialisation peut avoir des effets sur plusieurs profils. La priorité n'est pas de réécrire le bot, mais de préserver les contrats communs et de découpler progressivement les routeurs et schedulers lors de changements ciblés.

### 2.3 Flotte et runtime

La présence d'un profil dans le registre signifie que le code sait le sélectionner et lui attribuer un catalogue. Cela ne prouve ni l'existence d'un jeton valide, ni l'installation de l'application sur un serveur, ni la connexion Gateway, ni le fonctionnement réel des commandes. Le registre marque six profils comme facultatifs : Invest +, SOCIAL, EVENT, DISPATCH, ARCADE et AUTHORITY. Les cinq profils cœur sont PRIME, GUARD, FDPDLAVOC, SUCK ME et LE FISC.

Le runtime empêche un profil déclaré comme futur/inactif de démarrer et exige un jeton spécifique pour les profils spécialisés. Les préfixes sont centralisés dans un fichier partagé et validés contre les collisions. Le relais de journaux est persistant : les autres profils déposent les événements pour publication par le bot central, avec file plafonnée à 5 000 éléments, âge maximal de 24 heures et trois tentatives. Les pertes sont comptabilisées par motif.

Les contrôles Gateway couvrent le délai de démarrage (2 minutes), les déconnexions prolongées (5 minutes) et une série de pauses croissantes de redémarrage. Après cinq échecs consécutifs, un code d'arrêt dédié évite une boucle PM2 infinie. La limite quotidienne de sessions Discord est reconnue et entraîne une attente jusqu'au reset annoncé, plutôt qu'une succession de reconnexions inutiles.

## 3. Inventaire des 11 applications

Les rôles fonctionnels ci-dessous sont définis par le registre et le code. Les colonnes de couverture proviennent de docs/V2_COMPLETUDE.md, généré par bot/scripts/completeness-matrix.mjs. « Tests » signifie que le nom de la commande est repéré dans au moins un fichier de test ; cela ne prouve pas une couverture fonctionnelle exhaustive ni une validation Discord réelle.

| Profil | Catalogue | Rôle principal | Commandes repérées en test | Logs typés | Réglages /setup |
|---|---:|---|---:|---:|---:|
| FWU PRIME | 27 | Centre OWNER, SYS+, permissions, modération, supervision et outils généraux | 26/27 | 7/27 | 1/27 |
| GUARD | 27 | Protection, raid, automod, anti-nuke, quarantaine, sanctions lourdes | 27/27 | 13/27 | 1/27 |
| FDPDLAVOC | 26 | Musique, radio, vocaux temporaires, accès et opérations vocales | 26/26 | 10/26 | 1/26 |
| SUCK ME | 50 | Outils staff/membres, rôles, DOG, MENOTTE, WAKEUP, LOCKNAME, tickets, IA et communauté | 49/50 | 25/50 | 2/50 |
| LE FISC | 30 | Économie PND, banque, métiers, entreprises, fiscalité, casino et cartes | 30/30 | 1/30 | 0/30 |
| Invest + | 3 | Formules et abonnements, espaces privés et administration | 3/3 | 0/3 | 0/3 |
| SOCIAL | 14 | Profils, bio, réputation, familles, clans et vie communautaire | 14/14 | 2/14 | 0/14 |
| EVENT | 14 | Événements, inscriptions, saisons, giveaways, quêtes et animations | 14/14 | 0/14 | 1/14 |
| DISPATCH | 5 | Tickets, candidatures, suggestions et coordination staff | 5/5 | 1/5 | 0/5 |
| ARCADE | 5 | Mini-jeux, duels, défis et tournois | 5/5 | 0/5 | 0/5 |
| AUTHORITY | 1 | Demandes de dérogation soumises à l'OWNER et historique | 1/1 | 0/1 | 0/1 |
| **Total** | **202** | | **200/202** | **59/202** | **6/202** |

### 3.1 Lecture de la matrice

- Les 202 commandes racines du catalogue apparaissent toutes dans l'aide. 200 sont détectées par au moins un test ; deux ne sont pas repérées par cette règle de génération.
- La couverture des journaux typés est faible à l'échelle du catalogue : 59 commandes sur 202 sont repérées comme journalisant avec une catégorie.
- Six commandes seulement sont détectées comme disposant d'un réglage dans /setup. Plusieurs profils ont donc encore une configuration distribuée dans les commandes, les variables d'environnement ou des réglages historiques.
- La matrice automatise une recherche de symboles et de fichiers ; elle peut sous-détecter une journalisation indirecte ou une configuration réalisée ailleurs. Ces chiffres sont des indicateurs de complétude, pas une preuve d'absence de toute trace.

### 3.2 Fonction par profil et écarts fonctionnels

- **PRIME :** centre général, identité OWNER, administration SYS+, commandes de modération, santé et aide. Les commandes sont en priorité slash. Il reste à compléter la couverture des réglages et des logs, et à tester l'ensemble du parcours en serveur de staging.
- **GUARD :** défense du serveur, modération lourde et prévention des abus : ban/kick, purge, lock, GuildGuard, vérification, automod, raid, anti-nuke et quarantaine. Le catalogue est couvert par la matrice de tests, mais les validations Discord dépendent des permissions effectivement accordées à l'application.
- **FDPDLAVOC :** moteur musical YouTube/SoundCloud, radio, vocaux privés/temporaires, accès individuels et déplacements. Le guide bot/music/README.md précise les dépendances système FFmpeg avec libopus et yt-dlp. Spotify n'est pas une source de flux prise en charge ; les vidéos privées, géobloquées ou soumises à connexion ne sont pas garanties. L'audit fonctionnel du 5 décembre signale encore l'absence de réservations vocales anticipées et de groupes vocaux.
- **SUCK ME :** centre d'outils staff et membre : rôles, DOG (laisse), MENOTTE, WAKEUP, WOUAF, LOCKNAME, Anti-Move, tickets, annonces, automatisations, IA et journaux. Le planificateur de sanctions à une date future était encore noté absent dans l'audit fonctionnel du 5 décembre.
- **LE FISC :** monnaie PND, soldes, banque, jobs, entreprises, marché, impôts, prêts, casino, cartes et échanges. L'audit du 5 décembre relevait encore les factures et faillites simulées absentes, et une comptabilité d'entreprise limitée aux soldes plutôt qu'à un bilan.
- **Invest + :** le nom de profil décrit les investissements PND et abonnements, mais docs/INVEST_PLUS.md établit que le bot gère principalement des formules/abonnements, tandis que les investissements virtuels sont dans LE FISC. La spécification produit doit être clarifiée par l'OWNER avant d'étendre ce module.
- **SOCIAL :** profils, bio, réputation, familles, clans, couleurs, AFK et anniversaires.
- **EVENT :** événements, inscriptions, giveaways, saisons, académies, récompenses et animations. L'audit du 5 décembre relevait les équipes et les résultats d'événements absents ; la vue calendrier restait limitée à des listes.
- **DISPATCH :** tickets, candidatures, suggestions, outils staff et routage des demandes.
- **ARCADE :** jeux, défis, classements et tournois.
- **AUTHORITY :** flux de demandes de dérogation et décisions OWNER, avec historique. Il ne faut pas assimiler ce bot à une délégation générale de pouvoirs : le code limite les actions et durées autorisées.

### 3.3 Etat runtime réel : ce qui peut être affirmé

Le dernier tableau runtime historique intégré dans FWU_RAPPORT_FINAL.md est daté du 5 décembre 2026 à 16:02 UTC : il indiquait neuf applications connectées et installées sur onze ; PRIME avait un processus actif mais était déconnecté de Discord, et EVENT avait un jeton refusé et n'était pas installé sur le serveur. Le document indiquait que GUARD et LE FISC avaient leurs rôles SQL dédiés prêts à appliquer, et que plusieurs validations OWNER restaient à effectuer.

Ce snapshot est trop ancien pour décrire le 9 décembre. Aucun nouveau relevé provenant du VPS ou de Discord n'a été effectué pour cet audit. **L'état de connexion/installation actuel des onze applications est donc inconnu à la date du présent rapport.**

## 4. Données, migrations et isolation

### 4.1 SQLite bot

bot/database.js et bot/data-dir.js utilisent SQLite fourni par Node, dans un répertoire durable configurable par PND_DATA_DIR. En flotte, les processus utilisent le même répertoire de données : économie PND, état local et autres données partagées sont ainsi visibles entre bots. Le mode WAL, les transactions et les verrous SQLite sont utilisés pour les accès concurrents.

L'économie conserve une source de vérité SQLite et un journal de mouvements ; le site consomme des instantanés plutôt que de réécrire les soldes. Cette séparation évite de transformer Supabase en seconde source de vérité pour le portefeuille.

**Risque opérationnel :** le répertoire commun est une dépendance forte. Un mauvais PND_DATA_DIR, un dossier supprimé, une permission Linux incorrecte ou plusieurs installations pointant vers des chemins différents peuvent produire un état divergent. Il faut vérifier ce chemin et ses droits pour chaque processus PM2 sur le VPS.

### 4.2 PostgreSQL partagé des bots

bot/shared/db.js résout les identifiants par profil. PRIME conserve le rôle propriétaire du schéma et applique les migrations versionnées ; les profils spécialisés doivent disposer d'une URL dédiée SHARED_DATABASE_URL_<PROFIL>. Le code refuse les connexions réutilisant la même chaîne entre profils. bot/shared/privileges.js définit des groupes de privilèges minimaux ; les tests vérifient que les permissions correspondent aux tables des migrations et que les bots spécialisés ne peuvent pas modifier certaines configurations SYS+ ou effacer les preuves d'audit.

Sept migrations versionnées sont présentes dans bot/shared/migrations (001 à 007) pour l'initialisation, la rétention, les gels staff, les alertes d'abus et les quotas d'action. Les migrations sont appliquées dans une transaction avec verrou consultatif PostgreSQL pour éviter deux exécutions concurrentes.

Le script deploy/oracle/install-profile-db-roles.sh est ré-exécutable et crée/configure les rôles spécialisés ainsi que les variables d'environnement dédiées. Il modifie toutefois la configuration réelle du VPS et le fichier .env : **son exécution reste une action OWNER sur le serveur, pas une étape de cet audit**. Le rapport du 5 décembre demandait encore son application/validation pour GUARD et LE FISC ; leur état actuel n'a pas été vérifié.

### 4.3 Supabase et migrations web

Dix-sept migrations Supabase sont versionnées jusqu'au 3 décembre 2026. Elles couvrent notamment les reçus d'interaction Discord, les statuts runtime, les instantanés d'activité/économie, les paramètres, les ordres de redémarrage, les alertes d'indisponibilité, AUTHORITY et les quotas IA distribués. Plusieurs politiques explicites server-only / RLS et fonctions serveur sont présentes. Les routes serveur utilisent l'accès administrateur Supabase ; les tables de contrôle ne doivent pas être exposées directement aux clients.

Supabase et PostgreSQL partagé des bots répondent à des besoins différents dans l'architecture : Supabase porte l'état utilisé par le site et le contrôle de flotte ; PostgreSQL partagé par les bots porte les quotas, sanctions, paliers et journaux métier. SQLite reste la base locale durable de plusieurs fonctions du bot.

**Limite de vérification :** les migrations sont présentes dans le dépôt, mais leur application sur chaque base réelle n'a pas été confirmée. L'existence d'un fichier SQL n'est pas une preuve qu'il a été appliqué en production.

## 5. Site, console et synchronisation

### 5.1 Console OWNER

docs/CONSOLE.md définit une console réservée à l'OWNER. Les bots transmettent leur statut environ toutes les 20 secondes. Le site conserve les statuts, un journal d'événements à codes fixes (50 derniers par bot), des instantanés d'activité périodiques et l'historique des ordres de redémarrage.

La seule action de contrôle distante actuellement branchée est le **redémarrage individuel**. Elle utilise un ordre explicite, lié au profil et doté d'une durée de validité, d'une déduplication et d'un délai minimal entre deux demandes. Le site refuse de déposer l'ordre si le bot n'a plus transmis de statut depuis 70 secondes : un bot totalement arrêté ne pourrait de toute façon pas le recevoir. Le message reçu par le bot est une action fixe « restart » ; le code ne permet pas l'exécution de texte arbitraire.

Les écrans Modération, Rôles, Vocal, Sécurité et Embeds sont documentés comme aperçus locaux en lecture seule. Ils ne modifient pas Discord. Les sanctions, quotas, BLR et états vocaux sont encore dans les bases utilisées par les bots. Les rendre administrables depuis le site nécessite une phase de synchronisation et d'API dédiée.

### 5.2 API et authentification

- /api/public/discord-interactions vérifie la signature Ed25519 Discord, borne le corps à 100 Ko, contrôle la fraîcheur de la requête et réclame les identifiants d'interaction pour empêcher le rejeu.
- /api/public/bot-status authentifie le profil bot, valide le schéma, refuse les guildes hors allowlist et n'accepte que des codes d'événement connus ; il ne collecte pas des messages ou logs libres.
- /api/public/bot-sync utilise un bearer rattaché à un profil, une matrice d'actions en refus par défaut et des vérifications de guild/application. Les mutations OWNER passent aussi par verifyActorProof : le serveur vérifie auprès de Discord la réponse originale d'une interaction ou relit le message auteur, contrôle l'auteur réel, l'application, l'âge et l'utilisation unique de la preuve. Ce mécanisme est une amélioration importante par rapport aux constats de l'audit du 29 novembre ; les anciennes remarques sur un actorId simplement déclaré ne décrivent plus le code actuel.
- src/lib/owner-session.server.ts utilise une session cookie chiffrée AES-256-GCM, avec clé dérivée HKDF-SHA256 et expiration interne ; les options documentées sont HttpOnly, Secure et SameSite=Lax.
- Les mutations de configuration modules vérifient les permissions réelles du membre par REST Discord. La suppression de mémoire IA est limitée à la mémoire de l'acteur lui-même.
- src/routes/api/console/restart.ts exige une session OWNER, une entête dédiée, du JSON et une requête same-origin ; le corps est borné. Le stockage de l'ordre et sa livraison au bot sont séparés.

### 5.3 Limites et évolution

Le registre d'état à six niveaux préparé dans la PR #245 (inconnu/configuré/connecté/vérifié, etc.) n'est pas fusionné dans main. La console existante déduit des états depuis les rapports runtime et la fraîcheur du dernier signal ; elle ne doit pas être considérée comme preuve que les permissions Discord, la base dédiée ou le parcours métier ont été testés. Un vrai état « vérifié » doit rester fondé sur une recette staging fournie, et non sur la seule présence d'un heartbeat.

## 6. Sécurité — constats et risques

### 6.1 Contrôles déjà présents

- **OWNER :** l'identité configurée par PND_OWNER_DISCORD_ID est la référence unique. Le code ne doit pas réintroduire de co-OWNER implicite.
- **Bouclier OWNER et hiérarchie :** bot/owner-shield.js intercepte les changements nuisibles ciblant l'OWNER et applique la hiérarchie Discord ainsi que les paliers stricts pour les actions lancées par un membre. En cas d'impossibilité de vérifier la hiérarchie, le chemin protégé refuse l'action.
- **Rôles sensibles :** bot/role-grant-guard.js évalue les permissions Discord effectives, les identifiants SYS+/ADMIN+/WHITELIST et les paliers associés aux rôles. Le nom d'un rôle ne donne aucun privilège. Les attributions automatiques ne doivent pas délivrer de rôles protégés.
- **Quotas :** le moteur de modération applique la hiérarchie avant le quota, puis l'action Discord et le journal ; en cas d'échec de l'action, l'usage peut être remboursé. La base centrale indisponible entraîne normalement un refus des sanctions gardées. Les quotas d'actions SYS+ (DOG, WAKEUP, WAOUF, LOCKNAME, TIPEU) acceptent des limites par serveur, rôle ou membre ; l'OWNER est exempté. Sans règle configurée, l'usage est journalisé mais aucune limite additionnelle n'est appliquée.
- **Gels et abus :** le gel staff suspend les actions ciblées ; les seuils d'abus détectent les rafales ou cibles répétées et alertent les SYS+ sans se substituer à une décision humaine.
- **Tier 0 :** le module annule les mises en sourdine, casque, exclusions temporaires, changements de rôles ou pseudo ciblant une personne reconnue protégée. Ban/kick sont débannis ou signalés lorsque Discord permet la détection. La protection est liée à l'ID OWNER ou à une association explicite rôle → palier 0, jamais au nom du rôle.
- **AUTHORITY :** les dérogations sont temporaires, limitées à des actions autorisées, approuvées par l'OWNER et protégées par preuve/signature/nonce ; le demandeur ne valide pas sa propre demande.
- **Réseau audio :** le résolveur restreint les URL, hôtes, HTTPS, ports et adresses IP publiques ; FFmpeg reçoit un environnement réduit. Le support HLS SoundCloud est limité aux hôtes attendus et vérifie playlists/segments.
- **Secrets et déploiement :** les archives de livraison excluent les .env, données et bases locales ; les scripts de packaging contrôlent le contenu. Aucun secret de production ne figure dans ce rapport.

### 6.2 P1 — Modération native au clic droit : hiérarchie cible à intégrer dans main

Dans bot/native-moderation-quota.js, les événements de sourdine micro/casque, timeout, ban et déplacement natifs sont attribués à un auteur via le journal d'audit Discord, puis passent par la porte de quota. Le chemin actuel ne réalise pas lui-même la comparaison de palier et de position des rôles entre l'auteur et la cible avant de laisser l'action native en place. Une action faite au clic droit peut donc ne pas respecter la hiérarchie complète même si les commandes slash/préfixées et les actions lancées dans le contexte normal passent par leurs gardes.

La correction est l'objet de la PR #242 et de la consolidation #264. La PR #242 est en conflit/non fusionnable au relevé ; #264 est une PR draft non fusionnée. **Le correctif n'est donc pas dans main.** Ne pas fusionner séparément #242, #263 et #264 sans décider explicitement quelle branche porte l'ensemble des modifications : elles se recouvrent.

**Priorité : P1.** Exiger un contrôle du rang Discord et du palier avant de conserver l'action native, le contrôle du rôle du bot, le bon usage des quotas et des tests avec acteur inférieur/égal/supérieur, OWNER, propriétaire du serveur, cible Tier 0 et base indisponible.

### 6.3 P1 — Résolution des rôles Tier 0 lorsque PostgreSQL est indisponible

bot/tier0-shield.js utilise tier0RolesOf(), qui charge les associations de rôles avec loadRoleTiers(). Dans bot/shared/tiers.js, loadRoleTiers() conserve un cache existant en cas de panne PostgreSQL, mais renvoie une map vide si aucun cache n'a encore été constitué. Au démarrage, primeTier0Members() emploie la même lecture. Si un processus démarre alors que PostgreSQL n'est pas disponible et qu'il n'a pas de cache de paliers, les rôles explicitement associés au palier 0 risquent de ne pas être reconnus par ce processus. L'OWNER identifié par PND_OWNER_DISCORD_ID reste protégé indépendamment, mais cette exception ne couvre pas les autres membres protégés par un rôle palier 0.

Le bouclier OWNER utilise, lui, loadRoleTiersStrict() et refuse l'action lorsqu'il ne peut pas vérifier les paliers. Le chemin Tier 0 n'a pas exactement la même garantie de refus sûr.

**Priorité : P1.** Prévoir une stratégie de protection exploitable en cas d'indisponibilité dès le démarrage (cache fiable/initialisation validée ou mode dégradé explicite), puis ajouter un test d'intégration PostgreSQL indisponible avant tout cache, un test avec cache déjà chaud et un test après modification de palier.

### 6.4 P1 — Correctifs #263/#264 et échec CI constaté

La PR #263 corrige le cache strict des paliers et prépare un aperçu de ban privé, lié à l'auteur et au serveur, à usage unique et à expiration ; la confirmation revalide hiérarchie, quota et permission Discord de bannissement. Son workflow CI 48246815831 échoue dans la suite de tests du bot. Le test nommé « porte de modération : palier lu sur les rôles, refus clair, remboursement sur échec » attend une décision autorisée après association du rôle en base, mais obtient un refus.

La cause observée dans les fichiers de la branche est un désaccord de configuration dans le test : la base de test est initialisée avec SHARED_DATABASE_URL_TEST, mais l'appel strict testé reçoit env: {}. loadRoleTiersStrict() croit alors que la base n'est pas configurée et renvoie une map vide. La PR consolidée #264 conserve ce cas de test. La CI de main est verte, mais le correctif proposé n'a pas une validation CI verte confirmée.

**Priorité : P1 pour l'intégration.** Corriger le fixture/configuration du test afin qu'il utilise le même environnement que la connexion PostgreSQL test, relancer la suite sous Node 24 + PostgreSQL 16, puis seulement reprendre la revue de la consolidation. Ne pas traiter les résultats locaux annoncés dans le descriptif d'une PR comme supérieurs au résultat CI rouge.

### 6.5 P2 — Compatibilité des secrets multi-profils

bot-sync accepte des secrets dédiés BOT_SYNC_SECRET_<PROFIL> et exige leur unicité. Une compatibilité historique avec BOT_SYNC_SECRET commun demeure cependant prévue par décision OWNER ; le bearer doit toujours porter le profil et un bearer nu est refusé. Cela maintient une confiance partagée entre profils tant que des credentials dédiés ne sont pas réellement configurés.

**Priorité : P2.** Établir la présence des secrets dédiés sur le site et chaque bot, vérifier leur unicité sans afficher leurs valeurs, puis retirer le fallback historique lorsqu'il n'est plus nécessaire. Vérifier également que chaque profil utilise son allowlist de guildes propre plutôt que le fallback de compatibilité vers la liste FWU.

### 6.6 P2 — Protection de main et limites de l'audit VPS

Les endpoints de protection de branche GitHub ont renvoyé 403 à l'outil d'audit ; l'état des règles de main n'est pas vérifié. Le rapport du 5 décembre indiquait déjà que les règles de protection devaient être contrôlées par l'OWNER. Il faut confirmer dans GitHub l'interdiction de force-push et de suppression de main, tout en respectant les contraintes de publication Lovable/CI.

deploy/oracle/security-audit.sh est un outil d'inspection VPS en lecture seule. deploy/oracle/harden-host.sh dispose au contraire d'un mode d'application qui peut modifier le pare-feu, SSH et les mises à jour de sécurité. Aucun de ces scripts n'a été exécuté pendant cette mission. Les règles réseau OCI/NSG doivent être contrôlées séparément.

## 7. Journaux, sauvegardes et récupération

### 7.1 Logs Hub

bot/log-events.js normalise les événements par catégorie, action et sévérité ; les sanctions et actions sensibles peuvent ouvrir un dossier ; les archives locales permettent recherche, chronologie membre et rétention. logs-hub.js et la file de relais organisent la centralisation des journaux. Les catégories sont codées ; les événements bruts ne doivent pas être transformés en texte libre transmis à la console.

La matrice de complétude ne repère cependant que 59 commandes sur 202 comme utilisant des logs typés. Une partie des modules peut journaliser indirectement, mais cette couverture doit être rendue mesurable. docs/LOGS_V2.md prévoit une installation manuelle du serveur/hub et la configuration des applications. Le dernier rapport historique indiquait que la mise en place restait une action OWNER. La situation actuelle du hub n'a pas été vérifiée.

### 7.2 Sauvegardes

scripts/installation/fwu-sauvegarde.sh couvre economy.sqlite et le PostgreSQL central par copie SQLite en ligne et pg_dump. Le script prévoit une vérification par restauration d'essai, des sommes SHA-256, une copie distante via rclone, une rétention locale/distante et le chiffrement si la clé locale est configurée. bot/backup-status.js lit le statut et signale une sauvegarde absente, échouée, trop ancienne, non distante ou non chiffrée. scripts/test_backup_restore.py teste le parcours de sauvegarde/restauration dans un environnement isolé avec PostgreSQL de test.

Cela démontre qu'une procédure et des tests existent ; cela ne prouve pas que le cron, rclone, le bucket distant, la clé de chiffrement sauvegardée hors VPS ou la dernière restauration sont valides aujourd'hui. La configuration réelle doit être vérifiée par l'OWNER sur le VPS sans divulguer les secrets.

## 8. Qualité, automatisation et état CI

### 8.1 CI de main

Sur le HEAD 6fa1091, les trois workflows consultés sont réussis :

| Workflow | Run | Résultat observé |
|---|---:|---|
| FWU quality gates | 47735681266 | Succès : tests dashboard, types, lint, build ; tests bot avec Node 24/PostgreSQL 16 ; audit des commandes et réponses ; smoke ; scripts shell/packaging ; génération et vérification des packages |
| FWU dependency security audit | 47735681245 | Succès : npm audit bot et dashboard au seuil high |
| FWU CodeQL security analysis | 47735681259 | Succès |

Le succès de npm audit au seuil high signifie qu'aucun avis high/critical n'a fait échouer ces jobs ; cela ne signifie pas nécessairement qu'il n'existe aucune vulnérabilité de niveau inférieur. CodeQL et la CI sont des contrôles automatisés, pas une preuve d'absence de vulnérabilité ni un substitut à la recette staging.

### 8.2 Test local et script de vérification

Node 24 est requis pour le bot. La CI lance les tests bot sous Node 24 et PostgreSQL 16. bot/test-db-isolation.mjs empêche un test d'utiliser par inadvertance la chaîne PostgreSQL historique ; les tests PostgreSQL spécifiques utilisent SHARED_DATABASE_URL_TEST et peuvent être ignorés lorsque la base de test manque.

scripts/verify-all.sh orchestre tests bot, smoke, audits de commandes/réponses, Vitest, tsc, ESLint et tests Python. Il ne fait pas encore un précontrôle explicite et bloquant de Node 24/PostgreSQL ; la PR #244 propose ce précontrôle avec VERIFY_REQUIRE_PG=1. Tant que ce garde-fou n'est pas intégré, une exécution locale sans PostgreSQL peut donner un résultat trompeur si les tests dépendants de la base sont simplement ignorés.

### 8.3 Résultats à ne pas confondre

- **Main :** CI verte sur le HEAD audité.
- **PR #263 :** le workflow 48246815831 échoue dans le test PostgreSQL décrit à la section 6.4 ; les autres jobs de ce run (dashboard et contrôles shell/package) passent.
- **PR #263 :** l'audit dépendances et CodeQL de cette branche sont passés.
- **PR #264 :** draft consolidant #242 et #263. Son descriptif annonce 1 807 tests bot réussis et 36 ignorés sur 1 843, tests ciblés, Python et audit packaging ; toutefois la branche contient encore le cas de test problématique identifié sur #263. Aucun résultat CI vert de cette PR n'a été confirmé dans ce relevé.
- **Aucune suite n'a été exécutée localement pendant cet audit.** Les résultats du rapport sont ceux des workflows GitHub et des preuves contenues dans le dépôt.

## 9. PR, branches et suivi GitHub au 9 décembre

### 9.1 PR fonctionnelles récentes

| PR | Sujet | État observé | Conséquence |
|---|---|---|---|
| #242 | Mute vocal au clic droit : hiérarchie et quotas | Ouverte, conflits/mergeable false | Ne pas fusionner en parallèle de la consolidation |
| #263 | Cache strict des paliers et aperçu de ban | Ouverte, CI rouge sur un test bot | Corriger le fixture avant intégration |
| #264 | Consolidation des corrections #242 et #263 | Ouverte, draft, mergeable true | Branche candidate, mais test problématique encore présent |
| #244 | Précontrôle Node 24/PostgreSQL pour verify-all | Ouverte, mergeable true | Amélioration du contrôle local |
| #245 | Registre d'état flotte à six niveaux | Ouverte, mergeable true | Non présent dans main ; intérêt pour distinguer inconnu/configuré/vérifié |
| #246 | Score de sécurité /100 dans diagnostic ACL | Ouverte, mergeable false | Non présent dans main ; dépend des contrôles existants |
| #265 | Instructions Copilot Coding Agent | Ouverte, draft | Documentation seulement ; vérifier sa cohérence avec AGENTS.md et DECISIONS.md |
| #243 | Programme consolidé / backlog / roadmap / passation | Ouverte | Documents de planification non intégrés à main |

### 9.2 Dépendances

Les PR Dependabot #254 à #262 sont ouvertes et doivent être revues individuellement. Les mises à niveau majeures (notamment Recharts 2→3 et vite-plugin-react 5→6) exigent les tests d'intégration et visuels appropriés ; ne pas fusionner en masse sur la seule base du fait qu'elles viennent de Dependabot. La PR #159 propose TypeScript 7 et reste ouverte ; les documents de suivi indiquent une incompatibilité connue de la version de typescript-eslint utilisée à l'époque. Refaire le test de compatibilité avant toute décision.

### 9.3 Protection de branche

La consultation des endpoints GitHub de protection de branche et rulesets a échoué avec HTTP 403. Le rapport du 5 décembre indiquait que l'OWNER devait activer les protections compatibles avec la publication Lovable. Le paramétrage actuel doit être vérifié directement dans GitHub ; ne pas conclure que main est protégée ou non protégée à partir de cette revue.

## 10. Dette technique et documentation

1. **Point d'entrée bot volumineux :** bot/index.js reste un point de concentration des événements, handlers, jobs et initialisations. Découper progressivement les dispatchers/schedulers sans changer les contrats inter-profils.
2. **Instrumentation inégale :** couverture des logs typés et de /setup limitée ; les événements critiques doivent être traçables avec code stable et portée serveur.
3. **Console partiellement illustrative :** plusieurs écrans sont des aperçus read-only, pas un vrai centre d'administration. Le statut de flotte à six niveaux proposé en #245 n'est pas encore intégré.
4. **Documentation de déploiement vieillissante :** MULTI_BOTS_FWU.md est explicitement une photographie du 25 novembre ; FWU_SESSION_HANDOFF.md et FWU_RAPPORT_FINAL.md datent du 5 décembre ; FWU_V3_V4_MASTER_TRACKER.md pointe encore vers un ancien HEAD et des PR alors dépassées. MISE_EN_PRODUCTION.md et RECETTE_STAGING.md contiennent des éléments de la phase monolithique 1942. README.md le signale partiellement, mais conserve un lien d'entrée vers ces guides historiques. L'OWNER doit s'appuyer d'abord sur AGENTS.md, DECISIONS.md, le registre actuel, le code et une procédure de déploiement actualisée.
5. **Écarts de description :** Invest + est décrit comme investissement dans certains endroits et comme abonnement dans ses commandes/documentation détaillée. Clarifier le produit évitera d'ajouter deux périmètres différents au même profil.
6. **Dépendances à l'environnement :** le bon fonctionnement audio dépend de FFmpeg/libopus et d'un yt-dlp récent ; les sauvegardes dépendent de rclone, cron, stockage distant et clé externe ; les quotas dépendent des URLs PostgreSQL profilées. Les scripts existent, mais ces prérequis doivent être vérifiés au moment de la recette.
7. **Isolation :** chaque requête PostgreSQL doit continuer à être bornée par guild_id et chaque endpoint par profil/application/allowlist. Toute nouvelle commande, migration ou tâche planifiée doit avoir un test multi-serveur et un test de profil non autorisé.

## 11. Fonctionnalités encore partielles ou absentes

L'audit fonctionnel du 5 décembre, recoupé avec les modules et la matrice de main, listait les écarts suivants qui ne sont pas documentés comme résolus dans main au HEAD audité :

- LE FISC : factures et faillites simulées ; comptabilité entreprise plus complète.
- EVENT : équipes et résultats d'événement ; vraie vue calendrier.
- SUCK ME : planification d'une sanction à une date future.
- FDPDLAVOC : réservation d'un vocal à l'avance et groupes vocaux.
- Invest + : décision de périmètre entre abonnement et portefeuille/placement virtuel.
- Console : écrans réellement modifiables pour les quotas, rôles, modules, sanctions et vocal, avec API et synchronisation sécurisées.
- Système de configuration : versions/restauration globale de la configuration ; le CONFIG CENTER est partiel dans l'audit antérieur.
- Logs : étendre les catégories typées et vérifier l'installation réelle du Logs Hub.
- Sécurité : intégrer le score de diagnostic prévu par #246, après résolution des conflits et revue du calcul.

Ces points sont des manques fonctionnels et d'industrialisation, pas tous des bugs bloquants. Leur ordre doit être décidé selon l'usage réel du serveur et les validations OWNER.

## 12. Priorités recommandées

### P1 — Sécurité et fiabilité avant extension

1. Finaliser le contrôle de hiérarchie des actions natives au clic droit et l'intégration propre de la consolidation #264 ; corriger le test CI rouge avant fusion.
2. Durcir la reconnaissance Tier 0 en situation de base PostgreSQL indisponible, surtout au démarrage sans cache. Ajouter des tests de panne, cache froid et cache chaud.
3. Effectuer une recette staging sur les scénarios de modération : acteur en dessous/égal/au-dessus de la cible, OWNER, propriétaire du serveur, rôle Tier 0, quota atteint, quota non configuré, PostgreSQL interrompu, permission Discord retirée, confirmation de ban expirée/rejouée.
4. Confirmer l'état de la flotte actuelle : jetons, applications réellement installées, allowlists, permissions natives, connexions Gateway et rôles PostgreSQL dédiés.
5. Vérifier le Logs Hub, le cron de sauvegarde, le stockage distant, le chiffrement et une restauration récente ; ne pas se contenter de l'existence des scripts.

### P2 — Observabilité, configuration et exploitation

1. Intégrer le précontrôle Node/PostgreSQL de #244 et rendre visibles les tests ignorés.
2. Compléter les logs typés et les réglages /setup par priorité métier, en commençant par les modules qui sanctionnent, changent les rôles ou déplacent des membres.
3. Ajouter le registre de flotte à six états de #245 après validation de ses définitions et sources de preuve.
4. Retirer le fallback de secret bot-sync partagé une fois les secrets dédiés fournis et validés ; vérifier les allowlists dédiées.
5. Construire progressivement les écrans console réellement opérationnels, en s'appuyant sur des API serveur et des règles d'autorisation vérifiées côté serveur.
6. Actualiser le guide d'installation, la procédure staging, la sauvegarde et le rollback pour la flotte actuelle de 11 profils.

### P3 — Produit et maintenabilité

1. Arbitrer le périmètre Invest +.
2. Planifier factures/faillites, équipes/résultats EVENT, sanctions programmées et réservations/groupes vocaux.
3. Réduire la taille et le couplage de bot/index.js sans réécriture globale.
4. Revoir séparément les mises à jour majeures de dépendances et TypeScript 7.

### P0

Aucun incident P0 supplémentaire n'est démontré par la seule inspection statique de main. Cela ne signifie pas qu'aucun incident opérationnel n'existe : l'état actuel du VPS et de Discord n'a pas été mesuré.

## 13. Ordre conseillé des prochaines missions

| Mission | Objectif | Critère de sortie |
|---|---|---|
| 01 — Fermer les risques P1 | Hiérarchie clic droit, Tier 0 hors-ligne, correction de la CI de #263/#264 | CI verte sur une branche de consolidation ; tests de panne et de hiérarchie validés |
| 02 — Recette flotte | Valider chaque application sur serveur de staging isolé | Matrice 11 profils : jeton, invitation, permissions, Gateway, commandes, logs et scénarios réels |
| 03 — Données et récupération | Vérifier PostgreSQL profilé, migrations, Logs Hub, sauvegardes chiffrées hors VPS | Diagnostic vert, restauration complète prouvée, état des rôles SQL documenté |
| 04 — Qualité et observabilité | Précontrôle PostgreSQL, tests ignorés, logs typés, registre de flotte | Aucune validation silencieuse ; état « vérifié » soutenu par une preuve |
| 05 — Console opérationnelle | Brancher un écran à la fois sur les API autorisées | Chaque action est autorisée côté serveur, auditée, testée et réversible |
| 06 — Complétude métier | Décider et réaliser les fonctions manquantes | Chaque fonction a une définition, un propriétaire, des tests et une recette |
| 07 — Maintenabilité | Réduire le couplage de l'entrée bot et actualiser la documentation | Aucun changement de comportement involontaire entre profils ; documentation alignée |

## 14. Fichiers et preuves de référence

- Profils : src/lib/bot-profiles.ts
- Matrice de complétude : docs/V2_COMPLETUDE.md ; générateur : bot/scripts/completeness-matrix.mjs
- Runtime multi-bot et leases : bot/bot-runtime.js
- Point d'entrée / Gateway : bot/index.js
- Routage des interactions : bot/interaction-gate.js
- Paliers / accès : bot/shared/tiers.js, bot/shared/moderation-gate.js, bot/owner-shield.js
- Modération native : bot/native-moderation-quota.js
- Protection Tier 0 : bot/tier0-shield.js
- Garde des rôles : bot/role-grant-guard.js
- Quotas d'action : bot/shared/action-quotas.js
- Matrice PostgreSQL : bot/shared/privileges.js ; migrations : bot/shared/migrations/
- Connexion PostgreSQL : bot/shared/db.js ; migrations Supabase : supabase/migrations/
- Identité OWNER et preuve Discord : src/lib/actor-proof.server.ts, src/lib/owner-session.server.ts, src/lib/bot-sync-authorization.ts
- Auth bot-sync et allowlists : src/lib/bot-sync-auth.server.ts
- Routes publiques : src/routes/api/public/discord-interactions.ts, src/routes/api/public/bot-status.ts, src/routes/api/public/bot-sync.ts
- Console : docs/CONSOLE.md, src/lib/console-state.ts, src/lib/bot-control.ts, src/routes/api/console/restart.ts
- Logs : bot/log-events.js, bot/logs-hub.js, docs/LOGS_V2.md
- Sauvegarde : scripts/installation/fwu-sauvegarde.sh, scripts/test_backup_restore.py, docs/SAUVEGARDES.md
- Durcissement VPS : deploy/oracle/security-audit.sh (lecture seule), deploy/oracle/harden-host.sh (modifications uniquement avec mode d'application)
- Qualité : scripts/verify-all.sh, .github/workflows/ci.yml, .github/workflows/codeql.yml, .github/workflows/dependency-audit.yml
- PR consolidation modération : #242, #263, #264 ; qualité/flotte : #244, #245, #246 ; Copilot : #265.
- Issue de mission : https://github.com/herolfriendss/fwu-bot/issues/266

---

**Décision de sortie :** ce rapport ne fusionne aucune PR, ne modifie aucun comportement applicatif et ne valide pas l'état de production. Les correctifs P1, la recette sur serveur de test et les contrôles OWNER doivent faire l'objet de missions distinctes.