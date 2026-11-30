# Classements hebdomadaires FWU — fondation de collecte

## Périmètre livré

Cette tranche ajoute un registre SQLite local et additif pour quatre catégories :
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

## Compatibilité et étapes suivantes

Les tables sont créées avec `CREATE TABLE IF NOT EXISTS` au chargement du module. Aucune migration Supabase ou distante n'est requise. Les données XP existantes, `/niveau classement`, les commandes et les récompenses de niveau restent inchangés.

Cette tranche ne publie pas encore de commande publique et n'attribue aucun rôle. La prochaine étape est un affichage top 10 en lecture seule, puis des badges cosmétiques persistants (sans permission, accès, rôle staff ou avantage d'autorisation). L'intégration des événements et contributions attend des sources de présence/validation réellement fiables.
