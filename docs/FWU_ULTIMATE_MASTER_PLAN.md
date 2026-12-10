# FWU ULTIMATE — cahier des charges maître

> **Document historique (10/12/2026).** Ne sert plus à ordonnancer le travail : références actuelles `docs/FWU_BACKLOG.md`, `docs/FWU_EXECUTION_ROADMAP.md`, `FWU_SESSION_HANDOFF.md` et `DECISIONS.md` (prioritaire en cas de contradiction). Conservé tel quel pour l'historique.

Version de travail : 30 novembre 2026  
Branche de référence : `work/fwu-ultimate-autonomous-2026-11-28`  
PR de travail : #138 — brouillon, jamais fusionnée automatiquement.

> **Stratégie de déploiement actuelle : monobot.** La décision de flotte décrite plus bas est historique et est remplacée pour cette mise à jour par [DECISION_ARCHITECTURE_MONOBOT.md](architecture/DECISION_ARCHITECTURE_MONOBOT.md). Le code existant devra converger vers un seul profil runtime après regroupement des 190 commandes racine restantes (limite Discord : 100); aucun bot ou token additionnel ne doit être créé.

**État vérifié au 30/11/2026 : le runtime monobot n'est pas encore implémenté.** Le code répartit toujours les commandes sur six profils historiques ; le plan d'inscription et les contrôles d'interaction restent liés à ces profils. `/sysp` et `/setup` ne prouvent donc pas que le catalogue entier fonctionne sur une seule application. Cette phrase est une cible, pas une capacité livrée. Seize racines musicales redondantes ont été retirées ; la lecture garde ses chemins `/music player`. Les 190 racines restantes dépassent encore la limite monobot. Voir les critères et les blocages dans [DECISION_ARCHITECTURE_MONOBOT.md](architecture/DECISION_ARCHITECTURE_MONOBOT.md).

## 1. Objectif et principes

FWU Ultimate est un bot Discord unique, un backend central et un dashboard. Le membre doit trouver facilement les commandes, comprendre ses propres droits, participer à la vie du serveur et suivre sa progression. Le staff doit disposer d'un espace de travail unifié. L'OWNER conserve seul l'autorité technique ultime.

Principes non négociables :

- Préserver les fonctionnalités déjà développées : WET/UNWET, musique, SYS/SYS+, DOG/MENOTTE, WAKEUP, économie, IA, SENTINEL, tickets, automatisations, sécurité et dashboard.
- Ne pas confondre rôle communautaire, rang d'activité, permission Discord, permission applicative et autorité OWNER.
- Les nouvelles applications Discord ne sont pas considérées comme créées avant leur création effective par l'OWNER.
- Aucun déploiement, changement Discord, migration distante ou modification de VPS sans validation explicite et accès réel.
- Toute opération sensible est journalisée, bornée, vérifiée côté serveur et réversible lorsque cela est possible.

## 2. Plan historique de flotte — remplacé par la cible monobot

Le tableau ci-dessous décrit les profils réservés par l'ancienne architecture. Il est conservé comme inventaire du code existant; il ne constitue pas un plan de création, de packaging ou d'activation d'applications. La cible actuelle est un seul runtime `fwu` avec les modules regroupés, conformément à [la décision monobot](architecture/DECISION_ARCHITECTURE_MONOBOT.md).

| Profil | Nom | Préfixe réservé | Responsabilité |
|---|---|---:|---|
| `fwu` | FWU PRIME | `p` | Supervision, commandes OWNER, gestion SYS+/permissions, aide, configuration globale, rapports |
| `guard` | GUARD | `g` | Sécurité, anti-raid, sanctions, WET/UNWET, protection |
| `fdpdlavoc` | FDPDLAVOC | `v` | Musique, radio, salons temporaires et outils vocaux |
| `suckme` | SUCK ME | `s` | DOG, MENOTTE, WAKEUP, rôles et outils communautaires/staff soumis aux permissions centrales |
| `fisc` | LE FISC | `f` | Banque virtuelle, PND, boutique, récompenses et transactions |
| `investplus` | INVEST PLUS | `i` | Portefeuilles, investissements simulés et patrimoine |
| `social` | SOCIAL | `c` | Profils sociaux, relations, réputation, groupes et disponibilité |
| `event` | EVENT | `e` | Calendrier, inscriptions, événements, saisons et récompenses |
| `dispatch` | DISPATCH | `d` | Routage des demandes, dossiers, tâches et coordination staff |
| `arcade` | ARCADE | `a` | Mini-jeux, duels, tournois, énigmes et activités |
| `authority` | AUTHORITY | `h` | Demandes de dérogation et validations exceptionnelles |

