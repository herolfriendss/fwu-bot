# Rapport avant mise en production (11/12/2026)

Ce rapport fait le point avant toute mise en production. Rien n'a été déployé, redémarré ni modifié en production.

## 1. Code

- **Fusionnées dans main :** #270 (vite), #271 (`bun.lock`), #272 (audit vocal, décisions 167 à 171), puis #269 (lot complet, commit `ad2f498`).
- **Contrôles sur main :** les 7 contrôles CI sont verts.
- **Contrôles locaux** sur l'arbre fusionné, identique à main :
  - tests bot : 2047/2047, aucun test ignoré ;
  - tests site : 407/407 ;
  - types, lint et build : OK ;
  - test de fumée : 5 220 exécutions, aucun problème ;
  - audit des commandes : 0 commande manquante ;
  - audit des réponses aux interactions : aucune interaction sans réponse.
- **Bugs connus bloquants : aucun.**

## 2. Recette sur un vrai Discord (serveur Test, application de test, PRIME seul)

| Bloc | Lignes | Résultat |
|---|---|---|
| Démarrage et isolement | D1, D2 | ✅ OK |
| Configuration depuis Discord | C1 à C4 (`/setup`, `/sysp config role/admin-role/whitelist-role`, `/quota … palier`) | ✅ OK |
| Sanctions, hiérarchie, palier 0 | H1 à H8 (tempmute, unmute, refus d'un membre, warn, bouclier palier 0, quotas) | ✅ OK |
| Isolement des serveurs | Refus « serveur non autorisé », départ automatique d'un serveur hors liste | ✅ Observé pendant la mise en place |
| WHITELIST, divers | W1 à W4, X1 à X5 | ⏸ Non joué |
| Phase 2 (monobot) : vocal privé, rôles perso, DOG, LE FISC, EVENT, musique | Recettes de `docs/recettes/` | ⏸ Non joué (suspendu par l'OWNER) |
| Échanges entre bots | Baux de domaine, relais IA et logs, reprise | ⏸ Non joué |

**Écarts trouvés pendant la recette :** aucun dans le code du bot. Trois corrections de **documentation et d'outillage** ont été faites :
1. Il manquait `SITE_URL` et `BOT_SYNC_SECRET` dans la procédure. Le simulateur local `bot/scripts/test-sync-server.mjs` a été ajouté, avec ses tests.
2. PRIME seul ne publie que ses propres commandes. La recette `prime.md` et le guide `phase2-monobot.md` ont été écrits.
3. Le chemin exact de la commande est `/sysp config …`.

## 3. Ce qui reste avant la production

| # | Action | Qui | Bloquant ? |
|---|---|---|---|
| 1 | Fusionner dans main la branche de recette (simulateur, recettes, rapport) | OWNER (autorisation de PR et de fusion) | Non : outillage de test uniquement |
| 2 | Identifiant Supabase sur le VPS, migration `bot_ai_memory_audit` (appliquée par `/maj`) | OWNER | Oui pour l'IA |
| 3 | `/maj lancer`, puis contrôle (11 bots en ligne, version = main, `/status`, console) | OWNER lance, je contrôle | C'est la mise en production |
| 4 | Restauration réelle d'une sauvegarde, webhook d'alerte | OWNER (accès VPS) | Recommandé |
| 5 | Recettes restantes (§2) | OWNER, quand il le souhaite | Non, mais les fonctions concernées restent validées seulement en simulation |

Aucune rotation de secrets n'est nécessaire (décision du 11/12).

## 4. Risque résiduel

Les fonctions non jouées sur Discord sont couvertes par 2 047 tests automatiques, mais pas encore par un essai réel : vocal privé, rôles perso, DOG, LE FISC, EVENT, musique et échanges entre bots. Le premier contact réel aura donc lieu en production.

Pour limiter ce risque, après `/maj lancer` :
- surveiller la console et `/status` pendant la première heure ;
- garder la procédure de retour arrière de `/maj` prête.
