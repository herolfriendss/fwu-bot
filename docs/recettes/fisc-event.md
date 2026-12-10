# Recette staging — LE FISC (factures, faillite) et EVENT (événements, équipes, résultats)

Décisions 159 à 164. À dérouler sur le **serveur et le bot de staging**, jamais en production, avec trois
comptes de test (A, B, C) et un compte staff. Aucun jeton de production.

## Prérequis

- Bot de staging à jour (archive régénérée), profils fisc et event actifs.
- Le bot a « Gérer les événements » (onglet Événements) et « Gérer les rôles » (rôle de vainqueur), placé
  au-dessus du rôle de vainqueur de test. Ce rôle n'a **aucune** permission.
- La caisse du serveur de staging est alimentée (`/impots`) d'au moins 2 000 PND.

## LE FISC — factures (décision 159)

| # | Action | Attendu |
| --- | --- | --- |
| F1 | A : `/facture emettre membre:B montant:1000 motif:Test` | Message public, mention de B seulement, 3 boutons |
| F2 | C clique « Accepter » | Refus privé « Seul le destinataire » |
| F3 | B clique « Accepter » | Échéance affichée, boutons désactivés |
| F4 | B : `/facture payer id` deux fois de suite | 1er : payée ; 2e : « déjà payée », rien débité |
| F5 | A : `/facture emettre membre:A …`, puis `montant:50001` | Refus (soi-même, plafond) |
| F6 | B : `/facture bloquer membre:A`, A émet de nouveau | Refus « n'accepte plus tes factures » |
| F7 | `/facture journal` (membre), puis `membre:B` sans être staff | Mouvements ; refus pour un autre membre |

## LE FISC — faillite (décision 161)

| # | Action | Attendu |
| --- | --- | --- |
| B1 | B (dette acceptée, peu d'argent) : `/faillite declarer` | Avertissement privé + bouton |
| B2 | A clique « Je confirme » | Refus « Seul l'auteur » |
| B3 | B confirme | Saisie, dettes effacées ; A reçoit un message privé avec sa seule perte |
| B4 | B : une mise au casino, `/pret demander`, `/duel`, `/facture emettre` | Tous refusés « en faillite » |
| B5 | B : `/faillite declarer` de nouveau | Refus (déjà en faillite / 30 jours) |
| B6 | Staff non OWNER : `/faillite compensation actif:true` | Refus « Seul l'OWNER » |

## EVENT — événements, calendrier, rappels (décision 162)

| # | Action | Attendu |
| --- | --- | --- |
| E1 | Staff : `/event creer titre date:` dans 25 h | Annonce publique, boutons, événement dans l'onglet Événements |
| E2 | Ancien `/pndevent liste` et `/event liste` | Même événement des deux côtés |
| E3 | A et B cliquent « S'inscrire » ; B : `/event rappels actif:false` | Réponses privées |
| E4 | Attendre 24 h puis 1 h avant | A reçoit deux rappels privés, B aucun |
| E5 | Staff : `/event annuler id` | Retiré de l'onglet Événements, plus de rappel, plus dans la liste |
| E6 | `/event calendrier` | Événements groupés par semaine |

## EVENT — équipes (décision 163)

| # | Action | Attendu |
| --- | --- | --- |
| T1 | Organisateur : `/equipe regler evenement mode:libres taille:2` | Confirmé |
| T2 | A : `/equipe creer` ; A : `/equipe inviter membre:B` | Invitation publique, mention de B |
| T3 | C clique « Rejoindre l'équipe » | Refus privé |
| T4 | B accepte ; A invite C | « complète » |
| T5 | `/event quitter` par B | B quitte aussi l'équipe |

## EVENT — résultats et récompenses (décision 164)

| # | Action | Attendu |
| --- | --- | --- |
| R1 | Staff (Gérer le serveur) : `/event recompense id montant:1000 role:<rôle test>` | Confirmé ; un rôle avec permissions est refusé |
| R2 | Après le début : `/event resultats id premier:A deuxieme:B` | Podium public, contestable 24 h |
| R3 | C (inscrit) : `/event contester` ; staff : `/event trancher decision:confirmer` | Versement 500 / 300 depuis la caisse |
| R4 | `/event classement` | A 10 pts, B 6 pts |
| R5 | Vérifier le rôle de A, puis 7 jours après | Donné, puis retiré |
