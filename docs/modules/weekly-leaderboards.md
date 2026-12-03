# Classements hebdomadaires FWU — panneau public

## Périmètre livré

La commande publique `/niveau classement` conserve le classement historique des niveaux et affiche cinq boutons pour basculer entre les niveaux et les quatre classements hebdomadaires. Les résultats sont affichés en top 10, sans rôle, privilège d'accès ni avantage d'autorisation.

Le registre SQLite local et additif suit quatre catégories :
- `written` : messages humains utiles ;
- `voice` : minutes de présence vocale éligible ;
- `events` : participation à un événement confirmée ;
- `contribution` : contribution approuvée.

La période est une semaine UTC, du lundi 00:00 au lundi suivant. `getWeeklyLeaderboard(guildId, category, now, limit)` retourne un classement déterministe limité à dix membres et strictement filtré par serveur.

## Anti-abus et confidentialité

- Les messages de commande, les messages courts, les messages composés uniquement de liens ou de mentions sont exclus.
- Un message écrit ne compte qu'une fois toutes les 30 secondes, avec un plafond de 120 par membre et par jour UTC.
- Le texte est inspecté en mémoire puis jeté : aucun contenu, pièce jointe, nom de compte ou avatar n'est enregistré.
- Le vocal exige deux humains dans un salon non-AFK, sans mute ni deaf côté membre, et une minute continue confirmée par deux ticks. Une interruption de plus de 90 secondes réinitialise la fenêtre ; les changements de salon et les transitions mute/deaf la réinitialisent immédiatement via voiceStateUpdate.
- Les minutes vocales sont plafonnées à 720 par jour. Le comptage vocal historique des XP n'est pas modifié ; le classement applique des critères plus stricts.
- Discord ne fournit pas à ce handler une preuve fiable de parole effective. Le contrôle livré est un filtre de présence (salon, durée, mute/deaf), pas une détection de voix ni une garantie contre un membre silencieux mais actif.
- Les événements exigent `confirmed: true` et les contributions `approved: true`. Ces deux points d'entrée sont préparés, mais ne sont pas encore raccordés à des handlers EVENT/STAFF vérifiés.
- Les reçus d'idempotence sont purgés progressivement après 45 jours ; les agrégats hebdomadaires après 120 jours.
- Toutes les clés incluent le serveur. Les classements ne joignent aucune donnée d'un autre serveur.

## Récompenses cosmétiques

À la clôture d'une semaine UTC, les trois premiers de chaque catégorie reçoivent une distinction affichée sur leur profil public :

- Écrit : **Plume de la semaine** ;
- Vocal : **Présence vocale** ;
- Événements : **Habitué des événements** ;
- Contributions : **Pilier de la communauté**.

La finalisation attend 24 heures après la fin de la semaine pour laisser arriver les validations tardives. Chaque semaine est finalisée une seule fois : une validation reçue après cette période reste dans l'historique mais ne réécrit pas rétroactivement les récompenses déjà attribuées. Le calcul est idempotent, déterministe en cas d'égalité et strictement isolé par serveur. Les badges et marqueurs de finalisation sont conservés au plus 120 jours, comme les agrégats. Les distinctions sont des libellés visuels uniquement : aucun rôle Discord, accès, permission, quota ou avantage économique n'est accordé. Elles sont calculées à la consultation d'un profil et stockées dans des tables SQLite additives ; aucune migration Supabase ou distante n'est requise.

## Compatibilité et étapes suivantes

Les tables sont créées avec `CREATE TABLE IF NOT EXISTS` au chargement du module. Aucune migration Supabase ou distante n'est requise. Le premier écran de `/niveau classement` conserve les niveaux historiques et les récompenses de niveau existantes ; les boutons ouvrent les nouveaux classements hebdomadaires en lecture seule.

Les événements et contributions disposent de fonctions de collecte qui exigent respectivement une présence confirmée et une validation approuvée, mais aucun handler EVENT/STAFF fiable n'est encore raccordé. Ils resteront donc vides jusqu'à cette intégration. La prochaine tranche doit brancher ces sources de validation fiables.
