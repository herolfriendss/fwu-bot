# Procédures de finalisation (11/12/2026)

Deux procédures pour l'OWNER. **Aucun secret ne transite par un chat, un ticket ou le dépôt.** Chaque valeur se saisit directement dans le fichier `.env` de la machine de test, ou dans l'interface du service concerné.

---

## A. Environnement de test : PRIME seul (mis à jour le 11/12)

Aucun lien avec le serveur principal, aucun secret de production. Les deux autres applications (SUCK ME, FDPDLAVOC) seront ajoutées plus tard, uniquement pour les tests inter-bots.

1. **Serveur** : créez un serveur Discord vide « Test ». Activez le mode développeur et copiez son identifiant.
2. **Application** (portail développeur Discord → *New Application*, nom de test) :
   - Onglet *Bot* : désactivez *Public Bot* et activez les trois intents privilégiés.
   - *Reset Token* : collez le jeton **uniquement** dans le `.env` de la machine de test.
3. **Invitation** (*OAuth2 → URL Generator*) : portées `bot` et `applications.commands`, permission Administrator. Sur la page d'autorisation, choisissez **le serveur Test uniquement**.
4. **Serveur Test** :
   - Placez le rôle du bot en haut de la liste.
   - Créez `SYS+`, `ADMIN+`, `WHITELIST`, un rôle « palier 0 » et deux rôles ordinaires.
   - Préparez trois comptes : vous, un staff, un membre.
5. **`.env` de test** (fichier `bot/.env` de la machine de test, jamais le VPS) :
   - `DISCORD_TOKEN` : le jeton de l'étape 2 ;
   - `V4_ALLOWED_GUILD_IDS` : l'identifiant du serveur Test **seul** ;
   - `PND_OWNER_DISCORD_ID` : votre identifiant ;
   - `SHARED_DATABASE_URL` : une base PostgreSQL de test ;
   - un dossier de données neuf ;
   - `SITE_URL=http://127.0.0.1:8787` ;
   - `BOT_SYNC_SECRET` : une valeur **neuve, propre au test**, générée sur la machine avec `openssl rand -hex 32`. Jamais celle de production.

   Le bot refuse de démarrer sans `SITE_URL` ni `BOT_SYNC_SECRET`. Il lit ses réglages (rôle SYS+, rôle WHITELIST, modules) auprès du site. Sur la machine de test, le **simulateur local** `bot/scripts/test-sync-server.mjs` remplace le site :
   - il n'écoute que 127.0.0.1 et exige le même secret que le bot ;
   - il garde les réglages dans `bot/test-sync-settings.json` ;
   - il n'a pas d'IA : les réponses IA sont indisponibles pendant la recette.
6. **Démarrage**, dans deux terminaux, depuis le dossier `bot` :
   1. `node --env-file=.env scripts/test-sync-server.mjs` (le simulateur) ;
   2. `npm start` (le bot).

   Suivez ensuite `docs/recettes/prime.md` (phase 1), puis `docs/recettes/phase2-monobot.md` (phase 2).
7. **Retour** : envoyez-moi pour chaque ligne OK / KO, le message affiché et une capture **sans jeton**. Je corrige chaque écart avec un test.

La porte centrale (`bot/interaction-gate.js`) refuse tout serveur absent de `V4_ALLOWED_GUILD_IDS`, même en cas d'invitation par erreur.

---

## B. Rotation des secrets

### Constat vérifié le 11/12

L'historique complet a été analysé : **2 063 commits, toutes branches**, avec recherche de jetons Discord, JWT Supabase, URL PostgreSQL avec mot de passe, clés Anthropic, OpenAI, GitHub et Google, webhooks Discord et clés privées. Résultat : **aucun secret réel**. Les seules correspondances sont de fausses clés écrites dans des tests et des mots de passe génériques sur `127.0.0.1` dans les `.env.example`. Cela confirme l'audit du 05/12 (`docs/AUDIT_MISSION_2026-12-05.md`).

