# FWU ULTIMATE — backlog vérifié

> **Document historique (10/12/2026).** Ne sert plus à ordonnancer le travail : références actuelles `docs/FWU_BACKLOG.md`, `docs/FWU_EXECUTION_ROADMAP.md`, `FWU_SESSION_HANDOFF.md` et `DECISIONS.md` (prioritaire en cas de contradiction). Conservé tel quel pour l'historique.

État relevé le 1 décembre 2026 sur `work/fwu-ultimate-autonomous-2026-11-28`.
Ce document sépare les fonctions présentes dans le dépôt des capacités livrées et validées. Une commande définie ou une page rendue ne prouve pas qu'un parcours complet fonctionne en production.

## Bloquants de livraison

| Priorité | Chantier | État vérifié / preuve | Critère de sortie |
|---|---|---|---|
| P0 | Monobot et surface slash | **Projection locale présente, runtime non intégré.** Six profils historiques ; 190 racines legacy après retrait des 16 alias musicaux redondants. `src/lib/monobot-slash.ts` projette le catalogue en 29 racines valides et construit 762 routes exactes. `bot/bot-runtime.js` enregistre encore selon le profil et `bot/index.js` refuse les interactions dont le propriétaire diffère du profil courant. | Un seul processus et une seule application enregistrent la projection, routent toutes les fonctions sans perte de handlers et conservent chaque contrôle de permissions. Tests de permissions et de parité du catalogue entier. |
| P0 | Preuve d'identité OWNER depuis bot-sync | **Non résolu.** `src/routes/api/public/bot-sync.ts` reçoit `actorId` dans le corps. `BOT_SYNC_SECRET` authentifie un profil, pas la personne déclarée. L'égalité avec `PND_OWNER_DISCORD_ID` ne prouve pas qui a produit le corps. Même limite pour l'identité déclarée dans `ai-memory-clear`. | Mutations OWNER refusées via bot-sync tant qu'elles n'ont pas une preuve d'acteur indépendante (session OAuth ou assertion vérifiable côté serveur) ; tests de falsification et de rejeu. Ne pas s'appuyer sur un ID fourni par le client. |
| P0 | Validation staging | **Non effectuée par ce chantier.** La lecture musicale audible, les permissions de déplacement vocal, les intents et les flux Discord réels nécessitent un serveur de test. `docs/RECETTE_STAGING.md` contient des vérifications manuelles encore en attente. | Exécuter et archiver les scénarios staging sans toucher la production ; chaque échec doit avoir un correctif ou rester explicitement ouvert. |
| P1 | Installateur monobot | **Non livré.** `scripts/package-fwu-bots.py` produit encore cinq packages spécialisés ; l'écosystème garde des paramètres de flotte. | Un seul package maintenu, installation reproductible et retour arrière local préparé ; aucun nouveau token ni déploiement automatique. |

## Fonctionnel partiel

| Domaine | Présent dans le dépôt | Reste à construire ou valider |
|---|---|---|
| Dashboard / Command Center | Routes limitées (`/`, `/configuration`, `/connexion`, `/economie`, `/installation`, `/statut`, `/admin`, `/serveur/:guildId`) ; `/` redirige vers `/console/`. | Les panneaux dédiés Guardian, membres, cartes/jeux, tickets, intelligence, Flow, audit, backup et analyses demandés ne sont pas présents comme interfaces de bout en bout. `/economie` indique lui-même un affichage agrégé ; aucune gestion complète de ledger depuis le dashboard. |
| Guardian | Anti-nuke, mode raid, pièges, scan, panic et alertes de dérive / bot / webhook sont présents à divers degrés. | La dérive de permissions, les bots tiers et les webhooks déclenchent des alertes sans prévention automatique. Vérifier la restauration réellement possible et les permissions par scénario. Source : `docs/V2_PROGRESS.md`, tâche 4. |
| Modération | Sanctions, dossiers, appels et expiration ont des modules et tests dédiés. | Instrumentation logs/configuration incomplète sur une partie des commandes ; vérifier la matrice et les handlers slash consolidés avant de déclarer la parité dashboard/Discord. `docs/V2_COMPLETUDE.md`. |
| Vocal et musique | Salons temporaires, commandes vocales de masse, protections, lecteur YouTube/SoundCloud via outils hôte. | Audio Discord non validé de bout en bout en staging ; SoundCloud/YouTube dépendent des outils installés. Spotify n'est pas une source de lecture. Test des rôles et permissions Move Members à faire. `bot/music/README.md`, `docs/RECETTE_STAGING.md`. |
| Economy | Ledger, verrous/transactions, boutique, jobs, marché et protections ont des chemins testés. | Le dashboard ne gère pas l'économie : `economy-snapshot` reçoit un snapshot ; l'UI annonce une vue uniquement. Étendre objets, investissements et cartes sans créer de seconde source de solde. |
| Social / cartes / jeux | Réputation, niveaux et jeux de base existent ; cartes/pack/échange sont déclarés dans `bot/cards.js`. | Pas d'albums, défis, tournois ni saisons de cartes démontrés ; pas de suite de tests dédiée au handler cartes. Jeux/tournois et historique restent à étendre. |
| Support | Tickets et politiques ont des modules et tests. | Compléter les parcours de catégories/formulaires, attribution, priorité, transcription, notation et statistiques ; vérifier les vues du dashboard. |
| Intelligence | Assistant, mémoire et fonctions IA existent avec quotas et fournisseurs. | Ajouter recherche interne/base de connaissances et outil de synthèse avec contrôles de confidentialité ; fermer la preuve d'identité de suppression mémoire et éprouver indisponibilités fournisseurs. |
| Automation / Flow | `bot/automation-rules.js` utilise une allowlist stricte : 6 déclencheurs, 3 actions. | Aucun constructeur visuel Flow ni séquences conditionnelles complètes. Étendre uniquement une grammaire d'actions autorisées, avec historique, reprise et arrêt d'urgence. |
| Analytics / Predict / Backup | Événements et journaux existent. | Pas de preuve d'un tableau de bord Analytics complet, d'un moteur prédictif opérationnel ni d'un flux Backup avec prévisualisation/intégrité/restauration contrôlée. Les sauvegardes et restaurations réelles sont interdites dans ce chantier. |

