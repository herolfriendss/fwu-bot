# Versions et `/maj`

`/maj lancer` n'installe **que ce qui est fusionné dans `main`**, sous forme de versions numérotées.
Aucune branche ne peut être choisie par une variable.

## Publier une version
1. Fusionner la PR dans `main` sur GitHub.
2. GitHub → **Releases** → **Draft a new release**.
3. **Tag** : la version suivante, par exemple `v1.0.0` (format `vX.Y.Z` obligatoire), **Target** : `main`.
4. **Publish release**.
5. Sur Discord : `/maj lancer`.

## Ce que fait `/maj lancer`
- Sans option : installe la dernière version publiée. Si elle est déjà installée, rien ne se passe (« Déjà à jour »).
- Tant qu'aucune version n'est publiée : installe `main`.
- Avec `version:v1.1.0` : installe cette version précise, pour **revenir en arrière** si la dernière pose problème.
- `/maj etat` affiche la version installée (`/home/opc/fwu-data/version-installee`).

## FWU V2 (`v2.0.0`)
- Nouveau nom du produit : **FWU V2**. Dans Discord, plus aucun « FWU » (embeds, messages, journal d'audit, descriptions de commandes) ; les bots dédiés signent de leur nom, le bot principal ne signe pas.
- Action demandée : si `PND_<BOT>_FOOTER` contient « FWU » dans `bot/.env` sur le VPS, retire-le ; ensuite `/maj lancer` pour que les descriptions de commandes soient renvoyées à Discord.
- Détail des corrections et de l'audit : `docs/AUDIT_ET_PROCHAINE_VERSION_2026-11-26.md`.

## Numéros
- `v1.0.1` : correctif. `v1.1.0` : nouvelle fonction. `v2.0.0` : changement qui demande une action (réglage, migration).

## Mise à jour automatique (FWU V2, 27/11/2026)

- Chaque jour à 8 h (heure de Paris), SUCK ME lance `fwu-auto-update.sh --auto`. Le script compare le commit de `main` (ou de la
  dernière version publiée) avec `fwu-data/commit-installe` : s'il n'y a rien de nouveau, il s'arrête sans rien écrire ; sinon il fait
  exactement la même mise à jour que `/maj lancer` (journal `maj.log`, résultat annoncé sur Discord).
- Réglages dans le `.env` du VPS : `FWU_AUTO_UPDATE=off` pour la couper, `FWU_AUTO_UPDATE_HOUR=3` pour changer l'heure.
- Amorçage : le VPS doit installer une fois cette version (un `/maj lancer`) ; ensuite il se met à jour seul.
- Heure : entier de 0 à 23 écrit en chiffres ; toute autre valeur (`8h`, `24`, vide) garde 8 h. Le fuseau Europe/Paris suit
  l'heure d'été et d'hiver.
- Un seul contrôle par jour, même si SUCK ME redémarre : le jour du dernier contrôle est noté dans `fwu-data/auto-update-jour`,
  et une mise à jour terminée ou échouée le jour même (manuelle ou automatique) compte aussi. Un échec n'est pas relancé en boucle :
  nouvel essai le lendemain, ou `/maj lancer`.
- Rattrapage : si SUCK ME était arrêté à l'heure prévue, le contrôle a lieu à son redémarrage jusqu'à 4 h après (8 h → 11 h 59).
  Au-delà, rien avant le lendemain : pas de redémarrage général en pleine journée ou en soirée.
- En mode automatique, un contrôle sans nouveauté n'écrit rien ; un échec (jeton absent, GitHub injoignable, build, bot) est
  toujours écrit dans `maj.log` et visible dans `/maj etat`.
- Les bots dont le paquet n'a pas changé (même contenu, même empreinte `.fwu-paquet-empreinte`) et qui tournent ne sont ni
  réinstallés ni redémarrés : une mise à jour qui ne touche que le site ou FWU n'interrompt pas GUARD, FDPDLAVOC, LE FISC…

## Anciennes versions sur le VPS (28/11/2026)

- Chaque mise à jour de FWU et du site garde la version précédente complète dans `her-v5-production.prev-<date>`
  (code, `node_modules`, build et copie de `bot/data`) ; une mise à jour en échec est gardée dans `.failed-<date>`.
- Après chaque mise à jour réussie, les 3 plus récentes de chaque sorte sont gardées et les plus anciennes supprimées
  (décision OWNER du 28/11/2026), pour que les mises à jour quotidiennes ne remplissent pas le disque.
- `FWU_KEEP_PREVIOUS=N` dans le `.env` de SUCK ME (le bot qui lance les mises à jour) change ce nombre ;
  `FWU_KEEP_PREVIOUS=0` garde tout (avertissement dans `maj.log` au-delà de 3). Les sauvegardes de
  `docs/SAUVEGARDES.md` restent la vraie copie de sécurité des données.

## Ordre de `/maj lancer` (décisions 147 à 152)

1. OWNER vérifié, aucune autre mise à jour en cours, version valide.
2. Téléchargement et contrôle de l'archive.
3. Sauvegarde vérifiée (`fwu-sauvegarde.sh`). Si elle échoue, rien n'est modifié.
4. Migrations Supabase sûres.
5. Installation, build et redémarrage de FWU et du site local, avec retour arrière automatique.
6. Mise à jour de chaque bot, avec retour arrière par bot.
7. Contrôle de santé de la flotte et du site local.
8. Comparaison avec Render, puis rapport en MP.

## Migrations Supabase pendant `/maj lancer` (décision 147, 10/12/2026)

- `/maj lancer` applique lui-même les nouvelles migrations de `supabase/migrations/`, **avant** d'installer le
  nouveau code (`bot/supabase-migrate.js`, appelé par `fwu-auto-update.sh`).
- Registre : `supabase_migrations.schema_migrations`, le même que celui du connecteur et de la CLI Supabase.
  Une migration inscrite n'est jamais rejouée ; celles qui précèdent la dernière inscrite sont considérées comme
  appliquées.
- Une transaction par migration, inscription au registre comprise : un échec n'applique rien, la mise à jour
  s'arrête et l'ancien code reste en place.
- Migrations destructives (DROP TABLE/COLUMN/SCHEMA, TRUNCATE, DELETE, UPDATE, changement de type,
  CONCURRENTLY) : toujours refusées en automatique, rien n'est modifié. Elles demandent une procédure manuelle
  avec sauvegarde.
- Prérequis, une seule fois : la chaîne de connexion PostgreSQL du projet Supabase dans
  `/home/opc/fwu-data/.supabase-db-url` (mode 600, propriétaire `opc`). Elle n'est jamais affichée ni
  journalisée. Facultatif : le certificat Supabase dans `/home/opc/fwu-data/supabase-ca.crt` pour vérifier
  l'autorité TLS. Sans ce fichier, une version qui apporte une migration s'arrête avant tout changement et le
  message de résultat le dit.
- Essai à blanc (`FWU_UPDATE_DRY_RUN=1`) : liste les migrations à appliquer, n'en applique aucune.

## Contrôle de santé final (décision 148)

Une fois tous les bots mis à jour, `/maj lancer` vérifie pendant 60 s que chaque processus mis à jour reste en
ligne sans redémarrer, et que le site local répond. Sinon, la version n'est pas inscrite comme installée et le
MP de résultat nomme les processus en cause. Sinon, il donne « n/n en ligne et stables ».

## VPS et Render (décision 149)

`/maj lancer` met à jour **le VPS** : les bots et le site local. Le site public sur Render se déploie seul à
chaque push sur `main`, indépendamment de `/maj`. Le rapport compare le commit publié par Render
(`/api/public/version`) à celui installé sur le VPS : « même version », « autre version » ou « non lisible,
non vérifié ». Il ne l'affirme jamais sans l'avoir lu.
