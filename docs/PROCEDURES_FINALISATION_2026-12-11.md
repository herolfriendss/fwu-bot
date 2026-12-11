# Procédures de finalisation (11/12/2026)

Deux procédures pour l'OWNER. **Aucun secret ne transite par un chat, un ticket ou le dépôt.** Chaque valeur se saisit directement dans le fichier `.env` de la machine de test, ou dans l'interface du service concerné.

---

## A. Application Discord et serveur de test

### Principe de sécurité

L'application de test ne doit **jamais** rejoindre le serveur principal. Trois barrières l'en empêchent :

1. On ne génère le lien d'invitation que pour le serveur de test.
2. La liste blanche de serveurs du bot de test ne contient **que** l'identifiant du serveur de test. La porte centrale (`bot/interaction-gate.js`) refuse tout autre serveur, même si l'application y est invitée par erreur.
3. Jetons, base de données et secret de synchronisation sont tous distincts de la production.

### Étapes

1. **Serveur.** Sur Discord, créez un serveur vide, par exemple « Test ». Activez le mode développeur (Paramètres → Avancés), puis copiez l'identifiant du serveur.
2. **Application.** Sur <https://discord.com/developers/applications>, cliquez sur *New Application* et donnez-lui un nom de test.
   - Onglet *Bot* : cliquez sur *Reset Token*, puis collez **directement** le jeton dans le `.env` de test, jamais ailleurs.
   - Désactivez *Public Bot*, pour que vous seul puissiez l'inviter.
   - Activez les **trois intents privilégiés** : *Server Members*, *Message Content* et *Presence*. Le bot utilise les deux premiers ; le troisième évite les refus de connexion si un profil le demande.
3. **Invitation.** Onglet *OAuth2 → URL Generator* :
   - Portées : `bot` et `applications.commands`.
   - Permissions : **Administrator** sur le serveur de test seulement. C'est le plus simple pour la recette, et ce serveur ne contient rien de réel. Pour vérifier les refus de permissions, une seconde passe se fera sans Administrator, avec les droits précis (Gérer les rôles, les salons et les événements, Déplacer, Rendre muet, Exclure temporairement, Bannir, Expulser, Voir les logs).
   - Dans la page d'autorisation, choisissez **le serveur de test uniquement**.
4. **Rôles du serveur de test.** Faites glisser le rôle du bot tout en haut, puis créez les rôles suivants :
   - `SYS+`, `ADMIN+` (configuré par identifiant avec `/sysp config admin-role`), `WHITELIST` ;
   - un rôle « palier 0 » (configuré avec `/quota palier`) ;
   - quelques rôles ordinaires de rangs différents.