## État après le dernier contrôle CI (1 décembre 2026)

- Le commit `961fccd3fb16537be311449b1a3c37ae996559ed` a été publié sur la branche de travail. La PR #138 reste ouverte, en brouillon et non fusionnée.
- La CI de ce commit a signalé un schéma Discord invalide sur cinq racines mélangeant groupes et sous-commandes, une régression dans la finalisation des badges hebdomadaires et l'avis critique `GHSA-ghv9-86vm-4v8m` sur `cross-spawn@7.0.6` dans le lockfile dashboard.
- Correctifs publiés dans le commit `0a3d55f4d7c0eb29178e4d6f47dcea3d7b5dc1a2` : déplacer les feuilles directes des racines mixtes dans `/commandes`, préserver les clés de hiérarchie et de dispatch, et corriger la validation ISO de `weeklyPeriodEnd`.
- La dépendance vulnérable reste à mettre à jour vers `cross-spawn@7.1.0` avec un lockfile généré et son intégrité vérifiée ; l'accès local au registre npm n'a pas abouti. Ne pas déclarer l'audit dashboard propre avant ce correctif et un nouveau workflow.
- Contrôles locaux sans dépendances : aucun des 190 roots slash ne mélange groupe et sous-commande ; projection monobot = 29 roots / 762 routes ; 3 chemins de hiérarchie canoniques validés ; `git diff --check` passe. Les tests weekly/overview n'ont pas démarré : `discord.js` et les dépendances du bot/dashboard ne sont pas installés.

## Vérifications d'ingénierie

- **Commandes et handlers :** comparer chaque commande enregistrée à un dispatcher réel ; conserver la vérification exhaustive pour les routes regroupées du monobot.
- **Journalisation :** la matrice de complétude relève des lacunes de logs typés et de configuration `/setup` ; reprendre la génération après chaque migration de commande.
- **Tests :** les résultats de `docs/V2_PROGRESS.md` sont historiques. Vérification locale actuelle : tests Node ciblés (bannières, thème, alertes LIVE, runtime slash, parité préfixes, routeur monobot et hiérarchie) ; 5 tests de packaging Python ; audit avec 190 définitions uniques, aucune commande sans propriétaire ni collision ; projection monobot avec 29 racines et 762 routes exactes ; génération des commandes à jour. `bot/v4-commands.test.js`, Vitest et la suite complète ne démarrent pas faute de dépendances locales (`bot/node_modules` et `node_modules` absents). La CI GitHub verte concerne le HEAD distant `8666197`, avant ces changements locaux ; elle ne les valide pas.
- **Dépendances :** vérifier l'audit et la chaîne d'installation depuis un environnement disposant du registre ; aucun accès réseau/de registre n'a été utilisé pour installer des dépendances.
- **CI et staging :** relancer tests, typecheck, lint, build, sécurité, packaging et recette uniquement après installation reproductible des dépendances. Aucun changement de production, Discord, secret ou base distante n'est compris.

## Terminé dans ce chantier

- Inventaire central des GIF remplacé par le pack animé monochrome, références des embeds centralisées, anciens originaux conservés : [inventaire graphique](design/FWU_GIF_ASSET_INVENTORY.md) et [aperçu](design/FWU_GIF_PREVIEW.png).
- La synchronisation slash interrompt désormais la mise à jour avant toute suppression/modification si le plan dépasse 100 racines ; tests runtime/parité couvrent l'overflow et l'ordre du garde-fou.
- Les 16 raccourcis slash musicaux ont été retirés comme racines redondantes ; les mêmes contrôles restent dans `/music player`, et les formes préfixées gardent le pont vers ces sous-commandes.
- Une projection monobot déterministe valide la limite Discord, normalise les racines qui mélangeaient sous-commandes/groupes, et fail-close les routes mal formées ; elle n'est pas encore connectée au runtime.
- Stratégie monobot documentée sans la présenter comme implémentée : [décision d'architecture](architecture/DECISION_ARCHITECTURE_MONOBOT.md).
- Les critères d'acceptation restent ouverts jusqu'à preuve runtime et recette : ce backlog ne vaut pas déclaration de livraison.
