# Audit de sécurité FWU — 29 novembre 2026

Périmètre : code de la PR #138, console web, endpoints serveur, permissions OWNER, interaction Discord, WET/UNWET et configuration GitHub. Cet audit statique ne remplace pas une recette staging réelle.

## Contrôles observés

- Console web : session serveur chiffrée, cookie `HttpOnly`, `Secure`, `SameSite=Lax`, durée limitée ; authentification Discord OAuth avec PKCE S256, état aléatoire expirant et consommation unique ; seul `PND_OWNER_DISCORD_ID` peut ouvrir une session OWNER.
- Interactions Discord HTTP : vérification Ed25519 de la signature, fraîcheur de l'horodatage, limite de corps à 100 Ko et déduplication persistante des interactions. L'accès est maintenant limité à `FWU_ALLOWED_GUILD_IDS` (ou `V4_ALLOWED_GUILD_IDS`) et refuse par défaut les serveurs non listés.
- API bot-sync : bearer secret comparé en temps constant, corps JSON limité à 256 Ko, identifiants Discord validés ; les réglages de modules sont autorisés à partir des permissions Discord réelles (propriétaire du serveur, Manage Server ou Administrator) après invalidation du cache du serveur, du membre et des rôles pour éviter une décision fondée sur des droits révoqués. La suppression de mémoire IA vérifie désormais que le membre demande uniquement la suppression de sa propre mémoire ; la politique est couverte par des tests unitaires.
- Fonctions SQL privilégiées : revue des fonctions `SECURITY DEFINER` présentes dans les migrations. Les fonctions d'alerte de panne et de quota IA fixent maintenant `search_path = ''` ; un test Python de CI impose cette règle à toutes les futures fonctions `SECURITY DEFINER` des migrations.
- IA : les appels de génération de règles, résumé et traduction disposent déjà de quotas. Tous les parcours IA (aide, plan d'action, conversation, traduction, résumé et génération de règles) passent désormais par des quotas PostgreSQL distribués, atomiques, par tâche, serveur et utilisateur ; l'aide applique aussi un plafond global par serveur. La fonction `SECURITY DEFINER` du RPC fixe maintenant `search_path = ''`, qualifie explicitement ses tables et n'est exécutable que par `service_role`.
- OWNER : le code n'accorde l'autorité technique qu'à `PND_OWNER_DISCORD_ID`. Toute configuration non vide de `PND_COFOUNDER_DISCORD_IDS` est désormais rejetée au démarrage ; aucune liste de cofondateurs n'est autorisée.
- WET : écriture OWNER uniquement, consultation SYS+ ; les opérations UNWET vérifient le motif exact du ban, préservent les bans indépendants, la blacklist locale et les propriétaires de serveur.
- Packaging multi-bot : l'ancien installateur recopiait toutes les variables non-token du `.env` FWU vers les bots spécialisés. Il est remplacé par une allowlist stricte de variables runtime communes ; les secrets web-only, clés fournisseur IA, clé Supabase service-role, secret OAuth/session et token principal ne sont plus transmis. Un test dédié protège cette séparation. Si des secrets web-only avaient été ajoutés manuellement au `.env` du bot FWU, vérifier et retirer leur présence des `.env` spécialisés existants avant la prochaine mise en production.

## Analyse statique automatisée complémentaire

- Un workflow GitHub CodeQL (`security-extended`) couvre JavaScript/TypeScript et Python (packaging) sur les PR, les pushes vers `main` et chaque semaine. Son premier résultat doit être examiné avant de considérer l'analyse statique complète ; il est ajouté aux contrôles requis par le script de protection de `main`.
- Le résultat CodeQL n'est pas encore disponible au moment de cette modification : aucun résultat vert n'est revendiqué.

## Points à terminer avant production

1. **Configuration du site** : définir `FWU_ALLOWED_GUILD_IDS` sur l'hébergement web avec exactement la même allowlist que `V4_ALLOWED_GUILD_IDS` du bot. Sans cette variable, l'endpoint HTTP Discord refuse les commandes, volontairement.
2. **Configuration du VPS** : vérifier que `PND_COFOUNDER_DISCORD_IDS` est absent ou vide avant le prochain redémarrage. Le code refuse désormais toute liste non vide. Aucun fichier VPS n'a été modifié.
3. **Isolation des identifiants de flotte** : `BOT_SYNC_SECRET`, `SHARED_DATABASE_URL` et `WEBHOOK_ENCRYPTION_KEY` sont communs aux bots spécialisés. Une compromission d'un processus peut donc atteindre l'API interne et les données partagées de la flotte. Prévoir des secrets de synchronisation par profil, des rôles PostgreSQL distincts avec privilèges minimaux et une séparation des clés de chiffrement. Cette migration exige une configuration coordonnée côté site et côté chaque bot ; elle n'est pas faite à l'aveugle.
4. **Quotas IA distribués** : le code utilise maintenant le RPC PostgreSQL atomique `consume_bot_ai_request_slot`, avec fenêtre glissante de 60 secondes, verrouillage transactionnel par tâche/serveur/membre, plafonds de sécurité imposés par la base, `search_path` vide et refus fermé si le service de quotas est indisponible. La migration `202611290001_bot_ai_distributed_rate_limits.sql` doit être appliquée au projet Supabase avant le déploiement ; la CI vérifie également le `search_path`, les plafonds et les droits d'exécution.
5. **Fichiers `.env` existants** : le nouveau packaging empêche les futures copies non autorisées, mais ne nettoie pas les fichiers déjà présents sur le VPS tant que les installateurs spécialisés n'ont pas été relancés. Vérifier les cinq `.env` spécialisés et retirer toute variable web-only éventuelle ; faire tourner les secrets concernés seulement si leur présence est confirmée.
6. **Staging réel** : tester OAuth, interactions Discord, permissions OWNER/SYS+, WET/UNWET, synchronisation des paramètres, musique et reprise après panne avec des applications et un serveur de test. Aucune migration distante ni action Discord/VPS n'a été exécutée.
7. **Protection GitHub** : appliquer le ruleset avec `bash scripts/protect-main-ruleset.sh`. L'intégration connectée ne possède pas `Administration: write` ; l'API de protection répond 403. Le script réserve le bypass au compte GitHub OWNER et uniquement depuis une PR.

## Conclusion

Les contrôles de code cités ci-dessus sont des garde-fous ajoutés ou vérifiés, pas une certification de production. La mise en production reste bloquée jusqu'à la configuration des allowlists et de l'environnement, la protection réelle de `main`, la revue du risque de secret partagé et la recette staging.
