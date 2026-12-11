# Propositions LE FISC et EVENT (question 8)

> Rédigé le 10/12/2026 à la demande de l'OWNER : « Ne prends pas de décisions métier à ma place. »
> **Rien de ce document n'est implémenté.** Chaque section liste ce qui existe déjà, les choix possibles,
> leurs conséquences et une recommandation. L'OWNER tranche question par question (les numéros
> F-1… et E-1… servent à répondre : « F-1 : B, F-2 : A… »). Les choix « Recommandé » ne sont que des
> propositions.

---

## Partie 1 — LE FISC : factures, faillites, règles économiques

### Ce qui existe déjà (code vérifié)

| Élément | Comportement actuel | Où |
| --- | --- | --- |
| Impôt sur les transferts | 0 à 20 % sur `/pay`, versé à la caisse du serveur ; 0 % par défaut | `bot/features/fisc-config.js` |
| Impôt sur la fortune | 0 à 10 % par semaine au-delà d'un seuil (100 000 PND par défaut), chaque lundi midi, une fois par semaine ; désactivé par défaut | `bot/features/fisc.js` |
| Caisse du serveur | Alimentée par les impôts ; un admin verse à un membre (`/impots verser`) | `fisc-config.js` |
| Prêts | 100 à 50 000 PND, plafond = 2 × la fortune (1 000 minimum), 10 % d'intérêts, 1 à 14 jours ; en retard : pénalité unique de 5 %, puis prélèvement automatique de ce qui est disponible, toutes les heures | `fisc.js` (`LOAN_RULES`) |
| Saisie | Le prélèvement prend le portefeuille puis la banque, **jamais en dessous de zéro** | `seize()` |
| Régulateur | Freine les gains quand les PND en circulation grimpent trop vite (seuil et plancher réglables) | `economy-balance.js` |
| Santé de l'économie | `/impots economie` : PND en circulation, création sur 7 jours, sources et dépenses | `economy-balance.js` |
| Événement « faillite » | Le code `economy.bankrupt` existe dans le bus d'événements, **sans règle qui le déclenche** | `bot/event-bus.js` |

Il n'existe **ni facture, ni faillite, ni journal comptable consultable**. La monnaie est le PND, par
serveur (aucun solde ne passe d'un serveur à l'autre).

### F-1 — Qui peut émettre une facture ?

| Choix | Description | Conséquences |
| --- | --- | --- |
| A | Seulement le staff (OWNER, admins) au nom du serveur | Simple, peu d'abus ; sert aux amendes et aux services du serveur. Les membres ne peuvent pas facturer entre eux. |
| B | Tout membre peut facturer un autre membre, qui accepte ou refuse | Économie entre membres (services, commandes) ; risque de harcèlement par factures → anti-spam obligatoire. |
| C | A + B, avec une entreprise (`/business`) comme émettrice | Le plus riche ; demande de lier factures et entreprises, donc plus de travail et plus de règles. |

**Recommandé : B**, avec acceptation obligatoire (une facture non acceptée ne coûte rien), 3 factures
en attente au plus par émetteur et par destinataire, blocage possible d'un émetteur. Le staff garde A
pour les amendes. C peut venir plus tard.

### F-2 — Que se passe-t-il quand une facture acceptée n'est pas payée à l'échéance ?

| Choix | Description | Conséquences |
| --- | --- | --- |
| A | Rien : elle reste due, rappel au débiteur | Aucune contrainte, la facture perd son sens. |
| B | Pénalité (ex. 5 %, une seule fois) puis prélèvement automatique de ce qui est disponible, comme les prêts | Cohérent avec l'existant ; jamais de solde négatif. |
| C | B + interdiction de `/pay`, `/pret` et des jeux à mise jusqu'au paiement | Plus dissuasif ; un membre peut être bloqué longtemps s'il n'a rien. |

**Recommandé : B**, même mécanique que les prêts (déjà testée), échéance de 1 à 14 jours au choix de
l'émetteur. Une facture n'est jamais prélevée avant d'avoir été acceptée.

### F-3 — Faut-il une faillite, et qu'entraîne-t-elle ?

Une faillite n'a de sens que si les dettes (prêts, factures) peuvent dépasser ce que possède le membre.

| Choix | Déclencheur | Effet |
| --- | --- | --- |
| A | Pas de faillite : les dettes restent dues et sont prélevées dès que de l'argent arrive | Simple ; un membre très endetté ne voit jamais ses gains. |
| B | Dettes impayées depuis N jours (ex. 14) **et** fortune nulle | Les dettes restantes sont effacées ; le membre est « en faillite » pendant N jours : pas de prêt, pas de facture émise, pas de mise au casino ; annonce facultative dans le salon économie. |
| C | B, mais demandée par le membre lui-même (`/faillite declarer`) | Le membre choisit de repartir de zéro ; peut servir à fuir une dette → délai minimum entre deux faillites (ex. 30 jours). |

**Recommandé : B + C combinés** : déclaration volontaire possible, faillite automatique au-delà de
14 jours de dette avec fortune nulle ; durée 7 jours ; une faillite au plus tous les 30 jours ; les
créanciers (membres) sont prévenus et la partie effacée est **perdue pour eux** (à dire clairement), ou
compensée par la caisse du serveur si l'OWNER le veut (option à trancher : **F-3bis**).

### F-4 — Journal comptable : qui voit quoi ?

| Choix | Visibilité |
| --- | --- |
| A | Chacun voit ses propres mouvements ; le staff voit tout |
| B | A + journal public anonymisé (totaux par jour : impôts, prêts, factures) |
| C | Tout public (qui a payé qui) |

