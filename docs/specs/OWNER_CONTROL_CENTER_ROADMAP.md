# FWU — Centre de commandement OWNER et feuille de route d'amélioration

**Statut :** proposition validée par l'OWNER pour intégration à la feuille de route.  
**Périmètre :** site/dashboard central, six applications Discord existantes, services partagés et serveur Discord.  
**Règle absolue :** aucune fusion, aucun déploiement, aucune migration distante, aucun changement de configuration Discord/VPS sans validation explicite de l'OWNER.

## 1. Objectif final

Fournir à l'OWNER un point d'entrée unique, sécurisé et utilisable sur ordinateur comme sur téléphone, pour superviser l'état de tous les bots et du serveur Discord, comprendre les incidents, consulter l'activité et déclencher les actions autorisées depuis une interface cohérente.

Le site existant développé avec Claude est le point de départ. Il doit être audité et consolidé, pas remplacé à l'aveugle. Conserver les pages, données, flux et fonctions existants tant que leur rôle n'a pas été compris et que leur remplacement n'a pas été validé.

## 2. Périmètre fonctionnel cible

### A. FWU CONTROL — supervision et pilotage de la flotte
- Vue d'ensemble des profils fwu, guard, fdpdlavoc, suckme, fisc et investplus : disponibilité, latence/dernier heartbeat, version, uptime, mémoire/CPU si disponibles, erreurs récentes et état de synchronisation.
- Fiche par bot : santé, commandes, modules, permissions Discord requises/manquantes, activité, journaux, incidents et historique de redémarrage.
- Actions contrôlées : redémarrage individuel, maintenance, activation/désactivation d'un module lorsque l'API existante le permet, demande de diagnostic et synchronisation de configuration.
- Distinguer explicitement « bot connecté », « bot fonctionnel » et « commandes réellement opérationnelles ».

### B. SENTINEL — surveillance et réponse aux incidents
- Surveillance indépendante du VPS et du site, heartbeat de chaque profil, base partagée, stockage, outbox, sauvegardes et files de tâches.
- Détection des pannes répétées, dérives de mémoire/CPU/disque, erreurs Discord, perte de permissions, retards de synchronisation et jobs bloqués.
- Centre d'incidents : gravité, portée, première occurrence, évolution, éléments de preuve, actions déjà tentées, responsable et résolution.
- Alertes dédupliquées et regroupées ; éviter les boucles de notifications.
- Réparation automatique uniquement pour les opérations réversibles, bornées, journalisées et préalablement autorisées. Les actions risquées restent proposées à l'OWNER.

### C. FWU INTELLIGENCE — assistant central
- Résumés d'activité et d'incidents, synthèse de relève staff et rapports quotidiens/hebdomadaires.
- Aide à l'analyse des signalements et des événements de modération ; suggestions argumentées, jamais sanction automatique sur la seule base d'un score IA.
- Génération assistée de règlements, messages, réponses support et annonces avec aperçu avant publication.
- Passerelle fournisseur côté serveur, quotas, coûts, limites, journalisation et protection contre l'exfiltration ; aucune clé fournisseur dans le navigateur ni dans les dépôts.
- L'IA ne reçoit que les données nécessaires et respecte les règles de rétention et d'accès.

### D. SECURITY — permissions et intégrité
- Matrice centralisée des rôles OWNER / SYS+ / SYS / modération / membre, cohérente entre dashboard, API et bots.
- OWNER reste l'autorité suprême unique ; aucun rôle, bot, administrateur délégué ou appel API ne peut se promouvoir OWNER, retirer l'autorité OWNER ou contourner ses protections.
- Vérification périodique des permissions Discord réellement accordées, des intégrations, webhooks, rôles élevés et changements de configuration.
- Journal d'audit append-only : acteur, profil, action, cible, motif, résultat, horodatage, identifiant de corrélation et preuve utile.
- Alertes sur actions anormales du staff, élévations de privilèges, modifications de rôles/salons et perte de permissions.
- Revue des secrets, rotation, moindre privilège, RLS Supabase, OAuth/PKCE, signatures Discord, sessions, CSRF, rate limits et politiques de rétention.