**Aucune rotation générale n'est donc justifiée** (décision OWNER du 11/12). On ne renouvelle un secret que pour une raison précise : fuite connue hors du dépôt (capture, chat, ancien serveur), départ d'une personne qui y avait accès, ou exigence d'un service. Dans ce cas, on renouvelle **uniquement le secret concerné**.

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

### Procédure pour un secret ciblé (uniquement si justifié)

Suivez ces étapes avec votre accord, dans une fenêtre calme ; je ne renouvelle rien moi-même.

1. Générez la nouvelle valeur dans un gestionnaire de mots de passe, jamais dans un chat.
2. Mettez-la à jour **du côté du site d'abord** (Render), puis sur le VPS si le secret est partagé (`BOT_SYNC_SECRET*`).
3. Redémarrez le bot concerné. C'est un redémarrage de production : il demande votre accord.
4. Contrôlez : le bot est en ligne, `/status` répond, la console affiche un rapport récent.
5. Retour arrière possible tant que l'ancienne valeur n'est pas révoquée : remettez-la et redémarrez. Ne révoquez qu'après le contrôle.
6. Notez la date dans `DECISIONS.md`, sans valeur.

### Clés de chiffrement : garder les données existantes lisibles

**`WEBHOOK_ENCRYPTION_KEY` (webhooks gérés par SUCK ME, table `managed_webhooks`)**

Le code ne connaît qu'**une** clé (`bot/webhooks-crypto.js`, AES-256-GCM). La remplacer seule rendrait illisibles tous les jetons déjà chiffrés. Rotation déconseillée sauf compromission. Si elle devient nécessaire :

1. **Préparer.**
   - Écrire et tester un script de migration dédié : il lit chaque ligne avec l'ancienne clé, la rechiffre avec la nouvelle et vérifie la relecture **avant** d'écrire.
   - Ce script n'existe pas encore. Je l'écrirai avec des tests uniquement sur votre décision.
2. **Sauvegarder.** Faire une sauvegarde vérifiée de la base SQLite de SUCK ME, puis arrêter SUCK ME (avec votre accord).
3. **Migrer.** Lancer le script avec les deux clés fournies par variables d'environnement, jamais en argument visible.
   - S'il trouve une seule ligne illisible ou en échec, il annule la transaction et n'écrit rien.
4. **Basculer.** Remplacer la clé dans le `.env`, redémarrer, puis tester l'envoi d'un webhook.
5. **Retour arrière.** Remettre l'ancienne clé et restaurer la sauvegarde de l'étape 2.
   - Conservez l'ancienne clé hors du VPS tant que la nouvelle n'est pas validée.

**Clé des sauvegardes (`~/fwu-data/.sauvegarde-cle`, `docs/SAUVEGARDES.md`)**

Chaque sauvegarde reste lisible **uniquement** avec la clé qui l'a chiffrée. Aucune donnée n'est rechiffrée.

1. **Archiver.** Copiez l'ancienne clé sous `~/fwu-data/.sauvegarde-cle.AAAAMMJJ` (droits 600) **et** dans le gestionnaire de mots de passe.
   - Gardez-la tant qu'il existe des sauvegardes plus anciennes que la rotation.
2. **Générer** la nouvelle clé : `umask 077; openssl rand -base64 48 > ~/fwu-data/.sauvegarde-cle`.
3. **Contrôler.**
   - Lancez `bash ~/fwu-sauvegarde.sh` : le statut doit indiquer `"ok":true` et `"encrypted":true`.
   - Faites une restauration d'essai d'une **ancienne** copie avec la clé archivée (commande `openssl enc -d … -pass file:…cle.AAAAMMJJ`).
4. **Retour arrière.** Remettez le fichier archivé à la place de `.sauvegarde-cle`.

À faire, si c'est justifié, **avant** `/maj lancer`.
