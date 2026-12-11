# PND Music — sources YouTube et recherche

PND Music utilise `yt-dlp` pour résoudre les liens YouTube/SoundCloud et les recherches par titre en flux audio HTTPS, puis FFmpeg pour convertir le flux en Opus pour Discord.

## Dépendances système de production

Node.js 24+, FFmpeg avec encodeur `libopus`, et yt-dlp récent doivent être installés sur l'hôte du bot. Exemple Debian/Ubuntu :

```bash
sudo apt-get update
sudo apt-get install -y ffmpeg
python3 -m pip install --user --upgrade yt-dlp
```

Vérifier les exécutables :

```bash
ffmpeg -version
yt-dlp --version
```

Si les exécutables ne sont pas dans le PATH du processus PM2, définir `PND_FFMPEG_PATH` et `PND_YTDLP_PATH` dans l'environnement du bot. Mettre à jour yt-dlp régulièrement : les plateformes modifient parfois leurs mécanismes de lecture.

## Utilisation

- `/music player play recherche: lien YouTube ou titre`
- `=play lien YouTube ou titre`

Les liens YouTube et SoundCloud HTTPS sont pris en charge. Une recherche textuelle est effectuée sur YouTube, puis sur SoundCloud si YouTube bloque ou ne trouve rien. Les URL audio directes déjà autorisées restent disponibles pour les radios et les flux compatibles. Les liens Spotify ne donnent pas accès au flux audio Spotify : ils ne sont pas lus directement.

### Lecteur (décision 180)

Le panneau du lecteur montre le titre en cours (cliquable), la progression, les titres à suivre, le volume, la répétition et l'effet. Boutons : ⏸️/▶️, ⏭️, ⏹️, 🔁, 🔀 (arrêt, répétition, mélange et volume réservés au rôle DJ s'il existe), ❤️ J'aime, 📂 Playlists, 📜 File, 🔉/🔊.

- ❤️ ajoute le titre en cours à tes **Titres likés** (ou l'en retire). Ils se relancent depuis 📂 Playlists.
- 📂 ouvre deux menus visibles de toi seul : ajouter le titre à une de tes playlists (ou en créer une), et lancer une playlist.
- La radio 24/7 garde un seul panneau (❤️, playlists, file) et ne poste plus un message par titre.

### Quand YouTube bloque le serveur

Les serveurs d'hébergement (Oracle…) reçoivent parfois « Sign in to confirm you're not a bot ». Le bot :

1. cherche alors les mêmes mots sur SoundCloud (recherche et lecture d'un titre) ;
2. pour la radio sur playlist, rejoue la dernière liste lue avec succès au lieu de s'arrêter.

Pour réduire ces blocages, l'OWNER peut, sur le VPS uniquement, déposer le fichier de cookies d'un **compte YouTube dédié** (jamais un compte personnel) au format Netscape, avec l'accès `600`, puis indiquer son chemin dans `PND_YTDLP_COOKIES` (décision 115). Ces cookies servent à la lecture, à la recherche et aux playlists. Ne jamais les mettre dans le dépôt, un message ou un journal. Garder yt-dlp à jour (`/maj` le met à jour).

Les vidéos privées, géobloquées, soumises à restriction ou nécessitant une connexion ne sont pas garanties. Le bot ne contourne pas les protections d'accès. Respecter les conditions des plateformes et les droits sur les contenus.

## Sécurité

Le résolveur n'accepte que des pages YouTube/SoundCloud HTTPS et vérifie que le média retourné est servi depuis les domaines CDN attendus. L'ouverture du flux repasse par la politique HTTPS, la résolution DNS IPv4 publique épinglée et le contrôle du type de contenu. Les URL signées conservent leurs paramètres de requête, nécessaires aux CDN, mais ne peuvent pas changer d'hôte autorisé. Les processus yt-dlp et FFmpeg ne reçoivent qu'un environnement minimal (PATH, répertoires temporaires, locale et certificats) ; les fichiers de configuration et plugins yt-dlp locaux sont désactivés pour empêcher une configuration de l'hôte de modifier le comportement du résolveur.