### E. Gestion du serveur Discord
- **FWU MEMBER CARD** : fiche membre consolidant ancienneté, activité, rôles, sanctions et dossiers accessibles au staff selon ses permissions ; aucune donnée privée non nécessaire.
- **FWU CASES** : dossiers de modération avec preuves, motif, responsable, statut, historique et procédure d'appel.
- **FWU STAFF CENTER / STAFF WATCH** : candidatures, disponibilités, absences, décisions du staff, détection d'abus et alertes d'élévation de privilèges.
- **FWU WELCOME** : parcours d'accueil, vérification, rôles initiaux et messages adaptés, avec règles anti-raid.
- **FWU EVENTS / POLLS / SUGGESTIONS** : calendrier, inscriptions, rappels, sondages vérifiés et suggestions avec suivi des décisions.
- Vue agrégée des membres, arrivées/départs, salons, rôles, permissions, sanctions, tickets, signalements, événements et activité vocale selon les scopes disponibles.
- Dossiers membres : sanctions actives et passées, WET/UNWET, appels, notes staff autorisées et historique des interventions.
- Outils de modération depuis le site avec aperçu, vérification de hiérarchie et confirmation renforcée.
- Gestion des rôles et salons seulement si les permissions Discord et les règles OWNER l'autorisent ; aucune modification de masse implicite.
- Les actions WET/UNWET restent soumises aux règles dédiées, preuves, audit et garde-fous de réversibilité.

### F. Automations Studio
- **FWU COMMAND CENTER** : catalogue unifié des commandes, bot propriétaire, préfixe, permissions, état réel, version et historique des erreurs.
- **FWU SAFE MODE** : isoler un profil ou module en mode dégradé après anomalie grave, sans couper les autres bots ; sortie du mode sécurisé contrôlée.
- Tâches planifiées, annonces, rappels, rapports, nettoyages et routines d'administration.
- Prévisualisation, fuseau horaire explicite, limites de fréquence, historique d'exécution, bouton pause et reprise.
- Approbation OWNER obligatoire pour toute automatisation destructive, de masse ou touchant aux permissions.

### G. Économie et communauté
- **PND Missions / Achievements / Seasons** : objectifs quotidiens et hebdomadaires, succès, classements saisonniers et récompenses configurables.
- **PND Marketplace / Transfers** : boutique virtuelle, transferts avec limites, journal immuable et détection de transactions inhabituelles.
- **PND Wrapped** : bilans périodiques de l'activité communautaire, avec données agrégées et respect de la vie privée.
- **Vocal intelligent** : salons temporaires, invitations, limites, propriété, anti-intrusion, statistiques de fréquentation et reprise après panne.
- Vue de l'économie PND, transactions, soldes agrégés, boutique, investissements et anomalies.
- Détection des transferts inhabituels et journal d'ajustements.
- Aucun crédit/débit ou changement économique de masse sans motif, aperçu et confirmation explicite.

## 3. Niveaux d'action et garde-fous

1. **Lecture seule :** santé, statistiques, journaux, permissions observées, configuration non secrète.
2. **Action réversible simple :** redémarrage d'un bot, pause d'une tâche, activation d'un module déjà autorisé ; confirmation et audit.
3. **Action sensible :** sanction, attribution/retrait de rôle, modification de configuration de serveur, publication, changement d'accès ; aperçu détaillé, motif et confirmation OWNER.
4. **Action critique ou irréversible :** suppression de données, migration destructive, rotation/révocation de secrets, suppression de salons/rôles, action de masse ou déploiement ; verrouillage par défaut, sauvegarde/plan de retour arrière et validation explicite OWNER juste avant exécution.

Les contrôles d'autorisation sont effectués côté serveur à chaque action, jamais uniquement masqués dans l'interface. Les identifiants de session et secrets ne sont jamais transmis au client.

## 4. Audit préalable du site Claude