État du code au 30/11/2026 : les six profils historiques `fwu`, `guard`, `fdpdlavoc`, `suckme`, `fisc` et `investplus` restent les seuls profils livrables par les packages actuels. SOCIAL, EVENT, DISPATCH, ARCADE et AUTHORITY sont maintenant déclarés dans le catalogue comme profils `planned` et `optional`, avec préfixes réservés `c`, `e`, `d`, `a`, `h`. Ils n'ont encore aucun catalogue de commandes ni package ; le runtime refuse leur démarrage et l'API bot-sync refuse leur authentification. Leur activation exige la création réelle des applications par l'OWNER, puis la définition des handlers, de la matrice SQL, des permissions, des secrets, des allowlists et des packages dédiés. `/authority` reste porté par SUCK ME jusqu'à ce chantier. Le profil `fwu` est destiné à devenir FWU PRIME avec une nouvelle application/token créé par l'OWNER ; l'application en quarantaine n'est pas présumée récupérée.

### Préfixes

Préfixes à symboles, tous distincts (décision OWNER du 05/12, retour aux symboles d'avant) :

`*` Bot principal · `+` GUARD · `;` FDPDLAVOC · `=` SUCK ME · `-` LE FISC · `$` INVEST PLUS · `?` SOCIAL · `!` EVENT · `&` DISPATCH · `~` ARCADE · `^` AUTHORITY.

Les commandes slash restent la méthode principale. Le préfixe sert de raccourci simple et permet au bot propriétaire d'indiquer la bonne syntaxe lorsqu'un membre saisit le préfixe d'un autre bot. Les commandes sensibles restent slash-only et soumises aux mêmes vérifications serveur.

## 3. Expérience membre

### Aide et découverte

- `/aide` : ouvrir l'aide personnelle.
- `/aide publier` : publier ou actualiser un embed permanent dans le salon choisi (action réservée au personnel autorisé).
- L'embed comporte des boutons par rubrique : profil, permissions personnelles, classement, événements, vocal, jeux, économie, tickets et assistance.
- Les boutons répondent de façon éphémère pour ne pas encombrer les salons.
- L'aide n'affiche que les fonctions disponibles sur ce serveur et les commandes accessibles au membre. Elle n'expose jamais OWNER, les permissions avancées d'autres utilisateurs, les secrets ni les procédures sensibles.

### Profil et permissions

- `/profil` et `/profil @membre` : carte du membre, rôles visibles, ancienneté, rang, badges, statistiques autorisées et progression.
- `/aide-perm` : expliquer uniquement les droits réellement accordés au demandeur, les commandes accessibles, les quotas utilisés/restants, les limites, les expirations et la façon légitime de demander un accès.
- Aucun détail privé de modération, note interne, historique de sanction, donnée privée d'un autre membre ou permission OWNER n'est exposé dans le profil public.
- Les quotas proviennent de la source serveur de vérité et ne sont jamais estimés depuis le texte d'un rôle.

### Classements et reconnaissance

- `/top` : top 10 hebdomadaire général.
- Classements distincts : écrit, vocal, événements, contribution communautaire et classements saisonniers.
- Pondération initiale proposée pour le score général : 40 % écrit, 40 % vocal, 10 % événements, 10 % contribution. Les scores sont normalisés et plafonnés pour que les volumes bruts ne dominent pas.
- Anti-abus : messages dupliqués, spam, comptes automatisés, AFK, temps de vocal artificiel et activités sans interaction utile sont exclus ou plafonnés.
- Les données collectées sont minimales : compteurs et événements nécessaires, jamais le contenu privé des conversations.
- Récompenses hebdomadaires : rangs temporaires de 7 jours et distinctions TOP 10 ; progression permanente et titres accessibles à tous.
- Un rang d'activité ne donne jamais de permissions staff, SYS, SYS+ ou OWNER.

### Modules communautaires

- PARTY FINDER : recherche de coéquipiers par jeu, niveau, disponibilité et taille de groupe.
- BOUNTY : missions communautaires proposées par les membres, échéance, preuve, validation et récompense.
- DROP : récompenses surprises et chasses aux indices.
- PARTY ROOM : création de salons temporaires pour jouer, discuter ou écouter de la musique.
- MENTOR : mise en relation volontaire entre nouveaux membres et mentors.
- STORY LIVE : histoires interactives à choix collectifs.
- HELP CALL : demande d'aide orientée vers le bon service.
- PULSE : disponibilité volontaire et temporaire.
- REPLAY : résumé hebdomadaire individuel, records, événements et progression.
- COMMUNITY LAB : propositions, votes et suivi des idées.
- CITY : univers collectif persistant, quartiers et espaces communautaires.
- LEGACY : héritage des accomplissements, records et contributions.
- COLLECT et HALL OF FAME : objets/carte à collectionner et galerie communautaire.
- CLANS : équipes, objectifs et compétitions.

### Vie virtuelle et jeux

- FWU LIFE : logement virtuel, animaux, emplois, véhicules, inventaire et décoration.
- FWU BATTLE : personnages, classes, équipements, duels, boss et tournois.
- FWU MYSTERY : énigmes, secrets, chasses au trésor et aventures collaboratives.
- FWU SEASONS : saisons thématiques, progression gratuite, quêtes individuelles et collectives, récompenses limitées.
- Les biens et investissements sont fictifs et utilisent la monnaie virtuelle du serveur. Aucun pari ou gain en argent réel.

## 4. Centre Staff

Une commande `/staff` ouvre un panneau adapté aux permissions effectives de l'utilisateur. Le staff découvre les fonctions par domaine, toutes portées par le runtime unique.

Modules :

- STAFF CENTER : vue des tickets, signalements, dossiers, incidents, tâches, événements et disponibilité de l'équipe.
- CASES : dossier structuré, responsable, preuves, notes privées, chronologie, statut et clôture.
- TASKS : répartition des tâches, priorités, échéances, rappels et réaffectation.
- SHIFT : disponibilités, permanences, absences et relais.
- HANDOVER : transmission des dossiers et tâches au modérateur suivant.
- KNOWLEDGE : procédures internes, règlement, guides de traitement et FAQ.
- EVIDENCE : preuves protégées, empreintes, provenance, accès contrôlé et politique de conservation.
- TIMELINE : chronologie des événements significatifs.
- EARLY WARNING : détection d'anomalies et signaux précoces, sans sanction automatique.
- STAFF PERFORMANCE : délais, résolution, qualité contrôlée et participation ; pas de classement fondé sur le volume de sanctions.
- STAFF INTELLIGENCE : aide IA pour résumer, classer et préparer des réponses, sans pouvoir prononcer seule une sanction définitive.

## 5. FWU PRIME — OWNER Desk

Commandes prévues, OWNER uniquement :

- `/owner` : centre de contrôle.
- `/owner status` : état du bot, du backend et des dépendances.
- `/owner member` : administration d'un membre.
- `/owner roles` et `/owner permissions` : hiérarchie et droits.
- `/owner quotas` : quotas SYS+ et limites.
- `/owner modules` : activation des modules.
- `/owner audit` et `/owner investigate` : journal et dossier consolidé.
- `/owner sync` : synchronisation des profils.
- `/owner maintenance` : maintenance contrôlée.
- `/owner backup` et `/owner restore` : sauvegardes et restauration.
- `/owner pending` et `/owner approve` : opérations en attente et validations.
- `/owner health` et `/owner staff-review` : santé technique et bilan staff.
- `/owner rollback` : retour arrière sur opérations réellement réversibles.

L'OWNER technique unique est identifié par `PND_OWNER_DISCORD_ID`. Les rôles Discord ne peuvent pas créer, modifier, remplacer ou rétrograder cette autorité. AUTHORITY peut acheminer une demande de dérogation, jamais s'attribuer l'autorité de l'OWNER.

## 6. Économie et patrimoine

- LE FISC : banque virtuelle, transferts, historique, salaires, missions, boutique, enchères, récompenses, objets et journaux de transaction.
- INVEST PLUS : portefeuilles simulés, investissements fictifs, immobilier virtuel, collections valorisées et statistiques de patrimoine.
- Marketplace : listings, échanges, prix historiques et détection des transferts suspects.
- Toute action économique est atomique, idempotente, journalisée et protégée contre les doubles dépenses. Les outils de staff ne modifient pas les soldes sans une opération auditable.

## 7. Sécurité des frontières bot/backend — priorité bloquante

Avant d'élargir la surface fonctionnelle :

1. Remplacer le secret bot-sync partagé par une authentification distincte par profil, avec identité du profil vérifiée cryptographiquement côté serveur.
2. Limiter chaque profil à ses propres actions et serveurs autorisés. Aucun `GET` ne doit exposer tous les réglages de la flotte.
3. Supprimer les accès directs inutiles à la base partagée ; fournir des opérations/API minimales par domaine.
4. Séparer les clés de chiffrement par service/profil.
5. Ne jamais traiter `actorId` fourni par un bot comme preuve d'une action humaine. Les opérations OWNER et administrateur de serveur exigent une preuve indépendante, liée à l'interaction ou à une session authentifiée ; à défaut elles échouent fermées.
6. Tester les cas négatifs : bot A appelant les routes de bot B, lecture d'un autre serveur, acteur falsifié, replay, secret absent, secret incorrect et droits révoqués.
7. Les migrations de secrets exigent une transition coordonnée web + bots + packaging + secrets d'environnement ; aucun secret réel ne doit être committé.
8. Supabase RLS, clés service-role, quotas IA, audit, signatures d'interactions et limites de requête restent des contrôles obligatoires.

## 8. Préservation des fonctions existantes et QA

Chaque chantier doit vérifier qu'il ne retire pas de capacité existante. La CI doit tester les handlers réellement reliés, la surface monobot consolidée (≤ 100 commandes racine), les préfixes, les quotas, les migrations en base de test et le paquet unique. **À l'état actuel, le critère monobot échoue : 190 racines restent définies et la séparation par profil masque le dépassement.** Les commandes refusées par Discord ou non routées ne doivent pas être considérées comme livrées. La compatibilité des profils historiques ne doit pas les rendre installables par défaut. Toute fonctionnalité incomplète reste marquée comme telle ; aucune réussite de test ne doit être inventée.

Ordre de réalisation :

1. Authentification bot/backend, scopes de serveurs, preuve OWNER indépendante et audit.
2. Bootstrap du runtime monobot et compatibilité limitée des paramètres historiques.
3. Préfixes et aide publiée, puis `/profil`, `/aide-perm`, `/top`.
4. Fondations de classement, événements et collecte minimale des compteurs.
5. Staff Center, CASES, TASKS, SHIFT/HANDOVER, KNOWLEDGE et OWNER Desk.
6. Modules communautaires manquants dans le même runtime, sans application Discord distincte.
7. PARTy FINDER, BOUNTY, DROP, PARTY ROOM, MENTOR, STORY LIVE, HELP CALL, PULSE, REPLAY et COMMUNITY LAB.
8. LIFE, CITY, LEGACY, COLLECT, CLANS, BATTLE et SEASONS.
9. Dashboard membre/staff/OWNER et recettes staging.

## 9. Mise à jour automatique de 08 h

Décision : les mises à jour automatiques quotidiennes sont désactivées dans le runtime de la branche de travail. La commande manuelle `/maj` reste disponible et réservée à l'OWNER.

Le planificateur applicatif est désormais inerte même si `FWU_AUTO_UPDATE=on`, et le script `fwu-auto-update.sh` exige un nonce OWNER à usage unique de cinq minutes, lié à la version et consommé atomiquement. `/maj` crée ce nonce après contrôle OWNER ; les appels cron sans nonce ne déploient rien. Le script manuel `update-1942.sh` reste inchangé. Attention : le code déjà en cours d'exécution sur le VPS ne peut pas être modifié par un commit sur une branche GitHub. Aucun accès VPS n'est disponible pour vérifier/neutraliser un ancien cron ou timer externe ; cette vérification reste un blocage OWNER jusqu'à accès réel (`crontab -l`, `systemctl list-timers --all`).

## 10. Limites d'exécution et validation OWNER

- Pas de fusion automatique de la PR.
- Pas de push sur `main`.
- Pas de configuration Discord modifiée.
- Pas de secrets ou tokens réels générés/insérés par chat.
- Pas de migration Supabase distante ni d'opération VPS.
- Application des règles GitHub, création des applications Discord, secrets hébergés, recette staging et migrations distantes : interventions OWNER documentées et reportées jusqu'à accès réel.
