# Sauvegardes quotidiennes

Le script `~/fwu-sauvegarde.sh` (posé par `/maj`) sauvegarde chaque nuit, **sans arrêter les bots** :
- `economy.sqlite` (économie, SYS+, whitelist, laisses…) ;
- la base centrale PostgreSQL (sanctions, quotas, journaux).

Il garde **3 jours sur le VPS** (le disque est presque plein) et **14 jours hors du VPS**.
Le résultat s'affiche dans `/sysp diagnostic bots`, et la surveillance prévient si une sauvegarde échoue.

**Node utilisé (11/12).** La copie en ligne de SQLite demande Node 22.16+ (module `node:sqlite`). Sous cron, le Node du système peut être trop ancien (v20 constaté). Le script essaie donc, dans l'ordre : le `node` du PATH, `FWU_NODE`, le Node qui fait tourner les bots, nvm, puis `/usr/local/bin` et `/opt`. Sinon, il utilise `sqlite3`. Le journal indique la ligne `Node utilisé : …`.

## Installation (à taper sur le VPS, une seule fois)

### 1. La copie hors du VPS (recommandé : stockage objet Oracle, 20 Go gratuits)
1. Console Oracle → **Stockage** → **Buckets** → créer un bucket privé `fwu-sauvegardes`.
2. Installer rclone : `sudo dnf install -y rclone` (ou `curl https://rclone.org/install.sh | sudo bash`).
3. `rclone config` → `n` (nouveau) → nom `oracle` → type **Oracle Cloud Infrastructure Object Storage** → suivre les questions (région, compartiment, authentification « instance principal » ou clé d'API).
4. Chiffrer les copies : `rclone config` → `n` → nom `fwu` → type **crypt** → remote `oracle:fwu-sauvegardes` → choisir un mot de passe et **le noter hors du VPS** (sans lui, les copies sont illisibles).
5. Indiquer la destination au script : `echo "fwu:" > ~/fwu-data/.sauvegarde-distante`

Tout autre stockage géré par rclone marche aussi (Backblaze B2, Google Drive…). Garde le chiffrement `crypt` : les sauvegardes contiennent des données de membres.

### 2. L'heure de la sauvegarde (chaque nuit à 4 h 17)

Depuis la décision 153, `/maj lancer` ajoute cette ligne tout seul si elle manque. Il ne la remplace jamais si tu l'as modifiée. Pour l'ajouter à la main :
```
(crontab -l 2>/dev/null; echo "17 4 * * * bash $HOME/fwu-sauvegarde.sh") | crontab -
```

### 2 bis. Chiffrer la copie hors du VPS (recommandé)
```
umask 077; openssl rand -base64 48 > ~/fwu-data/.sauvegarde-cle
```
Garde une copie de ce fichier **ailleurs que sur le VPS** (gestionnaire de mots de passe) :
sans elle, les copies distantes ne peuvent plus être lues. Ne la colle jamais dans une conversation.

### 3. Essai tout de suite
```
bash ~/fwu-sauvegarde.sh; cat ~/fwu-data/sauvegarde-status.json; tail -n 15 ~/fwu-data/sauvegarde.log
```
`"ok":true`, `"verified":true` (restauration d'essai réussie), `"offsite":true` et `"encrypted":true` : tout va bien. `rclone ls fwu:` montre les copies distantes.

## Restaurer (seulement en cas de perte)
1. `pm2 stop all`
2. Récupérer une copie : `rclone copy fwu:AAAA-MM-JJTHHMMZ ~/restauration`
   Copie chiffrée (fichiers `.enc`) : `cd ~/restauration && for f in *.enc; do openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:$HOME/fwu-data/.sauvegarde-cle -in "$f" -out "${f%.enc}" && rm "$f"; done`
   Puis vérifier : `sha256sum -c SHA256SUMS` (toutes les lignes doivent finir par OK).
3. SQLite : `gunzip -c ~/restauration/economy.sqlite.gz > <dossier des données>/economy.sqlite`
4. Base centrale : `pg_restore --clean --if-exists --no-owner -d "<SHARED_DATABASE_URL>" ~/restauration/base-centrale.dump`
   (`--if-exists` : la restauration marche aussi sur une base vide ou neuve.)
5. `pm2 start all`

Demande de l'aide avant une restauration : elle remplace les données actuelles.

Cette procédure est testée automatiquement de bout en bout (sauvegarde réelle, chiffrement, copie
distante simulée, déchiffrement, `sha256sum -c`, restauration SQLite et PostgreSQL, comparaison des
données) : `scripts/test_backup_restore.py`.