**Recommandé : B.** C expose des informations privées entre membres ; A suffit au contrôle.

### F-5 — Règles anti-abus communes (proposées, à valider)

- Pas de facture à soi-même, à un bot, ni entre comptes détectés comme doubles (`/doublecompte`).
- Montant maximum d'une facture : à fixer (ex. 50 000 PND, comme le prêt maximum).
- Toute action FISC est journalisée côté serveur (identifiants, montants), jamais le contenu des messages.
- Les impôts restent désactivés par défaut ; seul un admin les règle (inchangé).
- Le régulateur s'applique aussi aux PND créés par la caisse (versements du staff).

### F-6 — Ordre de mise en œuvre proposé

1. Factures (F-1, F-2) avec tests ; 2. journal (F-4) ; 3. faillite (F-3), qui dépend des deux premiers.
Estimation : 2 à 3 lots, chacun testé seul.

---

## Partie 2 — EVENT : équipes, calendrier, inscriptions, compétitions, résultats

### Ce qui existe déjà (code vérifié)

| Élément | Comportement actuel | Où |
| --- | --- | --- |
| `/event` | Créer, lister, supprimer un événement (date, titre, description) | `slash-commands.ts` |
| `/pndevent` | Liste, création, inscription (`join`), désinscription (`leave`), annulation | `slash-commands.ts` |
| `/tournoi` | Tournoi à élimination directe (morpion, puissance 4), inscriptions par bouton, tableau tiré au sort, matchs créés automatiquement ; persistant en SQLite | `bot/features/tournament.js` |
| Compte à rebours | Salon ou message de décompte vers un événement | `bot/features/event-countdown.js` |
| Giveaways | Tirages au sort | `docs/modules/giveaways.md` |

Il n'existe **ni équipes, ni calendrier partagé, ni classement de résultats** au-delà du champion d'un
tournoi. Deux commandes d'événements coexistent (`/event` et `/pndevent`).

### E-1 — Une seule commande d'événements ?

| Choix | Conséquences |
| --- | --- |
| A | Garder `/event` et `/pndevent` | Rien à migrer ; les membres continuent de confondre les deux. |
| B | Fusionner dans `/event` (créer, liste, join, leave, annuler, calendrier), `/pndevent` gardé en alias puis retiré | Plus simple pour les membres ; demande de migrer les événements existants (sans perte). |

**Recommandé : B**, avec la mécanique des familles (décision 157) : les anciens chemins continuent de
marcher pendant la transition.

### E-2 — Équipes

| Choix | Description | Conséquences |
| --- | --- | --- |
| A | Pas d'équipes : inscriptions individuelles | Rien à faire. |
| B | Équipes libres : un capitaine crée l'équipe, invite (le membre accepte), taille max par événement | Le plus naturel ; demande anti-spam d'invitations. |
| C | Équipes tirées au sort par le bot parmi les inscrits | Équitable, aucune gestion ; personne ne choisit ses coéquipiers. |
| D | B et C au choix de l'organisateur, événement par événement | Le plus souple ; un peu plus de code. |

**Recommandé : D**, taille 2 à 10, un membre dans une seule équipe par événement, capitaine
transférable, équipe dissoute si elle tombe à zéro.

### E-3 — Calendrier

| Choix | Description |
| --- | --- |
| A | `/event calendrier` : liste des 30 prochains jours, par semaine |
| B | A + événements planifiés Discord (onglet « Événements » du serveur) créés automatiquement |
| C | B + rappels privés aux inscrits (24 h et 1 h avant) |

**Recommandé : C.** Les événements planifiés Discord demandent la permission « Gérer les événements »
au bot (permission non sensible) ; les rappels sont désactivables par chaque membre.

### E-4 — Compétitions et résultats

| Choix | Description | Conséquences |
| --- | --- | --- |
| A | Résultats saisis par l'organisateur (1er, 2e, 3e) | Simple ; dépend de l'honnêteté de l'organisateur. |
| B | Résultats calculés automatiquement quand le jeu est géré par le bot (tournois existants), saisis sinon | Fiable pour les jeux du bot. |
| C | B + classement saisonnier (points par place, remise à zéro par saison avec `/saison`) | Donne une continuité ; à relier aux saisons existantes. |

**Recommandé : C**, avec contestation possible d'un résultat saisi pendant 24 h (le staff tranche).

### E-5 — Récompenses

| Choix | Conséquences |
| --- | --- |
| A | Aucune récompense automatique | Aucun effet sur l'économie. |
| B | Récompense en PND fixée par l'organisateur, payée par la caisse du serveur (LE FISC) | Relie EVENT et FISC ; la caisse doit être alimentée ; limite par événement nécessaire. |
| C | B + rôle temporaire de vainqueur (rôle sans permission, durée 7 jours) | Visible ; passe par `role-grant-guard` (jamais un rôle protégé). |

**Recommandé : C**, récompense plafonnée (ex. 10 000 PND par événement), payée seulement si la caisse
le permet, jamais de création de PND hors caisse.

### E-6 — Ordre de mise en œuvre proposé

1. Fusion `/event` (E-1) ; 2. calendrier et rappels (E-3) ; 3. équipes (E-2) ; 4. résultats et
classement (E-4) ; 5. récompenses (E-5, dépend de la caisse FISC).

---

## Ce que l'OWNER doit trancher

F-1, F-2, F-3 (+ F-3bis : compensation des créanciers par la caisse ?), F-4, F-5 (montant maximum),
E-1, E-2, E-3, E-4, E-5. Une réponse courte suffit (« F-1 B, F-2 B… »). Rien n'est codé avant.
