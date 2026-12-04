> **Remplacée le 04/12 par la décision OWNER « Flotte de 11 bots » (DECISIONS.md, n° 72).**

# Décision d’architecture — déploiement monobot FWU

Date : 30 novembre 2026  
Statut : stratégie de déploiement prioritaire, définie par l’OWNER pour cette mise à jour.

## Décision actuelle

Le déploiement cible privilégie une seule application Discord et un seul processus FWU. Les modules Guardian, modération, vocal, économie, social, support, jeux/cartes, intelligence, automation, analytics et outils système restent des domaines du même produit et du même runtime. Aucun nouveau bot, token ou profil d’application ne doit être créé pour cette stratégie.

La décision précédente [DECISION_ARCHITECTURE_FLEET.md](DECISION_ARCHITECTURE_FLEET.md) est conservée comme historique. Son architecture de déploiement spécialisée n’est plus la cible de cette mise à jour. Le support de profils déjà présent dans le code n’autorise pas à démarrer, installer ou créer une flotte.

## État réel observé sur la branche

- `bot/index.js` et `bot/bot-runtime.js` peuvent faire traiter au profil `fwu` les événements des domaines sans bail actif; les commandes préfixées disposent aussi de règles de routage par domaine.
- Le fallback n’est pas encore un monobot fonctionnel : la registration slash de `fwu` ne publie que ses commandes propres et `/aide`/`/status`, puis le handler refuse une commande appartenant à un autre profil.
- `src/lib/slash-commands.ts` et `src/lib/bot-profiles.ts` décrivent 190 racines legacy après retrait de 16 racines musicales redondantes ; leurs actions restent accessibles sous `/music player`. `src/lib/monobot-slash.ts` projette actuellement ces fonctions en 29 racines valides et 762 routes exactes. Cette projection n'est pas encore connectée au runtime. Celui-ci annule toute synchronisation qui dépasserait la limite avant de modifier les commandes existantes.
- `scripts/package-fwu-bots.py` produit actuellement cinq archives spécialisées. `ecosystem.v5.config.cjs` démarre un seul processus historique, mais les archives, le catalogue et les installateurs gardent une logique de flotte.
- L’API et la console ont encore des vues/scopes de profils. Toute convergence doit préserver l’isolation serveur et les contrôles OWNER au backend.
- **Blocage de sécurité OWNER confirmé dans l'audit existant** : certaines mutations bot-sync acceptent `actorId` dans le corps après authentification du profil. Le secret prouve le processus appelant, pas l'identité humaine déclarée. Les changements OWNER doivent passer à une preuve Discord/OAuth indépendante ou échouer fermés avant activation en production.

## Backlog de convergence

1. **Surface de commandes** — inventaire et projection en groupes cohérents réalisés localement ; conserver les commandes sensibles slash-only et intégrer/tester les routes sans supprimer de handlers.
2. **Registration et dispatch** — faire enregistrer au monobot le catalogue consolidé, router chaque commande vers son vrai handler et appliquer les permissions existantes. Tester chaque définition contre un handler réel.
3. **Runtime** — rendre le mode monobot explicite et sûr; ne pas lancer de workers spécialisés ni de profil dormant par défaut.
4. **Packaging** — faire de la livraison une application et un processus uniques. Conserver les anciens artefacts comme archives tant que la nouvelle livraison n’est pas vérifiée; ne pas générer de tokens.
5. **Dashboard/API** — remplacer les contrôles de flotte par les domaines du runtime unique, tout en gardant les permissions OWNER vérifiées côté serveur et les réglages persistants après redémarrage.
6. **Migration/recette** — fournir une procédure réversible et des tests locaux; toute modification Discord, VPS, secrets, migration distante ou déploiement reste une action OWNER séparée.

## Critères d’acceptation

- Un seul profil réellement livré et un seul processus Discord pour la cible monobot.
- Toutes les commandes publiées ont un handler; aucune commande enregistrée au-delà des 100 racines.
- Tous les domaines actifs restent accessibles par commandes Discord, avec une hiérarchie de permissions inchangée.
- L’état et les réglages persistent après redémarrage; les erreurs de synchronisation sont visibles et ne retirent pas silencieusement des commandes.
- Aucun identifiant OWNER n’est modifié; aucune configuration de production ni migration distante n’est appliquée pendant le développement.
