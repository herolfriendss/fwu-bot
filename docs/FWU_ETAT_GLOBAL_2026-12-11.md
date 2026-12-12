# FWU V2 : état global et plan de finalisation (11/12/2026)

> **Mise à jour du 12/12** : voir `docs/FWU_AUDIT_CORRECTIONS_2026-12-12.md` — palier 0 % protégé pendant une panne PostgreSQL (`/banmot`, piège, `/raid purge`, hiérarchie), `/aide commande`, et constat : `main` n'a **aucune** protection effective (le ruleset « fwu » ne cible aucune branche). Lignes 4, 8 et 11 ci-dessous à lire avec ce document.

Établi avant toute nouvelle modification, sur l'**état final simulé** : `main` (b87a2de) + #270 + `bun.lock` régénéré + #269 + #272, fusionnés dans un répertoire jetable (aucune fusion réelle).

**Règle de lecture.** « Code présent » ne veut pas dire « fonctionne ». Aucun serveur Discord de test n'existe encore (§35). Aucun test n'a donc été fait sur un vrai Discord depuis ce dépôt. Le dernier relevé réel connu date du 05/12 (`FWU_RAPPORT_FINAL.md` : 9 bots connectés sur 11). Je n'ai accès ni au VPS ni à la production.

Légende :
- ✅ **Terminé et testé** : tests automatisés verts **et** validation réelle connue.
- 🟡 **Terminé, pas assez testé** : code complet, tests automatisés verts, aucune validation sur Discord.
- 🟠 **Partiel** : une partie du périmètre accepté manque.
- ⚪ **Non développé.**
- 🔒 **Bloqué / dépend de l'OWNER.**

## 1. Campagne de tests (état final simulé, 11/12)

| Vérification | Résultat |
|---|---|
| Tests du bot (unitaires et intégration, SQLite + PostgreSQL réel local) | **2044/2044** ✅ |
| Tests du site (Vitest) | **407/407** (63 fichiers) ✅ |
| TypeScript (`tsc --noEmit`) | OK ✅ |
| ESLint | 0 erreur ✅ |
| Build du site (Vite/Nitro) | OK ✅ |
| Smoke tests du bot | 5 220 exécutions, **0 anomalie** ✅ |
| Audit des commandes (208 définitions, 11 bots) | 0 manquante, 0 doublon, 0 sans propriétaire ✅ |
| Audit des réponses d'interaction | 0 interaction sans réponse ✅ |
| CI GitHub | #269, #270, #271 : 8/8 ; #272 : 4/4 (CI de base seule, la branche ne vise pas `main`) ✅ |

Couverture par thème (fichiers de test du bot, approximatif) :

| Thème | Fichiers / tests | Ce qui reste invérifiable sans Discord |
|---|---|---|
| Permissions et hiérarchie | 55 / ~233 | Rangs réels des rôles, permissions natives accordées aux bots |
| Quotas et bypass OWNER | 8 / ~33 | — |
| Palier 0 | 2 / ~20 | Délai réel du journal d'audit Discord pour retrouver l'auteur |
| Modération | 35 / ~175 | Effet réel des bans, timeouts et quarantaines |
| Vocal | 42 / ~245 | Déconnexions, déplacements, salon de chat vocal, mode détection |
| Économie | 27 / ~159 | — (logique testée sur base réelle locale) |
| Événements et récompenses | 10 / ~94 | Onglet Événements Discord, attribution du rôle de vainqueur |
| Inter-bots (relais, baux, logs) | 21 / ~126 | 11 processus réels simultanés |
| Reprise après redémarrage | 7 / ~32 | Redémarrage PM2 réel |
| Erreurs Discord | 6 / ~39, plus le smoke | Limites de débit réelles |
| Séparation entre serveurs | 32 fichiers contenant des cas « autre serveur » | MZ reste désactivé (non testable en réel) |
| Sécurité API et console | 9 fichiers du site (accès OWNER testé par mutation sur toutes les fonctions serveur) | Configuration Render réelle |

