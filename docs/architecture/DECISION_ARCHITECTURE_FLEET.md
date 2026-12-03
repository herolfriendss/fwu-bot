# Décision d’architecture — écosystème FWU unifié

Date : 29 novembre 2026  
Statut : décision OWNER

## Décision

FWU reste un seul produit et un seul écosystème, mais utilise plusieurs applications Discord spécialisées pour répartir les domaines fonctionnels et respecter la limite de commandes racines de Discord par application.

Ce n’est pas un ensemble de bots indépendants : le site FWU reste le centre de contrôle et la source de vérité.

## Répartition

- **FWU PRIME** : nouveau profil central destiné à remplacer l'application historique en quarantaine. Il porte l'autorité OWNER, la gestion SYS+/permissions, le dashboard, l'aide et la coordination. La nouvelle application/token sera créée par l'OWNER ; aucun déploiement ne doit dépendre de l'application en quarantaine.
- **GUARD** : sécurité, modération lourde, Guild Guard, WET/UNWET.
- **FDPDLAVOC** : musique, radio et fonctionnalités vocales.
- **SUCK ME** : DOG, MENOTTE, WAKEUP, rôles, tickets, automatisations et fonctions communautaires. Les autorisations SYS+ sont définies et administrées centralement par PRIME ; SUCK ME ne peut pas s'accorder de privilèges.
- **LE FISC** : économie, casino, jeux et cartes.
- **Invest +** : abonnements et espace membre ; profil optionnel.

## Ce qui doit rester fusionnel

1. Un seul site/dashboard FWU, avec une console OWNER centrale.
2. Une seule base de données partagée et des migrations versionnées.
3. Un catalogue de commandes central, avec un propriétaire de commande explicite.
4. Un journal d’audit et une surveillance centralisés.
5. Une seule autorité technique : `PND_OWNER_DISCORD_ID`. Aucun cofondateur ou rôle serveur ne devient OWNER.
6. Les paramètres de chaque serveur sont synchronisés par le site ; les bots ne deviennent pas des sources de vérité concurrentes.
7. Les modules doivent pouvoir communiquer entre eux sans dupliquer leurs règles métier.

## Garde-fous de déploiement

- Le profil FWU historique reste dans le code et dans les archives de livraison pour permettre son transfert ultérieur.
- Les cinq profils spécialisés peuvent être préparés indépendamment ; aucune application Discord ni aucun token ne doit être créé ou modifié automatiquement.
- La quarantaine de l’application FWU ne doit pas conduire à contourner les règles de Discord ou à créer une nouvelle application sans décision de l’OWNER.
- Aucun salon, rôle ou réglage du serveur Discord ne doit être modifié pendant la préparation.
- WET/UNWET reste strictement OWNER en écriture ; SYS+ conserve uniquement la consultation.
- Toute fusion dans `main` et tout déploiement de production restent soumis à la validation OWNER.

## Conséquence

La livraison cible est une flotte FWU coordonnée par le site central, pas une application Discord unique qui dépasserait les limites de commandes. Le transfert de l’application FWU historique est un chantier séparé, sans bloquer la cohérence du site ni les autres domaines.
