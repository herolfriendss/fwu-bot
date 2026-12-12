# Rapport hebdomadaire OWNER

Le bot principal envoie un MP à l'OWNER (`PND_OWNER_DISCORD_ID`) le **lundi à partir de 8 h UTC**, sur la semaine écoulée.
Code : `bot/weekly-owner-report.js` (fonctions pures testées dans `bot/weekly-owner-report.test.js`), branché dans `bot/index.js`.

| Rubrique | Source (déjà existante) |
|---|---|
| État des bots | `fleetStates()` (surveillance des bots), état au moment de l'envoi |
| Incidents | codes `*_error` passés à `record()` par le bot principal, comptés par semaine (SQLite) |
| Alertes de sécurité | codes fixes (palier 0, anti-nuke, raid, BLR, base centrale, bots arrêtés, `/banmot` sans vérification) |
| Sanctions | `sanctionSummary()` : comptes par action sur 7 jours, jamais de cible, de modérateur ni de motif |
| Activité | nombre de membres de chaque serveur source |
| Sauvegardes | `sauvegarde-status.json` via `formatBackupLine()` |
| À faire | bots non en ligne, sauvegardes à vérifier, base injoignable, erreur répétée (≥ 20 fois) |

Règles : jamais de contenu de message, de nom de membre, d'identifiant ni de secret ; une valeur illisible est
affichée « indisponible », jamais 0. Un seul envoi par semaine (mémorisé), rattrapage si le bot était arrêté le lundi,
aucun envoi à la toute première mise en service (semaine non comptée). MP fermés : nouvel essai chaque heure et code
`weekly_owner_report_error`. Désactiver : `PND_WEEKLY_OWNER_REPORT=off` dans le `.env` du bot principal.

Limite connue : les incidents comptés sont ceux du **bot principal** ; les autres bots apparaissent par leur état
(en ligne, hors ligne, arrêté) et par les alertes de la surveillance, pas par leurs propres codes d'erreur.

Validation manuelle (staging) : bot de test avec un OWNER de test, avancer l'horloge n'est pas possible — supprimer
la ligne de la semaine passée dans `weekly_owner_report_sent` (en gardant au moins une ligne) un lundi après 8 h UTC,
attendre la vérification horaire et contrôler le MP reçu.