**Échecs :** aucun. Un premier passage de la suite a échoué parce que la base PostgreSQL locale de test s'était arrêtée (environnement, pas le code). Après redémarrage de la base, tout passe.

## 2. État des lieux par élément

| # | Élément | État | Constat |
|---|---|---|---|
| 1 | **11 profils de bots** | 🟡 / 🔒 | Code et catalogue complets (208 commandes réparties, audit vert). Réel : 9/11 connectés au 05/12 (PRIME déconnecté, jeton EVENT refusé), non revérifié depuis. Invest + : 🔒 décision produit (B-22). SOCIAL, ARCADE, DISPATCH : périmètre minimal accepté. |
| 2 | Fonctionnalités principales | ✅ pour ce qui est en `main` depuis le 05/12 · 🟡 pour #269 et #272 | Nouveautés jamais vues sur Discord : factures, faillite, `/event` complet, `/pv` détection, co-hôtes, rôles perso v2, familles `/dog` et `/menotte`, correctifs vocaux et de hiérarchie. |
| 3 | Commandes Discord | 🟡 | 208 définitions, enregistrement individuel (jamais en bloc) testé. Les nouvelles commandes n'apparaîtront qu'après déploiement. |
| 4 | Permissions et hiérarchie | 🟡 | Table centrale complétée (décision 168), palier 0, WHITELIST, garde des rôles accordés. Reste la matrice des capacités du §13 (documentation, pas du code). |
| 5 | Communications inter-bots | 🟡 | Baux de domaine, relais IA (146), relais de logs borné : testés. Jamais vus avec 11 processus réels depuis #268. |
| 6 | Économie | 🟡 | LE FISC complet (registre en ajout seul, factures, faillite). Invest + 🔒. |
| 7 | Vocal | 🟡 | `/pv`, `=accessall`, actions de masse, anti-move, mute natif : audités et corrigés (167, 168). Recette `docs/recettes/vocal-prive-roles-perso-familles.md` à faire. |
| 8 | Sécurité et modération | 🟡 (✅ pour l'existant du 05/12) | GUARD, automod, anti-raid, anti-nuke, quarantaine, palier 0. Historique Git sans aucun secret réel (2 063 commits, toutes branches, revérifié le 11/12) ; aucune rotation générale (décision du 11/12), procédure ciblée dans `docs/PROCEDURES_FINALISATION_2026-12-11.md` §B. |
| 9 | Site et console | 🟡 | Accès OWNER vérifié par mutation (151), build OK. Déploiement Render automatique non constaté d'ici. |
| 10 | Bases de données | 🟡 / 🔒 | SQLite : migrations additives au démarrage, testées. PostgreSQL partagé : 7 migrations, privilèges minimaux. Supabase : RLS partout (lu le 10/12). **Migration `202612100001_bot_ai_memory_audit.sql` non appliquée** et identifiant Supabase absent du VPS : 🔒. |
| 11 | Sauvegardes | 🟠 / 🔒 | Sauvegarde avant `/maj` vérifiée dans le code. Destination distante (rclone) et clé de chiffrement non configurées : la sauvegarde reste locale. **Aucune restauration réelle testée.** |
| 12 | VPS et PM2 | 🔒 | Scripts présents (`/maj`, retour arrière par bot, verrou, `pm2-logrotate`). Rien de vérifiable d'ici : runbook §2 à exécuter par l'OWNER. |
| 13 | Monitoring et alertes | 🟠 / 🔒 | Rapport de santé à codes fixes, `/status` : testés. Webhook d'alerte non configuré : la surveillance planifiée ne démarre pas. |

## 3. Avancement estimé

**Méthode.** Chaque élément est noté sur trois axes, puis pondéré :

| Axe | Poids | Contenu |
|---|---|---|
| Développement (D) | 50 % | Périmètre accepté codé |
| Tests automatisés (A) | 25 % | Couverture verte |
| Validation réelle (R) | 25 % | Constatée sur Discord ou en production |

Les valeurs de R reposent sur le dernier relevé connu (05/12) et restent des **estimations** : aucune n'est vérifiée par moi.

| Élément | D | A | R | Score |
|---|---:|---:|---:|---:|
| Profils | 0,85 | 1 | 0,4 | 0,78 |
| Fonctionnalités | 0,9 | 1 | 0,3 | 0,78 |
| Commandes | 1 | 1 | 0,5 | 0,88 |
| Hiérarchie | 0,95 | 1 | 0,2 | 0,78 |
| Inter-bots | 0,9 | 0,9 | 0,3 | 0,75 |
| Économie | 1 | 1 | 0,3 | 0,83 |
| Vocal | 1 | 1 | 0,3 | 0,83 |
| Sécurité et modération | 1 | 1 | 0,5 | 0,88 |
| Site et console | 1 | 1 | 0,5 | 0,88 |
| Bases de données | 0,9 | 1 | 0,5 | 0,83 |
| Sauvegardes | 0,8 | 0,8 | 0,2 | 0,65 |
| VPS et PM2 | 0,9 | 0,6 | 0,2 | 0,65 |
| Monitoring | 0,9 | 0,9 | 0,2 | 0,73 |
| **Moyenne** | **0,93** | **0,94** | **0,32** | **≈ 78 %** |

Lecture : le **développement est quasiment fini (≈ 93 %)** et les **tests automatisés sont solides (≈ 94 %)**. **La validation réelle (≈ 32 %) est le vrai reste à faire.** Elle ne peut pas avancer sans serveur de test ni accès de l'OWNER.

## 4. PR et ordre de fusion (vérifié en direct le 11/12)

| PR | Base | Contenu | CI | État |
|---|---|---|---|---|
| #270 | `main` | vite 8.4.1, rolldown 1.3.4 (2 fichiers) | 8/8 | Prête, sans conflit |
| #271 | `main` | `bun.lock` régénéré et script de contrôle | 8/8 | **Périmée après #270** (vite 8.4.0 au lieu de 8.4.1) : à régénérer |
| #269 | `main` | Finalisation Q1 à EVENT, décisions 154 à 166 (16 commits, 74 fichiers) | 8/8 | Prête, sans conflit |
| #272 | branche de #269 | Audits vocal et hiérarchie (167 à 169) | 4/4 (base) | Prête ; CodeQL et l'audit de dépendances tourneront une fois qu'elle visera `main` |

Aucun doublon : chaque PR touche des fichiers distincts, et #272 ne contient que ses propres commits par-dessus #269. La simulation main + #270 + `bun.lock` + #269 + #272 ne produit aucun conflit et passe toute la campagne. Hors chaîne : Dependabot #256 (recharts 3) et #159 (TypeScript 7) restent 🔒, car ils demandent une migration dédiée.

**Ordre recommandé**, chaque fusion sur accord explicite :

1. Fusionner #270.
2. Régénérer `bun.lock` sur #271 (je le fais dès que #270 est fusionnée), attendre la CI, puis fusionner #271.
3. Fusionner #269.
4. Changer la base de #272 vers `main` (sans supprimer la branche de #269), attendre la CI complète (8 contrôles), puis fusionner #272.

## 5. Décisions vocales (11/12, décision 169)

**Registre commun /pv et `=accessall` : refusé.** Les deux systèmes restent strictement indépendants. Conséquences :
- `=accessall annuler` ne retire que les accès que `=accessall` a posés. Il conserve tout accès donné à **un autre** membre et tout changement posé après coup (blocage, refus).
- Un `=access` (ou une demande acceptée) redonné **à l'identique** à un membre déjà ouvert par `=accessall` est indiscernable. L'annulation le retire. Le propriétaire doit le redonner après l'annulation.
- /pv n'en est pas affecté : ses demandes, co-hôtes, blocages et échéances vivent dans ses propres tables, que `=accessall` ne lit ni n'écrit.
- Garanties testées : `pv-accessall-separation.test.js` (aucune référence croisée de code ou de table, jamais @everyone) et `voice-accessall-undo.test.js` (conséquence figée par un test).

**Administrateurs Discord en mode détection** : comportement décrit ci-dessous, **modifié le 11/12 sur accord de l'OWNER (décision 170)** : la permission native Administrator n'est plus déconnectée, l'exemption est journalisée.
- **Fonctionnement.** En mode détection, @everyone peut se connecter et le bot déconnecte toute personne non autorisée. L'OWNER configuré et le propriétaire du serveur passent toujours. Ensuite, un refus individuel de « Se connecter » posé sur un membre l'emporte, **même s'il est administrateur Discord**. Sans refus individuel, un administrateur est autorisé. Les boutons du bot (« Bloquer » d'une demande, blocage par panneau) refusent de viser un administrateur : ce refus ne peut donc venir que d'une modification manuelle des permissions du salon.
- **Risques.**
  1. *Incohérence selon le mode.* En salle d'attente, Discord laisse entrer l'administrateur malgré le refus. En détection, le bot le sort.
  2. *Boucle.* À chaque retour, l'administrateur est déconnecté de nouveau. Les demandes sont limitées par l'anti-spam, pas les déconnexions.
  3. *Refus oublié.* Un refus manuel ancien peut viser un membre du staff devenu administrateur, sans que personne s'en souvienne.
