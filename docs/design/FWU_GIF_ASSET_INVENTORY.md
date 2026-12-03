# Inventaire des GIF Discord

## Bibliothèque centralisée

`bot/banners.js` est l'unique registre utilisé par les embeds Discord. Les fichiers sont servis depuis `public/banners/monochrome/` par le site configuré dans `SITE_URL`. Les builders `theme.js` et `live-alerts.js` utilisent également ce registre. Les modules ne construisent pas d'URL d'asset et n'intègrent pas de chemin local.

Les 22 anciennes bannières sont conservées à leur emplacement historique `public/banners/<catégorie>.gif` pour permettre la comparaison et le retour arrière. Les GIF de production sont les nouveaux fichiers vectoriels animés sous `public/banners/monochrome/`.

| Références historiques | Asset monochrome | Famille visuelle |
|---|---|---|
| `fwu.gif` | `fwu.gif` | Identité générale / centre de commande |
| `securite.gif`, `verification.gif`, `verrou.gif` | fichiers de même nom | Guardian |
| `moderation.gif` | `moderation.gif` | Modération |
| `musique.gif`, `vocal.gif` | fichiers de même nom | Vocal et musique |
| `economie.gif`, `boutique.gif` | fichiers de même nom | Économie |
| `communaute.gif`, `social.gif` | fichiers de même nom | Social |
| `tickets.gif` | `tickets.gif` | Support |
| `jeux.gif`, `casino.gif` | fichiers de même nom | Games |
| `cartes.gif` | `cartes.gif` | Cards |
| `ia.gif` | `ia.gif` | Intelligence |
| `automatisation.gif` | `automatisation.gif` | Automation / Flow |
| `systeme.gif`, `roles.gif`, `evenements.gif` | fichiers de même nom | System |
| `classement.gif`, `statistiques.gif` | fichiers de même nom | Analytics |

Les anciennes images LIVE `public/media/her-v5-live-alert-main.gif` et `public/media/her-v5-live-alert-grid.gif` servent de sources préservées pour `live-youtube.gif` et `live-tiktok.gif`. Les appels Discord pointent désormais vers ces deux copies monochromes. `public/media/her-v5-city-loop.gif` reste disponible pour le site ; les embeds Discord utilisent l'asset général de la bibliothèque.

## Direction et validation

Les GIF combinent fond noir, trames grises, icône vectorielle dédiée, titre lisible et reflet animé en boucle. Les palettes générées ne contiennent que des gris. La taille est de 768 × 144 pixels pour tous les assets Discord, avec 16 images en boucle; le générateur quantifie la palette et encode les différences entre images pour limiter le poids. Le générateur `scripts/generate-banners.py` utilise Python standard et FFmpeg/librsvg, sans dépendance d'exécution sur le VPS.

Vérifications automatisées dans `bot/banners.test.js` et `bot/theme.test.js` : signature GIF, dimensions, images multiples, palette monochrome, URL centralisée et références LIVE. La planche [FWU_GIF_PREVIEW.png](FWU_GIF_PREVIEW.png) montre les 14 familles visuelles à taille réduite. Les originaux ne sont pas supprimés.

## Contrôle du 3 décembre 2026 (chroma par pixel, script Pillow)

- `public/banners/monochrome/*.gif` (25 bannières utilisées par `bot/banners.js`) : chroma maximale 0, conformes.
- Dashboard : `her-v5-city-loop.gif` (violet, utilisé par `V4ModulesPanel` et `styles.css`) remplacé par `her-v5-city-loop-mono.gif` (niveaux de gris, 245 Ko contre 358 Ko) ; l'original reste dans le dépôt.
- `favicon.ico` converti en niveaux de gris.
- Jetons de thème `src/styles.css` (primaire violet, dégradés et ombres violets) passés en noir, blanc et gris ; classes `violet-*` et `amber-*` retirées des composants.
- Non utilisés par le code, laissés en l'état : `public/media/her-v5-live-alert-*.gif`, `her-v5-city-preview.png` et les anciennes bannières colorées `public/banners/*.gif` (originaux conservés).
- Les embeds Discord restent couverts à l'envoi par `bot/monochrome-theme.js` (couleurs et boutons).
