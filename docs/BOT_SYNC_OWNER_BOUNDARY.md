# Frontières bot-sync et profils planifiés

État : branche `work/fwu-ultimate-autonomous-2026-11-28`, PR #138.

## Profils actifs et profils réservés

Les profils SOCIAL, EVENT, DISPATCH, ARCADE et AUTHORITY sont enregistrés comme profils planifiés uniquement. Leur présence dans le catalogue et leurs préfixes réservés ne créent pas d'applications Discord.

Les contrôles suivants doivent tous refuser ces profils tant que `planned: true` :

- authentification bot-sync ;
- matrice des actions POST ;
- accès aux IDs d'applications et aux allowlists de guildes ;
- projection des réglages serveur (projection vide, donc valeurs par défaut).

Les variables d'environnement documentées pour ces profils sont des emplacements futurs, pas la preuve que des tokens ou applications existent.

## Mutations OWNER

Les actions `set-sysplus-role`, `set-sysplus-intelligence` et `set-whitelist-role` exigent une conjonction côté API :

1. un bearer authentifié sous le profil central FWU PRIME et une action explicitement classée OWNER ;
2. un `actorId` valide égal à `PND_OWNER_DISCORD_ID`.

Un bot spécialisé ne peut donc pas s'élever au niveau OWNER en envoyant simplement le snowflake de l'OWNER dans le corps de requête. Chaque handler de mutation utilise le prédicat commun `canProfilePerformConfiguredOwnerAction`.

## Limite restante

Le prédicat d'acteur n'est pas une preuve indépendante de l'origine humaine d'un événement Gateway. Un processus PRIME compromis ou son secret compromis pourrait fabriquer un `actorId`. Une confirmation OWNER indépendante via session Discord OAuth / OWNER Desk avec nonce à usage unique reste nécessaire avant la production pour les opérations les plus sensibles.

Aucun secret, token, réglage Discord, migration distante ou ressource VPS n'est modifié par ce lot.

## Tests

- `src/test/bot-sync-authorization.test.ts` : profils spécialisés, profils planifiés, identité OWNER et actions refusées ; écriture des modules par bot dédié (décision 144).
- `src/test/bot-sync-contract.test.ts` : actions envoyées par le bot = actions acceptées par le site, chacune depuis le bot qui l'envoie (décision 144).
- `src/test/bot-sync-relay.test.ts` : relais conditionnel des quatre actions IA de SUCK ME par FWU PRIME et GUARD, selon l'état de la flotte lu par le site ; effacement de mémoire avec preuve et journal (décision 146).
- `src/test/bot-sync-auth.test.ts` : accès application/guilde refusé pour les profils planifiés.
- `src/test/bot-settings-profile-scope.test.ts` : aucune configuration de guilde n'est projetée aux profils planifiés.

Les contrôles locaux ne sont pas exécutés ici ; les résultats seront ceux des workflows GitHub déclenchés sur le commit.