- **Recommandation.** Aligner sur Discord en traitant l'administrateur comme le propriétaire du serveur (toujours autorisé en détection). Le changement est petit et testable, mais il modifie une règle : il attend votre accord.

**Palier 0 en mode détection (décision 171, 11/12)** : un membre au palier 0 n'est jamais déconnecté par la détection. Il ne reçoit aucune permission ni aucun accès en plus, et ne peut pas décider de la vocale. L'exemption est journalisée seulement quand elle change le résultat. Tests : `bot/private-voice-access.test.js`.

## 6. Plan de finalisation

| Priorité | Lot | Qui | Contenu |
|---|---|---|---|
| **P0** | A. Fusions | OWNER (accord) puis moi | Ordre du §4. Aucun bug bloquant connu dans le code. |
| **P0** | B. Sécurité de production | OWNER | Aucune rotation générale (décision du 11/12) : uniquement un secret ciblé si justifié ; migration et retour arrière pour les clés de chiffrement (procédure §B). Identifiant Supabase sur le VPS. Application de la migration `bot_ai_memory_audit` (par `/maj`). |
| **P1** | C. Serveur de test (§35) et recettes | OWNER crée l'application et le serveur ; moi : procédures et corrections | Les 3 recettes de `docs/recettes/`, plus les vérifications par bot et la console. Seul moyen de passer du 🟡 au ✅. |
| **P1** | D. Déploiement | OWNER (`/maj lancer`) puis moi (contrôle) | Vérification : 11 bots en ligne, version = `main`, migration appliquée, Render à jour, compte à rebours `/pndevent` démarré. |
| **P2** | E. Fiabilité et cohérence | Moi, avec accès OWNER pour le VPS | Corrections issues de C. Matrice des capacités du §13 (documentation). Test réel de restauration d'une sauvegarde. Webhook d'alerte et destination de sauvegarde (OWNER). |
| **P3** | Reporté | — | Invest + (décision produit), recharts 3 et TypeScript 7, vagues suivantes de familles de commandes (`/bl`, `/tipeu`, `/muteall`, `/wet`), fonctions secondaires de SOCIAL, ARCADE et DISPATCH, nettoyage des branches (liste prête). |

**Point au 11/12 (soir)** : A fait (#269 à #272 fusionnées). C : PRIME validé sur Discord (D, C, H) ; le reste des recettes est suspendu par l'OWNER. E : aucun bug trouvé. Voir `docs/FWU_RAPPORT_AVANT_PRODUCTION_2026-12-11.md`.

**Missions restantes : 5 (A à E).** Ordre exact :
- **1.** A — fusions.
- **2.** C — serveur de test et recettes.
- **3.** E — corrections issues de la recette.
- **4.** B — sécurité de production.
- **5.** D — déploiement par `/maj lancer` et contrôle.
- **6.** E — restauration de sauvegarde et alertes.
- **7.** P3 et nettoyage des branches, sur validation.
