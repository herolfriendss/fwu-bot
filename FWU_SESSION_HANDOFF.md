# FWU — passation de session

## Finalisation (10/12/2026, suite) : suivi unique `docs/FWU_FINALIZATION_TRACKER.md`

`/maj lancer` est complet : sauvegarde vérifiée, migrations Supabase sûres (147), santé de la flotte (148), rapport VPS/Render (149), tâches planifiées (153). Sécurité commune aux six bots et `/wl` réservé à l'OWNER (150), contrôle d'accès du site (151), RLS (152). CI 8/8 verte. Avant le premier `/maj lancer`, deux interventions : fusionner la PR #268 dans `main` (accord OWNER), et déposer la chaîne de connexion Supabase dans `/home/opc/fwu-data/.supabase-db-url` (mode 600).

## Audit de finalisation (10/12/2026, décision 165)

Rapport : `docs/FWU_AUDIT_FINALISATION_2026-12-10.md`. État par chantier : `docs/FWU_FINALIZATION_TRACKER.md`.
- Ordre recommandé, **tout sur accord OWNER** : #270 (vite), puis #271 (`bun.lock`, à régénérer après #270), puis #269, puis recettes staging, puis `/maj lancer`.
- #269 contient une copie identique du commit de #270 : aucun conflit, mais fusionner #270 d'abord.
- Les six questions ont été tranchées par l'OWNER et appliquées (décision 166) : expiration des factures à 7 jours, pas d'acceptation pendant une faillite, palmarès EVENT distinct, `/pndevent` retiré 30 jours après la mise en service réelle, abandon documenté de `agents-superviseur-observateur`, liste de nettoyage des branches (`docs/BRANCHES_NETTOYAGE_2026-12-10.md`, **aucune suppression sans validation finale**).
- Audit /pv et protection vocale (§11, décision 167) : 8 failles corrigées (blocage qui rendait visible une vocale masquée, blocage et retrait d'accès sans hiérarchie, OWNER déconnecté par un refus individuel, transfert qui ouvrait une vocale en détection, annulation `=accessall` qui effaçait un blocage ultérieur, fiche de demande, journal). Branche `claude/pv-voice-audit-1765411200`, PR en brouillon basée sur `claude/zealous-knuth-i0c39p`. Deux points attendent l'OWNER (rapport §14.3).
- Audit hiérarchie (§13, décision 168) : `/rolepanel duree`, `/malus stop`, `/smash retirer` ajoutés à la table centrale ; `=undo` de masse limité à l'auteur ou à un rang supérieur. Même PR #272. Reste du §13 : matrice des capacités (rapport §15).
- État global et plan de finalisation (11/12) : `docs/FWU_ETAT_GLOBAL_2026-12-11.md`. Campagne complète verte sur l'état fusionné simulé ; avancement estimé ≈ 78 % (le reste est surtout la validation réelle). Décision 169 appliquée.
- Cahier des charges §11 à §38 reçu en entier : l'ordre des missions et leur journal sont dans `docs/FWU_MISSIONS_PLAN.md`. Prochaine étape : fusion progressive #270 → #271 → #269, **sur accord OWNER**.

## Session du 10/12/2026 — mission 01 (audit), branche `claude/zealous-knuth-i0c39p`

**Reprendre ici.** `main` = `6fa1091` (inchangé depuis le 07/12). Aucun code applicatif modifié, aucune action en production.

- Rapport : `docs/FWU_AUDIT_2026-12-10.md` (complète l'audit statique de la PR #267).
- Livrables du programme : `docs/FWU_BACKLOG.md`, `docs/FWU_EXECUTION_ROADMAP.md` (mission 02 détaillée), `docs/FWU_BOT_FLEET_MATRIX.md`, `docs/FWU_PERMISSIONS_MATRIX.md`, `docs/FWU_COMMANDS_CATALOG.md`, `docs/FWU_TEST_STRATEGY.md`, `docs/FWU_OPERATIONS_RUNBOOK.md` ; repris de #243 : `docs/FWU_MASTER_PLAN.md`, `docs/FWU_SECURITY_TARGET.md`, `docs/FWU_AGENT_ARCHITECTURE.md`, `docs/FWU_SAAS_ARCHITECTURE.md`.
- Tests exécutés sur `main` (Node 24.24, PostgreSQL 16 local) : bot 1823/1823, 0 ignoré ; smoke 0 anomalie ; Vitest 372/372 ; tsc et ESLint sans erreur.
- CI de #263 et #264 rouge : cause réelle = `loadRoleTiersStrict` ignore un pool initialisé hors variables d'environnement (correctif d'une ligne vérifié en essai, non poussé).
- P0 confirmés dans le code : annulation automatique d'un mute légitime au clic droit (`no_access`), pas de hiérarchie auteur ↔ cible au clic droit, Tier 0 non protégé si PostgreSQL est indisponible au démarrage.
- `/access all` est déjà correct dans `main` (accès individuels) : si la production se comporte autrement, vérifier la version déployée.

**Questions ouvertes à l'OWNER**

1. SYS+ : retirer la config GUARD, les webhooks et l'approbation des déplacements de masse, et passer à des capacités individuelles (rétrocompatible par défaut) ? Cela revient sur la décision du 03/12 qui place SYS+ au-dessus d'ADMIN+.
2. Dérogations : faire évoluer AUTHORITY (qui les porte déjà) plutôt que de les déplacer vers DISPATCH ?
3. Fermer la PR #243 (ses documents utiles sont repris ici) et la PR #242 (intégrée à #264) ?

**Mission 02 (même jour, consigne OWNER : tout le programme en autonomie, sans production ni fusion).**
- #264 (qui contient #242 et #263) fusionnée dans la branche de travail (merge, sans réécriture).
- Décision 130 : CI de #264 réparée (`loadRoleTiersStrict` reconnaît un pool ouvert). Décision 128 : SYS+/ADMIN+ configurés sans palier ne sont plus démutés au clic droit. Décision 129 : instantané SQLite du palier 0 utilisé si PostgreSQL est injoignable au démarrage.
- Nouveaux tests : `bot/native-staff-unmapped.test.js`, `bot/tier0-snapshot.test.js`. Vérifié : bot 1858/1858 (PostgreSQL 16), Vitest 372, tsc, ESLint, smoke, audits ; archive `bot-oracle.zip` régénérée et inspectée.
- Recette staging à faire (non exécutée) : SYS+ sans palier mute un membre → conservé ; membre avec permission native seule → démuté ; démarrage du bot PostgreSQL coupé → palier 0 toujours protégé.

- Décision 131 : capacités SYS+ retirables par l'OWNER (`/sysp config capacites`), rien de retiré par défaut ; refus appliqué aux commandes slash et préfixées. Test `bot/sysplus-capabilities.test.js`. Bot 1866/1866.
- Reste ouvert (question OWNER 1) : retirer à SYS+ la configuration GUARD et l'approbation des déplacements de masse.

- Mission 03 faite (décision 132) : `/authority demander urgence:` et signaux d'anomalie dans les fiches OWNER ; test `bot/authority-signals.test.js`. Bot 1871/1871.

- Mission 04 : préflight de #244 intégré (refus vérifiés). Mission 07 : `=accessall annuler` ciblé (décision 133). Correction d'audit : `/pv` a déjà une demande d'accès en mode salle d'attente.
- Mission 06 (partie 1) : `/play <texte>` propose les résultats en boutons quand le premier n'est pas évident (décision 134, `PND_MUSIC_PLAY_PICK=off` pour revenir).
- Mission 06 (partie 2) : favoris via `/playlist ajouter [nom]`, `voir`, `retirer` (décision 135). Correction d'audit : playlists perso et erreurs explicites existaient déjà. Mission 06 close côté code ; radio inchangée.
- Mission 08 : bouton « Image » du panneau rôle perso (fichier vérifié sur ses octets, 256 Ko, 64–2048 px, CDN Discord seulement, aperçu ; décision 136).
- Mission 10 : écran « Quotas de modération » sur `/statut` (comptes par serveur, sans identifiant ; décision 137). Ordre de déploiement conseillé : site puis bot (le bot se replie seul sinon).
- Mission 05 : écart 205/202 expliqué (3 commandes communes), `/aide-publier` (accès extrait dans `help-publish-policy.js`) et `/tagserveur` testés → 202/202 commandes testées ; matrice régénérée.
- Mission 04 : #245 (registre d'état 6 niveaux) fusionnée et affichée sur `/statut` (décision 138). #246 (score de sécurité dans `/sysp diagnostic acl`) intégrée (décision 139).
- Dépendances : 7 mises à jour Dependabot appliquées (dont plugin-react 6) ; vite 8.4.1 écartée (build cassé), recharts 3 et TypeScript 7 à traiter à part.
- Contrat du rapport de statut bot → site testé côté site (décision 140) ; anciens suivis marqués historiques (B-29).
- Console : écran « Sanctions » sur `/statut` (comptes par action, décision 141). Correction d'audit : AUTHORITY avait déjà son écran dans `/console/` (miroir + décisions OWNER).
- Mission 09 : simulateur de permissions `/quota simuler` (décision 142 ; staging : réenregistrer `/quota`, simuler un staff à quota épuisé et une cible au-dessus).
- Mission 04, B-12 : `bot/index.js` découpé sans changement de comportement, 3078 → 1249 lignes, en 7 modules `bot/routers/` (décision 143). Même ordre des 66 écouteurs Discord qu'avant, démarrage hors ligne identique à chaque étape. Staging : démarrer le bot de test, vérifier `/aide`, une commande préfixée, un bouton du panneau et le message de démarrage.
- Correctif B-12 : 35 clés courtes mal réécrites par l'outil d'extraction (`ctx.recordcord`, `ctx.settingsings`) rétablies ; test qui refuse tout `ctx.X` non fourni.
- Mission 04, B-13 : contrat bot-sync testé (décision 144). Réparé côté site : `/guildguard`, `/verify`, `/automation` et `/live` ne pouvaient pas enregistrer leurs réglages depuis leur bot dédié (403). Déployer le site suffit ; à relire avant fusion.
- B-13 : relais vers le Logs Hub testé de bout en bout (décision 145). Mission 04 close, sauf la question 9.
- Question 9 (décision 146) : FWU PRIME relaie les quatre actions IA de SUCK ME quand celui-ci n'est pas en service, GUARD quand ni SUCK ME ni FWU PRIME ne le sont ; état lu par le site, retour automatique, effacement de mémoire avec preuve et journal obligatoires en relais. Staging : couper SUCK ME, traduire par drapeau et `/ia oublier` depuis FWU PRIME ; le relancer et vérifier le refus du relais ; vérifier les lignes de `bot_ai_memory_audit`.
- Bot 1918/1918, Vitest 403/403, tsc, ESLint, build et smoke propres sur le dernier commit.

**Questions ouvertes à l'OWNER (mises à jour)**
1. ~~SYS+ et GUARD~~ : tranché par l'OWNER le 10/12, fait (décision 154).
2. ~~Dérogations~~ : tranché de façon réversible, AUTHORITY garde le moteur (décision 132).
3. ~~Fermer les PR intégrées~~ : fait (#242, #243, #244, #263, #264 fermées, renvoi vers #268).
4. ~~`/pv` mode détection~~ : tranché par l'OWNER le 10/12, fait (décision 155). À valider sur le serveur staging : `/voice private mode detection`, arrivée d'un non autorisé, Accepter 1 h, `/voice private revoquer`.
5. Vérifications VPS (runbook §2) : version déployée, PM2, sauvegardes.
6. ~~Rôles perso~~ : tranché par l'OWNER le 10/12, fait (décision 156). Expiration par date (7, 30, 90 jours), pas par inactivité. À valider sur le staging, dont l'affichage d'une icône GIF.
7. ~~Familles de commandes~~ : tranché par l'OWNER le 10/12. Première vague faite (`/dog`, `/menotte`, décision 157) ; les suivantes (`/bl`, `/tipeu`, `/muteall`, `/wet`) par vagues. Prend effet sur Discord au prochain démarrage de SUCK ME (déploiement avec accord OWNER).
8. ~~LE FISC et EVENT~~ : tranché par l'OWNER le 10/12 (décision 159). LE FISC fait : `/facture` et journal (lot 1), `/faillite` (lot 2, décision 161 ; compensation par la caisse désactivée, activable par l'OWNER seul). EVENT lot 1 fait (décision 162 : `/event` unique, calendrier, événements programmés, rappels). Équipes faites (décision 163, `/equipe`), puis résultats, classement saisonnier et récompenses (décision 164). Tout LE FISC et EVENT est codé ; reste la recette staging `docs/recettes/fisc-event.md`. Le bot doit avoir « Gérer les rôles » au-dessus du rôle de vainqueur. Le bot doit avoir « Gérer les événements » pour l'onglet Événements (permission non sensible, à accorder par l'OWNER). À valider sur le staging : `/facture emettre`, boutons, `/facture payer`, recouvrement à l'échéance, `/faillite declarer` et confirmation, refus des mises pendant la faillite.
9. ~~Relais IA de SUCK ME~~ : accordé par l'OWNER sous conditions strictes, fait (décision 146). Avant mise en service : appliquer la migration `202612100001_bot_ai_memory_audit.sql` (accord OWNER), puis déployer le site, puis le bot.

**Prochaine étape.** Missions de fond restantes (06 musique, 08 rôles perso, 10 console, 09/11–17) : chacune mérite sa propre session ; la 06 est close côté code (validation staging : `/play` ambigu, `/playlist ajouter/voir/retirer`) ; 08 faite pour la partie image (staging : serveur boosté niveau 2, envoyer PNG valide, GIF, fichier > 256 Ko) ; 10 entamée (écran quotas) ; staging : bot principal avec base partagée → section remplie sur `/statut` en moins de 30 s.

Dernière synchronisation : 05/12/2026, après la fusion de la PR #224.
Dépôt : `herolfriendss/fwu-bot` · branche de référence : `main`
Dernier HEAD vérifié : `d0a7628efe27236abb86a684dc02496e6aecd0cc`
Suivi central : `FWU_V3_V4_MASTER_TRACKER.md` · décisions : `DECISIONS.md` (jusqu’à la n° 126).

## Session du 05/12 après-midi (branche `claude/fwu-pg-roles-logs-v2`, empilée sur la PR #225)

- PR #225 : CI 8/8 verte, mergeable « clean », diff documentaire conforme ; non fusionnée (consigne OWNER).
- Base `main` revérifiée : bot 1734/1734, smoke, audits, Vitest 370, tsc, eslint, Python 23.
- Phase 3 faite côté code (décision 107) : `bot/shared/privileges.js`, `bot/scripts/pg-privileges.mjs`,
  `deploy/oracle/install-profile-db-roles.sh`, tests `bot/shared/privileges.test.js` (9).
- Musique (capture OWNER, décision 108) : `bot/music/music-resolver.js`, `scripts/installation/fwu-auto-update.sh`.
- Ajouts OWNER du 05/12 : `/wl` (109), radio 24/7 `/radio playlist` (110), preuves WET en fichier (111), alerte d'abus des outils 6+ (112).
- LOGS V2 (113) et sorties de sanction (114) fusionnés (#227, #228). TypeScript 7 (#159) testé : bloqué par typescript-eslint.
- **Rapport final : `FWU_RAPPORT_FINAL.md`** (matrice des 11 applications, livré, bloqué et pourquoi, essais Discord).
- Audit point par point de la mission : `docs/AUDIT_MISSION_2026-12-05.md` (manques classés : SECURITY SCORE, factures/faillites, équipes/résultats EVENT, planificateur de sanctions, réservations/groupes vocaux, console modifiable, Invest +).

## État des dernières PR fusionnées

Les PR #214 à #224 sont fusionnées dans `main`.

| PR | Résultat |
|---|---|
| #214 | Identité graphique des 11 bots, logos et import idempotent des emojis |
| #215 | Correction du conflit DOG et intégration des tests Python à `verify-all.sh` |
| #216 | Quotas configurables pour les outils 6+ via le moteur existant |
| #217 | Pause du budget de connexions Discord visible dans la console |
| #218 | 264 emojis et thème de réponses centralisé |
| #219 | Correction du « réfléchit… » infini avec filtre d'interactions et watchdog finalisé |
| #220 | Matrice de complétude des 11 bots, archivage des documents obsolètes et revue technique |
| #221 | HELP CENTER : questions privées à l’assistant et option de salon en lecture seule |
| #222 | Test de restauration de bout en bout SQLite/PostgreSQL ; procédure corrigée |
| #223 | GROWTH SCOUT : fiche d’annuaire préparée et validée par l’OWNER, aucune publication ni prospection automatique |
| #224 | Passe qualité : les 54 commandes jusque-là non testées répondent correctement |

## Dernière validation automatisée connue

La PR #224 rapporte, après démarrage de PostgreSQL local, le succès de `scripts/verify-all.sh` :
- Bot : 1734/1734 tests.
- Smoke tests, audits des commandes et des réponses : réussis, 0 constat.
- Vitest : 370/370.
- TypeScript : réussi.
- ESLint : réussi.
- Python : 23 tests.

Le premier lancement avait échoué uniquement parce que PostgreSQL local était arrêté ; le lancement complet après redémarrage a réussi. Les résultats sont ceux de la CI et de la session de travail de la PR, pas une exécution actuelle dans l’environnement de cette passation.

## Priorités encore ouvertes

Les dernières informations consolidées sont dans `FWU_V3_V4_MASTER_TRACKER.md`. Les principales validations OWNER recensées sont :

1. **PostgreSQL GUARD / LE FISC** : valider la matrice de privilèges et les scripts SQL, créer les rôles/credentials dédiés hors dépôt, puis configurer les variables privées sur le VPS. Ne pas appliquer de modification en production sans validation explicite.
2. **EVENT** : installer l’application sur le serveur Discord principal via le parcours officiel d’invitation/consentement.
3. **LOGS V2** : créer l’application Discord du bot installateur dédié. Le serveur de logs existant doit être conservé ; ne pas créer un second serveur.
4. **Quotas 6+** : définir les valeurs basses souhaitées avec `/quota action`. Aucune limite numérique n’est imposée par le code.
5. **Secrets** : planifier la rotation des secrets qui ont été exposés dans l’historique, sans jamais demander, afficher ou committer leurs valeurs.
6. **Dependabot** (B-30) : #262 remplacée par vite 8.4.1 + rolldown 1.3.4 (décision 158) ; #256 recharts 3 = lot de migration dédié ; #159 TypeScript 7 bloquée par `typescript-eslint`. `bun.lock` conservé : Lovable installe avec Bun (`bunfig.toml`, décision 160) ; régénéré depuis `package-lock.json` dans la PR #271 (décision 165).
7. **Recette staging** des décisions 155, 156 et 157 : `docs/recettes/vocal-prive-roles-perso-familles.md` (dont la limite de confidentialité du mode détection `/pv`).

## Recette réelle encore nécessaire

- Sur Discord, tester le bouton « Poser une question » du HELP CENTER et le mode `lecture_seule` de `/aide-publier`.
- Sur Discord, vérifier le correctif de l’interaction bloquée dans le serveur de logs après `/maj`.
- Tester GROWTH SCOUT : brouillon, validation OWNER et règles des annuaires. La soumission reste manuelle par l’OWNER.
- Vérifier les états runtime actuels des 11 applications ; ne pas déduire « opérationnel » du seul fait qu’un profil existe dans le catalogue.
- Exécuter un cycle de sauvegarde/restauration dans l’environnement de production uniquement selon la procédure documentée et avec fenêtre/validation appropriée.

## Règles de reprise

- Lire `AGENTS.md`, `DECISIONS.md` et `FWU_V3_V4_MASTER_TRACKER.md` avant tout nouveau chantier.
- Les 11 profils sont définis dans `src/lib/bot-profiles.ts`. Un profil enregistré, une application créée, une application installée sur un serveur, une Gateway connectée et un service opérationnel sont cinq états distincts.
- Travailler une tâche à la fois, sur une branche dédiée, avec changements atomiques et PR.
- Ne pas réécrire l’historique Git, ne pas pousser directement sur `main`, ne pas inclure de secrets.
- Ne pas toucher au VPS, à Supabase de production, aux permissions Discord, aux invitations d’applications ni aux secrets sans la validation OWNER requise.
- Exécuter les tests ciblés puis `scripts/verify-all.sh` lorsque l’environnement PostgreSQL de test est disponible.
- Ne fusionner qu’après CI verte et vérification du diff ; ne pas fusionner automatiquement la PR #159.