Avant toute refonte :
- inventorier le dépôt, framework, routes, composants, API, schéma Supabase/migrations, authentification Discord, rôles et variables d'environnement ;
- cartographier chaque écran vers ses sources de données et les actions qu'il déclenche ;
- vérifier les divergences entre dashboard, bots, SQLite partagée, PostgreSQL/Supabase et état Discord réel ;
- tester les erreurs, états vides, données périmées, doublons d'événements, reconnexion et permissions insuffisantes ;
- examiner responsive/mobile, accessibilité, performance, logs, sécurité, tests et CI ;
- identifier les pages à conserver, corriger, fusionner ou retirer, sans suppression avant inventaire et validation.

Livrable : rapport écran par écran (fonction, source, statut, défaut, risque, correction et test de non-régression).

## 5. Synchronisation et architecture

- Conserver les six profils spécialisés et leurs responsabilités ; le dashboard est une couche de contrôle, pas un bot monolithique.
- Réutiliser en priorité les mécanismes existants : API de synchronisation, rapports de santé, événements persistants, outbox, bases partagées et journaux.
- Définir un contrat versionné pour les snapshots et commandes : identifiant unique, profil cible, acteur, horodatage, expiration, idempotence, résultat et corrélation.
- Les bots envoient des états et événements ; le site ne déduit jamais qu'une action a réussi avant l'accusé de réception du bot/Discord.
- Détecter les états périmés et afficher « inconnu / données anciennes » plutôt qu'un faux statut vert.
- Toute commande distante est authentifiée, autorisée, limitée en débit, journalisée et protégée contre le rejeu.
- Éviter les doubles sources de vérité : définir clairement quelle base possède chaque donnée et comment les conflits sont résolus.

## 6. Plan de réalisation

### Phase 0 — Inventaire et sécurité
Audit complet du site existant, des APIs, migrations, secrets, permissions et flux de données. CodeQL, audits de dépendances, analyse des secrets et revue manuelle des surfaces critiques. Aucun déploiement ni migration distante.

### Phase 1 — Fiabilisation du socle
Corriger les bugs existants, harmoniser les contrats de synchronisation, les statuts de santé, les événements et la gestion des erreurs. Ajouter tests d'intégration et non-régression.

### Phase 2 — CONTROL + SENTINEL
Consolider la vue flotte, les diagnostics, les incidents, alertes dédupliquées, historique et actions réversibles supervisées.

### Phase 3 — SECURITY + administration Discord
Matrice d'accès, audit complet, contrôle des permissions, dossiers membres et actions serveur avec prévisualisation et confirmations.

### Phase 4 — INTELLIGENCE + Automations Studio
Résumés, aide à la modération, rapports, tâches planifiées et approbations.

### Phase 5 — économie, analytics et expérience
Vues PND, statistiques avancées, recherche globale, exports, notifications mobiles et amélioration ergonomique.

### Phase 6 — staging et mise en service
Tests sur serveur Discord de staging et applications de test, vérification des permissions réelles, test de restauration, recette OWNER, puis seulement proposition de mise en production.

## 7. Critères d'acceptation

- L'OWNER peut identifier en moins d'une minute quel bot ou service est défaillant et pourquoi.
- Chaque action distante est attribuable, autorisée, corrélée et visible dans le journal d'audit.
- Un bot hors ligne, un heartbeat ancien ou une synchronisation en retard ne peut pas apparaître comme sain.
- Les six profils sont isolés fonctionnellement, mais visibles dans une console commune.
- Les protections OWNER sont testées contre les escalades et les contournements via API, dashboard et Discord.
- Les actions sensibles ont une prévisualisation, une confirmation et une procédure de retour arrière lorsque possible.
- Les tests automatiques couvrent permissions, synchronisation, erreurs réseau, doublons, reprise et non-régression.
- Le site reste utilisable sur mobile sans sacrifier les contrôles de sécurité.

## 8. Hors périmètre sans autorisation explicite

Pas de fusion de PR, modification de `main`, déploiement VPS/Render, changement Discord réel, création/révocation d'applications ou tokens, rotation de secrets, migration distante, suppression de données ou opération irréversible sans accord explicite de l'OWNER.