5. **Comptes.** Il faut au moins **trois comptes Discord** : vous (OWNER), un compte « staff » et un compte « membre ». C'est le seul moyen de tester les refus de hiérarchie et les vocaux à plusieurs.
6. **Configuration du bot de test** (`.env` de la machine de test, jamais du VPS de production) :

   | Variable | Valeur |
   |---|---|
   | Jeton du profil testé (`DISCORD_TOKEN` pour PRIME) | Le jeton de l'étape 2 |
   | `V4_ALLOWED_GUILD_IDS` | L'identifiant du serveur de test **seul** |
   | `PND_OWNER_DISCORD_ID` | Votre identifiant Discord (ce n'est pas un secret) |
   | `BOT_SYNC_SECRET` et `SITE_URL` | Ceux d'un site de test distinct, ou laisser vides si la recette se passe de la console |
   | `SHARED_DATABASE_URL` | Une base PostgreSQL de test, jamais celle de production |
   | Dossier de données SQLite | Un dossier neuf, jamais une copie des données de production |

7. **Ordre conseillé.**
   - **Phase 1 : une seule application, profil PRIME (`fwu`).** PRIME reprend tous les domaines qu'aucun autre bot n'occupe : une seule application suffit donc à tester l'essentiel. Recettes : `docs/recettes/vocal-prive-roles-perso-familles.md`, `fisc-event.md`, `musique-radio-discord.md`.
   - **Phase 2 : deux applications supplémentaires (SUCK ME et FDPDLAVOC).** Elles servent aux communications entre bots : baux de domaine, relais IA, relais de logs, retour automatique d'un bot.

### Ce que je ferai ensuite

- Fournir la liste de contrôle à cocher pour chaque recette.
- Analyser vos retours, corriger chaque écart avec un test.
- Je ne me connecte à aucun Discord : vous exécutez les actions, je prépare et j'analyse.

---

## B. Rotation des secrets

### Constat vérifié le 11/12

L'historique complet a été analysé : **2 063 commits, toutes branches**, avec recherche de jetons Discord, JWT Supabase, URL PostgreSQL avec mot de passe, clés Anthropic, OpenAI, GitHub et Google, webhooks Discord et clés privées. Résultat : **aucun secret réel**. Les seules correspondances sont de fausses clés écrites dans des tests et des mots de passe génériques sur `127.0.0.1` dans les `.env.example`. Cela confirme l'audit du 05/12 (`docs/AUDIT_MISSION_2026-12-05.md`).

**Aucune rotation n'est donc imposée par l'historique Git.** Ce contrôle ne couvre pas les secrets qui auraient pu fuiter hors du dépôt : capture d'écran, chat, ancien serveur. Si vous en connaissez, renouvelez-les. Sinon, la rotation ci-dessous est **préventive** et peut se faire en une fois avant le déploiement.

### Inventaire et dépendances

Les noms de variables viennent du code ; les valeurs ne sont ni connues ni affichées ici.

| Secret | Émis par | Utilisé par | Effet de la rotation |
|---|---|---|---|
| `DISCORD_TOKEN` et `PND_<PROFIL>_TOKEN` (11 jetons) | Portail Discord, *Bot → Reset Token* | Un bot chacun (VPS) | Le bot concerné se coupe jusqu'au redémarrage avec le nouveau jeton |
| `BOT_SYNC_SECRET` et `BOT_SYNC_SECRET_<PROFIL>` | Vous (valeur aléatoire) | Site (Render) **et** bot du même profil | Changer les **deux côtés ensemble** ; sinon la synchronisation des réglages et le relais IA échouent (401) |
| `SESSION_SECRET` | Vous (valeur aléatoire) | Site | Déconnecte les sessions de la console ; il faut se reconnecter |
| `DISCORD_CLIENT_SECRET` | Portail Discord, *OAuth2 → Reset Secret* | Site (connexion OWNER) | Connexion à la console impossible jusqu'à la mise à jour sur Render |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase (*API keys*) | Site (côté serveur) | Fonctions serveur du site en échec jusqu'à la mise à jour |
| `SHARED_DATABASE_URL_<PROFIL>` (mots de passe PostgreSQL) | `ALTER ROLE … PASSWORD` dans PostgreSQL | Bot du profil (VPS) | Un rôle à la fois, puis redémarrage du bot concerné |
| `AI_GATEWAY_API_KEY`, `LOVABLE_API_KEY` | Fournisseur IA | Site uniquement (l'IA passe par le site) | Réponses IA indisponibles le temps de la mise à jour |
| `WEBHOOK_ENCRYPTION_KEY` | Vous | SUCK ME (chiffrement des webhooks enregistrés) | ⚠️ **Ne pas changer sans réenregistrer les webhooks** : les jetons déjà chiffrés deviennent illisibles |
| Clé de chiffrement des sauvegardes (`docs/SAUVEGARDES.md`) | Vous | Script de sauvegarde (VPS) | ⚠️ **Conserver l'ancienne clé** : sans elle, les anciennes sauvegardes ne se restaurent plus |
| `DISCORD_INTERACTIONS_PUBLIC_KEY`, `SUPABASE_PUBLISHABLE_KEY` | — | — | Publics par nature : aucune rotation |

### Procédure (environ 30 minutes, en une fenêtre calme)

1. **Préparer** : générer les nouvelles valeurs aléatoires (au moins 32 octets) pour `BOT_SYNC_SECRET*` et `SESSION_SECRET`, dans un gestionnaire de mots de passe, jamais dans un chat.
2. **Site d'abord** (Render → *Environment*) : `BOT_SYNC_SECRET*`, `SESSION_SECRET`, `DISCORD_CLIENT_SECRET` (après *Reset Secret*), `SUPABASE_SERVICE_ROLE_KEY`, clés IA. Le site redémarre.
3. **VPS ensuite** (`.env` de chaque bot, droits 600) :
   - jetons Discord (*Reset Token* un par un) ;
   - `BOT_SYNC_SECRET_<PROFIL>` identiques à ceux du site ;
   - mots de passe PostgreSQL (`ALTER ROLE`, puis URL mise à jour).
4. **Redémarrer** les bots (`pm2 restart`). Cette étape demande votre accord, comme tout redémarrage de production.
5. **Contrôler** : les 11 bots sont en ligne, `/status` répond, la console affiche un rapport de moins de 2 minutes et une connexion OWNER fonctionne.
6. **Révoquer** les anciennes valeurs si le service ne l'a pas fait seul, puis noter la date de rotation dans `DECISIONS.md`, sans aucune valeur.

À faire **avant** `/maj lancer`. Je ne renouvelle rien moi-même.
