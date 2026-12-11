# Audit de finalisation et préparation au déploiement (10 décembre 2026)

**Mission :** « FWU — mission globale de finalisation, audit et préparation au déploiement ».
**Base auditée :** `main` = `b87a2de` (fusion de #265). Branche de travail : `claude/zealous-knuth-i0c39p` (PR #269).
**Ce document complète** `docs/FWU_AUDIT_2026-12-10.md` (mission 01, sur `6fa1091`) et `docs/AUDIT_COMPLET_FWU_2026-12-09.md` (PR #267). Il ne les remplace pas.

**Aucune action de production.** Rien n'a été fait sur le VPS, Render, Supabase en écriture, les applications Discord ou les secrets, et aucune PR n'a été fusionnée.
Ce qui n'est pas vérifiable depuis cette session est marqué comme tel : l'état réel du VPS, des bots en ligne, de Render, de Lovable et des sauvegardes. Un test simulé ne prouve pas le fonctionnement réel sur Discord : chaque fonctionnalité Discord a sa recette staging (`docs/recettes/`).

---

## 1. Synthèse

| Sujet | État | Action recommandée |
|---|---|---|
| `main` (b87a2de) | CI verte 8/8 | Référence |
| PR #269 (14 commits) | CI verte 8/8 à chaque commit, mergeable. Contient **une copie identique** du changement de #270 (`d759983`) | Fusionner **#270 d'abord**, puis #269, avec l'accord OWNER. Recette staging avant `/maj lancer` |
| PR #270 (vite 8.4.1, rolldown 1.3.4) | CI verte 8/8, 2 fichiers, sans conflit | **Prête.** À fusionner sur accord OWNER |
| PR #271 (nouvelle, `bun.lock`) | Régénérée depuis `package-lock.json` : 0 écart sur 81 dépendances directes (64 avant) | À fusionner sur accord OWNER ; régénérer après #270 |
| PR fermées non fusionnées (23) | Toutes remplacées ou intégrées autrement, voir §2 | Garder fermées |
| Branches sans PR (8) | 1 seule porte du contenu absent de `main` : `agents-superviseur-observateur` | Attendre une décision OWNER (§2.3) |
| Dependabot ouvertes | #256 (recharts 3) et #159 (TypeScript 7) | Attendre (migration dédiée / typescript-eslint) |
| Tests | Bot **2021/2021** (2007 avant cet audit), Vitest 407/407, tsc, lint, smoke 0, audit des commandes : voir §8 | — |

## 2. Audit des PR et branches (§3)

L'historique Git complet a été récupéré (`git fetch --unshallow`), puis chaque branche a été comparée à `main` par `git cherry`. `git cherry` repère un commit dont le contenu est déjà présent, même sous un autre identifiant. Pour les commits qu'il ne reconnaît pas, le code équivalent a été cherché dans `main`.

### 2.1 PR citées par l'OWNER

| PR | Objectif | État | Dans `main` ? | Recommandation |
|---|---|---|---|---|
| #242 | Hotfix « mute vocal » | Fermée non fusionnée | Oui : tête ancêtre de `main` (intégrée via #264 puis #268) | Fermée, rien à faire |
| #243 | Plan maître et backlog (4 commits de documentation) | Fermée non fusionnée | Non, mais remplacée : `docs/FWU_BACKLOG.md`, `FWU_MASTER_PLAN.md` et `FWU_EXECUTION_ROADMAP.md` sont plus récents. `docs/FWU_MASTER_BACKLOG.md` n'existe pas dans `main` | Garder fermée |
| #244 | Vérification d'environnement (P0-13) | Fermée non fusionnée | Oui (ancêtre de `main`) | Fermée |
| #245 | Registre d'état (P1-01) | Fermée non fusionnée | Oui (`src/lib/fleet-registry.ts`) | Fermée |
| #246 | Score de sécurité (P1-06) | Fermée non fusionnée | Oui (`bot/security-score.js`) | Fermée |
| #263 | Cache des paliers, aperçu de ban | Fermée | Remplacée : `main` a le chargeur plus récent `loadRoleTiersDetailed`. Les 2 commits restants se compensent (aller-retour sur `package-lock`) | Fermée |
| #264 | Intégration de #242 et #263 dans #268 | Fermée (brouillon) | Oui, 0 commit hors `main` | Fermée |
| #265 | Instructions Copilot | **Fusionnée** | — | — |
| #267 | Audit documentaire | **Fusionnée** | — | — |
| #268 | Lot de finalisation (46 commits) | **Fusionnée** (66d238d) | — | — |
| #269 | Q1, Q4, Q6, Q7, FISC, EVENT | Ouverte, brouillon | Voir §3 | Corriger rien de bloquant ; fusion sur accord |
| #270 | vite 8.4.1, rolldown 1.3.4 | Ouverte | Voir §4 | Prête |

### 2.2 Autres PR fermées non fusionnées

| PR | Sujet | Contenu dans `main` | Preuve |
|---|---|---|---|
| #4 | discord.js, voix | Remplacé (mêmes versions) | Commentaire de fermeture, `package.json` |
| #5 | Paliers indépendants du nom des rôles | Intégré (0 commit hors `main`) | `git cherry` |
| #27 | Hiérarchie fail-closed | Équivalent présent | `bot/hierarchy-guard.js`, `bot/blacklist.js`, tests dédiés |
| #28 | Bail de domaine illisible : refus | Équivalent présent | `bot/bot-runtime.js` et son test |
| #29 | Audit npm quotidien et Dependabot | Équivalent présent | `.github/workflows/dependency-audit.yml`, `.github/dependabot.yml` |
| #30 | Audit Oracle en lecture seule | Équivalent plus complet | `deploy/oracle/security-audit.sh`, `harden-host.sh` |
| #31 | Vite et Zod | Dépassé | `main` est en vite 8.4.0 et zod 4.6.7 |
| #32 | Clé de chiffrement des webhooks | Équivalent présent | `bot/webhooks-crypto.js` et son test |
| #75, #121, #123 | Conflits DOG, `=dogfix` | Équivalent présent (commit `9a86dd0`) | `bot/dog-conflict.test.js`, `=dogfix` |
| #109, #127, #130 | Assistant d'aide IA | Remplacé par #131 (fusionnée) | `bot/help-assistant.js`, `bot/pnd-knowledge-policy.js` |
| #114 | jsdom 31 | Dépassé | `package.json` déjà en `^31.0.1` |
| #134 | Accusé de réception du bouton de maintenance | Équivalent présent | `deferUpdate` dans `bot/routers/interaction-router.js` |
| #106–#118, #139–#162, #254–#262 | Dependabot | Branches supprimées ; remplacées par des montées groupées, ou par #270 pour vite | — |

### 2.3 Branches sans PR

| Branche | Constat | Recommandation |
|---|---|---|
| `main` | Référence | — |
| `audit/fwu-complet-2026-12-09` | 0 commit hors `main` | Peut être supprimée (sur accord) |
| `claude/console-sync`, `claude/epic-curie-dg0bud`, `claude/festive-ramanujan-rn1dzs` | 0 commit hors `main` | Peuvent être supprimées (sur accord) |
| `fix-update-env` | 1 commit, contenu déjà dans `main` (`git cherry` : 0 non appliqué) | Peut être supprimée |
| `pnd-v5` | Ancienne base V5 (229 commits, 17/11), antérieure à l'historique actuel | **Garder** : c'est une archive d'historique, ne pas fusionner |
| `agents-superviseur-observateur` | 1 commit (25/11) : processus `agents/` séparé (Superviseur, Observateur, Avocat du diable), absent de `main`. `main` a choisi une autre architecture : les agents CORE en lecture seule tournent dans le processus FWU (`bot/core-agents.js`, règle AGENTS.md) | **Attendre une décision OWNER** : abandon probable (doublon des agents CORE), ne rien fusionner |

Aucune branche n'a été supprimée.

## 3. PR #269, revue changement par changement (§4)

Chaque commit a été relu seul. Tous ont été suivis d'une CI 8/8 verte. Les suppressions SQL ajoutées n'existent que dans les tests. Les migrations sont toutes **additives et idempotentes** : `CREATE TABLE IF NOT EXISTS`, ou `ALTER TABLE … ADD COLUMN` après vérification de la colonne. Elles ne touchent **aucune migration Supabase** et s'appliquent seules au démarrage du bot, sans effacer de donnée.

| Commit | Changement | Décision | Tests (dont cas négatifs) | Risque / reste |
|---|---|---|---|---|
| a4da8df | **Q1** : SYS+ perd la configuration GUARD et l'approbation des déplacements de masse | 154 | Refus SYS+ et autorisation OWNER testés | SYS+ reste spécialisé, sans pouvoir élargi |
| c31431c | **Q4** : `/pv` mode détection (déconnexion des non-autorisés), co-hôtes, accès 1 h, révocation, historique, anti-spam | 155 | 4 fichiers de tests : refus des non-autorisés, co-hôte sans pouvoir propriétaire, expiration | Recette staging `vocal-prive-roles-perso-familles.md`. Le mode par défaut reste « attente » |
| 6d8662d | **Q6** : rôles perso (modèles, palette avec aperçu, GIF, durée, suppression) | 156 | 3 fichiers : `%` refusé, aucune permission sur le rôle, expiration | Le GIF et l'icône dépendent du niveau de boost du serveur |
| 216e7a1 | **Q7** : familles `/dog` et `/menotte` | 157 | Parité préfixe/slash et routage | Autres familles par vagues (décision 157) |
| e066c72, e9a9314, f622d04 | Documentation : propositions FISC/EVENT, revue Dependabot, recettes | — | — | — |
| d759983 | vite 8.4.1 et rolldown 1.3.4 | 158 | Build et CI | **Identique à #270** : fusionner #270 d'abord, puis ce commit n'a plus d'effet |
| 29bffeb | **FISC lot 1** : factures et journal | 159 | 13 tests, plus 4 ajoutés par cet audit | §5 |
| fa40b50 | **FISC lot 2** : faillite et compensation optionnelle | 161 | 10 tests, plus 1 ajouté | §5 |
| 5d815cd, 13aa506, 4bfd4bc | **EVENT lots 1 à 3** | 162–164 | 26 tests, plus 5 ajoutés | §6 |

**Problème trouvé et corrigé** (commit de cet audit) : le retrait du rôle de vainqueur pouvait échouer sur Discord sans rien signaler. Si le rôle avait été supprimé du serveur, il était retenté indéfiniment. Désormais :
- un refus de Discord émet le code fixe `event_error` et le retrait est retenté ;
- un rôle supprimé est considéré comme retiré ;
- une erreur réseau n'est **pas** prise pour une suppression.

## 4. PR #270 (§5)

- **Diff :** `package.json` (vite `8.4.0` devient `8.4.1` ; override `rolldown` `1.2.1` devient `1.3.4`) et `package-lock.json`. Rien d'autre.
- **Pourquoi `rolldown` était en 1.2.1 :** l'override date du premier commit (01/11, base Lovable) et n'a jamais suivi vite. vite 8.4.0 demande `~1.3.2` et marchait par chance. vite 8.4.1 demande `~1.3.4` et échoue avec 1.2.1 (`Missing field optimizeModulePreloadRelativePaths`), d'où l'échec de Dependabot #262 (décision 158).
- **Déclarations :** seul le `package.json` racine déclare vite et l'override. `bot/package.json` n'en dépend pas. nitro accepte `rolldown ^1.0.3`.
- **Verrou :** seuls vite, rolldown, ses binaires par plateforme, `@oxc-project/types` et les dépendances internes du binaire wasm changent. Aucune dépendance collatérale.
- **Node 24 :** `engines.node >=24` à la racine et dans `bot/`. La CI tourne en Node 24.
- **Scripts de build :** inchangés (`vite build`).
- **Render et Lovable :** non vérifiables d'ici. Lovable installe avec Bun (§7) : régénérer `bun.lock` après la fusion.
- **Vulnérabilités :** le job « dependency audit » de la CI est vert.
- **CI :** 8/8 verte. Aucun commentaire ni revue.
- **Verdict :** prête, à fusionner sur accord OWNER.

## 5. LE FISC (§8)

L'implémentation suit exactement les décisions 159 et 161. Aucune règle économique n'a été modifiée.

| Cas exigé | Couverture | Fichier |
|---|---|---|
| Deux paiements simultanés, double clic | 8 paiements concurrents, puis un second paiement : jamais plus que le dû | `fisc-invoices.test.js` |
| Paiement partiel, solde insuffisant | Partiel accepté ; insuffisant : rien ne bouge | idem |
| Facture annulée ou refusée | **Ajouté** : impossible à accepter ou à payer, rien n'est débité | idem |
| Facture « expirée » | **Ajouté** : une facture jamais acceptée n'a pas d'échéance, n'est ni recouvrée ni pénalisée. **Aucune règle d'expiration n'a été décidée** : elle reste en attente indéfiniment (point à trancher par l'OWNER, §10) | idem |
| Facture à soi-même, à un bot, double compte | Refusées (score `alt-detect` ≥ 50) | idem |
| Déclenchements simultanés de faillite | **Ajouté** : volontaire, automatique et volontaire au même instant donnent une seule faillite, aucun PND créé, aucun solde négatif | `fisc-bankruptcy.test.js` |
| Compensation désactivée ou activée | Désactivée par défaut, OWNER seul, plafonnée à la caisse | idem |
| Échec de transaction, reprise après erreur | **Ajouté** : panne simulée après le débit. Le débit est annulé, aucun crédit, aucune ligne de journal orpheline, puis la reprise normale réussit | `fisc-invoices.test.js` |
| Redémarrage pendant une opération | **Ajouté** : le recouvrement rejoué à la même heure n'applique la pénalité qu'une fois et ne prélève pas deux fois. Chaque opération est une transaction SQLite (`BEGIN IMMEDIATE`) : un arrêt brutal laisse l'état d'avant | idem |
| Atomicité, cohérence du journal, pas de duplication | Somme des portefeuilles et de la caisse constante dans chaque test ; journal en ajout seul (déclencheur SQLite) | les deux |

## 6. EVENT (§9)

| Cas exigé | Couverture |
|---|---|
| Inscriptions simultanées, membre déjà inscrit | **Ajouté** : 6 inscriptions concurrentes donnent une seule ligne. « Déjà inscrit » est signalé |
| Événement passé ou annulé | **Ajouté** : inscription refusée dès l'heure de début et pour un événement annulé |
| Invitations multiples, équipes incomplètes | Acceptations concurrentes (existant). **Ajouté** : tirage de 5 personnes en équipes de 4 (2 équipes, personne oublié) ; une équipe libre d'un seul membre reste valable |
| Rappel après redémarrage | **Ajouté** : rappels réclamés en base, aucun renvoi. Un rappel 1 h manqué part au redémarrage s'il reste avant le début, jamais après |
| Résultat contesté, confirmé | Existant (24 h, décision du staff) |
| Paiement de récompense, caisse insuffisante, double paiement | Existant, plus **ajouté** : un second passage ne verse rien (500/300/200, caisse à 0) |
| Expiration du rôle | Existant (7 jours) |
| Retrait du rôle impossible sur Discord | **Ajouté et corrigé** (§3) |

Aucun PND n'est créé : les récompenses viennent uniquement de la caisse.

## 7. `bun.lock` (§6)

- **Usage de Bun :** Lovable (`bunfig.toml` du modèle d'origine : `saveTextLockfile`, garde de 24 h, exclusions `@lovable.dev/*`). La CI, le VPS (`fwu-auto-update.sh`) et la documentation utilisent npm. La configuration Render n'est pas dans le dépôt et n'est pas vérifiable.
- **Nécessaire ?** Oui, tant que Lovable installe avec Bun. Le supprimer laisserait Lovable résoudre librement.
- **Divergence constatée :** 64 des 81 dépendances directes du `bun.lock` de `main` différaient de npm. Lovable pouvait donc construire avec d'autres versions que la CI.
- **Préparé :** PR #271 (branche `claude/bun-lock-sync-1765400000`, séparée de Vite).
  - `bun.lock` est migré depuis `package-lock.json` : 0 écart direct, aucun paquet absent, et `bun install --frozen-lockfile` réussit.
  - `scripts/check-bun-lock.py` détecte toute nouvelle divergence.

## 8. Sécurité, hiérarchie, `/pv` et `/access all` (§10, §11)

**Existant vérifié par les tests :**
- `security-invariants.test.js` : 44 attributions de rôles auditées.
- `role-grant-guard.test.js`, `hierarchy-guard.test.js` et `hierarchy-runtime.test.js` : refus en cas d'erreur de recherche hiérarchique.
- `tier0-shield.test.js` : palier 0 intouchable.
- OWNER unique : une seule valeur de `PND_OWNER_DISCORD_ID`, listes multiples refusées.
- `/wl` réservé à l'OWNER.
- SYS+ sans configuration GUARD (décision 154).

**Ajouté :**
- `bot/no-self-role-grant.test.js` : aucun code ne donne un rôle au bot lui-même. Il n'existe donc pas de « rôle de repli », y compris pour le Bot principal ou GUARD remplaçant SUCK ME. La détection a été vérifiée sur des exemples positifs.
- `bot/pv-accessall-separation.test.js` : `/pv` ne lit ni n'écrit l'instantané de `=accessall`, et inversement. `=accessall` ne modifie jamais `@everyone` : il donne seulement des accès individuels aux membres présents. Son annulation ne retire que ce qu'il a donné (mission 07).

**Non vérifiable d'ici :**
- comportement réel avec PostgreSQL indisponible en production (les tests couvrent le refus par défaut du chemin strict) ;
- permissions réelles des 11 applications Discord ;
- version effectivement déployée sur le VPS (risque R5 de la mission 01).

**§11 tronqué :** le message de mission s'arrête au milieu de la liste `/pv`. Les éléments lisibles (salle d'attente, mode détection, déconnexion des non-autorisés, demande et acceptation d'accès) sont tous présents et testés (décision 155). La suite du message est à renvoyer par l'OWNER.

## 9. Ordre recommandé (tout sur accord explicite de l'OWNER)

1. Fusionner #270 (vite).
2. Régénérer `bun.lock` sur #271 (`rm bun.lock && bun install --lockfile-only`, puis `python3 scripts/check-bun-lock.py`) et fusionner.
3. Fusionner #269 (le commit vite y devient sans effet).
4. Recettes staging : `docs/recettes/fisc-event.md` et `vocal-prive-roles-perso-familles.md`, sur un serveur de test, jamais en production.
5. `/maj lancer` (OWNER) : il applique les migrations SQLite additives au démarrage. #269 n'apporte pas de nouvelle migration Supabase.

## 10. Points à trancher par l'OWNER (aucune règle inventée)

1. **Expiration des factures en attente** : aujourd'hui aucune, une facture non acceptée reste en attente indéfiniment, sans coût. Faut-il une expiration (par exemple 7 jours) ?
2. **Accepter une facture pendant sa propre faillite** : aujourd'hui autorisé.
3. **Palmarès de `/saison cloturer`** : le classement EVENT n'y figure pas encore.
4. **Retrait de l'alias `/pndevent`** : date à fixer.
5. **Branche `agents-superviseur-observateur`** : abandon (doublon des agents CORE) ou reprise.
6. **Suppression des branches déjà intégrées** (§2.3) : uniquement sur accord.

---

# Suite : reprise après les réponses de l'OWNER (décision 166)

## 11. Audit de reprise (§38, vérifié en direct sur GitHub)

| Élément | État constaté |
|---|---|
| `main` | `b87a2de`, inchangé, CI verte (16 contrôles) |
| #270 (vite 8.4.1, rolldown 1.3.4) | Ouverte, 1 commit, 2 fichiers, propre, CI 8/8 |
| #271 (`bun.lock`) | Brouillon, 1 commit, 2 fichiers, propre, CI 8/8 |
| #269 | Brouillon, propre, CI 8/8 au commit `9e051aa` ; le titre de la PR est resté celui d'un ancien lot (à mettre à jour) |
| Dependabot #256, #159 | Toujours ouvertes, inchangées |

**Simulation de fusion progressive** (copie jetable, rien n'est poussé) :
1. `main` + #270 : sans conflit.
2. `bun.lock` régénéré par la méthode de #271 (`rm bun.lock && bun install --lockfile-only`) : 0 écart sur 81 dépendances directes.
3. #269 : sans conflit. Son commit vite devient sans effet. Le résultat ne diffère de #269 que par `bun.lock`, donc la CI de #269 couvre l'état final.

**Stratégie recommandée** (aucune fusion sans accord) :
1. Fusionner #270.
2. Mettre à jour #271 avec la commande ci-dessus, vérifier avec `scripts/check-bun-lock.py`, puis fusionner.
3. Mettre #269 à jour depuis `main`, attendre la CI 8/8, puis fusionner.
4. Faire la recette staging.
5. Seulement ensuite, `/maj lancer` sur accord explicite.

Si une étape échoue, on s'arrête : chaque PR se défait seule (`git revert` du commit de fusion).

## 12. Branche `agents-superviseur-observateur` comparée aux agents CORE (décision 5)

| Élément de la branche | Agents CORE (`bot/core-agents.js`) | Verdict |
|---|---|---|
| Programme séparé, « sur sa propre machine », hors des bots | Agents dans le processus FWU, sans token ni service de plus (AGENTS.md) | Refusé : contraire à l'architecture |
| Observateur : lit les messages des salons et garde des extraits anonymisés 7 jours | Agrégats seulement, aucun contenu de message | Refusé sans décision OWNER sur la vie privée |
| Superviseur : publie dans `#agents`, boutons Valider/Refuser/Plus tard pour l'OWNER | Missions à la demande (`/agents`), rapports contrôlés par `reviewDeliverable` | **Idée à reprendre** (§22 : validation humaine) |
| Avocat du diable : relecture critique par IA de chaque proposition | Contrôle déterministe des livrables, sans IA | **Idée à reprendre** (§22 : supervision) |
| Budget de coût IA en dollars, pause à 90 % | Limite de fréquence côté site (`bot-ai-rate-limit.server.ts`), sans budget en jetons | **Idée à reprendre** (§22 : budget de jetons) |
| Ticket GitHub créé à la validation (`AGENTS_GITHUB_TOKEN`) | Aucune action sortante | Refusé : action externe avec secret |
| `privacy.js` (empreinte HMAC, masquage des mentions, liens et secrets) | Les livrables refusent identifiants, liens et secrets au lieu de les masquer | À reprendre seulement si une fonction traite du texte de membres |

Aucun code n'a été repris : sans fonction qui l'utilise, ce serait du code mort. Les trois idées sont inscrites pour la mission « Agents IA et supervision ». La branche passe en liste C du nettoyage, avec une étiquette d'archive avant suppression.

## 13. Branches (décision 6)

Liste exacte : `docs/BRANCHES_NETTOYAGE_2026-12-10.md`.
- A : 78 branches entièrement contenues dans `main`.
- B : 24 branches dont la PR a été fusionnée par « squash ».
- C : 18 branches avec des commits propres remplacés autrement, à archiver par étiquette avant suppression.
- Conservées : `main`, `pnd-v5` et 5 branches de PR ouvertes.

Aucune suppression n'est faite.

## 14. Audit /pv, `/access all` et protection vocale (§11, mission M7, décision 167)

Méthode : lecture du code (`voice-access-requests.js`, `private-voice-access.js`, `voice-commands.js`, `voice-move.js`, `voice-v2.js`, `anti-move.js`, `native-moderation-quota.js`, `hierarchy-guard.js`), puis correction des failles prouvées par un test qui échoue sur l'ancien code. Aucun essai sur Discord : les objets Discord sont simulés, une recette staging reste nécessaire.

### 14.1 Failles corrigées

| # | Faille avérée | Effet avant correction | Correction | Test |
|---|---|---|---|---|
| a | « Bloquer » posait `ViewChannel` autorisé + `Connect` refusé | Une vocale masquée devenait visible au membre bloqué | `Connect` refusé seulement | `voice-pv-audit` « lower member » |
| b | « Bloquer » sans contrôle de hiérarchie | Un propriétaire de vocale ou un co-hôte pouvait bloquer l'OWNER configuré ou un supérieur | `checkTargetHierarchy` fail-closed ; la demande reste en attente, « Refuser » reste possible | `voice-pv-audit` (OWNER, supérieur, co-hôte, lecture impossible) |
| c | En détection, le refus individuel passait avant l'OWNER | Un `Connect` refusé déconnectait l'OWNER configuré et le propriétaire du serveur | OWNER et propriétaire du serveur testés en premier ; le blocage d'un administrateur Discord reste prioritaire (comportement déjà testé, conservé) | `private-voice-access` |
| d | Retirer l'accès d'un membre sans hiérarchie (`=unaccess`, `/voice access revoke`, panneau « retirer », `=pv revoquer`) ; blocage par panneau sans relecture des rangs | Un membre pouvait retirer l'accès d'un supérieur, voire le déconnecter (`=pv revoquer`) | `voiceTargetRefusal` (OWNER intouchable, jamais un supérieur, lecture impossible = refus, membre parti nettoyable) | `voice-pv-audit` |
| e | Fiche de demande sans avatar ni nom | Non conforme au §11 | Avatar en vignette, nom affiché nettoyé (pas de mention ni Markdown) | `voice-pv-audit` |
| f | `=accessall annuler` remplaçait tout membre accordé par son état d'avant | Un blocage posé après `=accessall` était effacé | Un membre modifié après coup garde son état | `voice-accessall-undo` |
| g | Révocation, retrait et blocage par panneau non journalisés | Actions sensibles sans trace | Journal central, identifiants seulement | `voice-pv-audit` |
| h | Transfert d'une vocale temporaire verrouillée | La base repassait en « attente » sans toucher au salon : en détection, la vocale devenait ouverte à tous sans déconnexion ; les co-hôtes de l'ancien propriétaire restaient | Mode conservé au transfert, co-hôtes retirés au changement de propriétaire | `voice-pv-audit` « ownership transfer » |

### 14.2 Points vérifiés conformes (sans modification)

- Séparation /pv et `=accessall` : aucun état partagé (`pv-accessall-separation.test.js`), `=accessall` n'ouvre jamais @everyone.
- Décision : propriétaire de la vocale, co-hôtes et OWNER configuré seulement ; un administrateur du serveur est refusé. Plafond de 5 co-hôtes ; un co-hôte n'en nomme pas.
- Anti-spam : délai de 5 min entre demandes, 24 h après un blocage (base, survit au redémarrage) ; avis de détection limité à un par 2 min (mémoire, perdu au redémarrage, sans risque : les délais en base restent).
- Expiration : demandes expirées après 10 min, balayage périodique ; « Accepter 1 h » et `=access … 1h` retirés par `sweepVoiceAccessExpiries` (base, survit au redémarrage).
- Déverrouillage : demandes en cours annulées, co-hôtes retirés, permissions d'origine restaurées depuis l'instantané.
- Protection native (mute/deafen au clic droit, déplacements, déconnexions) : couverte par `native-moderation-quota` (hiérarchie, quotas, bypass OWNER, palier 0) et anti-move, avec leurs tests existants.
- Toute interaction se termine par une réponse privée, y compris les refus et les erreurs Discord.

### 14.3 Risques restants et décisions à prendre (aucune règle inventée)

1. **Accès redonné après `=accessall`** : si un membre reçoit `=accessall`, puis un `=access` identique, l'annulation le retire (les deux posent les mêmes droits, rien ne les distingue sans un journal commun). Corriger demande un registre des accès individuels partagé entre /pv et `=accessall`, ce qui touche à la séparation stricte : **décision OWNER**.
2. **Blocage d'un administrateur Discord** : refusé par les boutons (Discord passe outre), mais un refus individuel posé à la main sur un administrateur le fait déconnecter en mode détection. Comportement existant et testé, conservé : **à confirmer**.
3. **Recette staging** : tous les comportements ci-dessus restent à vérifier sur un serveur de test (§35) ; aucun test simulé ne prouve le comportement réel de Discord.

## 15. Hiérarchie (§13, mission M8, décision 168)

Balayage automatique : chaque commande slash portant une option « membre » a été comparée à la table centrale `HIERARCHY_TARGETS` (contrôle commun aux commandes slash et préfixe). Pour chaque commande absente de la table, j'ai vérifié s'il s'agit d'une lecture, d'une commande réservée à l'OWNER ou d'une commande avec son propre contrôle.

| Commande | Constat | Suite |
|---|---|---|
| `/rolepanel duree` | Un SYS+ pouvait programmer la suppression du rôle perso d'un supérieur ou de l'OWNER | Ajoutée à la table |
| `/malus stop` | Levée de malus sans hiérarchie (la pose est contrôlée) | Ajoutée à la table |
| `/smash retirer` | Exclusion du jeu d'un supérieur | Ajoutée à la table |
| `=undo` (actions de masse) | Un rang inférieur annulait l'action d'un supérieur ou de l'OWNER et déplaçait ou démutait des membres au-dessus de lui | Rang strictement supérieur à l'auteur exigé ; membres au-dessus ignorés |
| `=pull`, `=swap` | Rangs lus dans le cache | Relus à chaque action |
| `tempban`, `kick`, `ban`, `warn`, `unmute` | `runModerationAction` → `evaluateTargetHierarchy` | Conforme |
| `/rankacces`, `/quota action` | OWNER configuré seul | Conforme |
| `voc …` (vocal temporaire) | `targetRefusal` (rang et palier 0) | Conforme |
| Menus clic droit | Repassent par la commande normale, avec confirmation | Conforme |
| Lectures (`profil`, `balance`, `casier voir`, `sanction`, `warnings`…), jeux, économie entre membres | Pas d'action de staff sur la cible | Hors hiérarchie |

Reste à faire pour le §13 complet : matrice des capacités indépendantes et sa mise à jour dans `docs/FWU_PERMISSIONS_MATRIX.md` (audit plus long, non commencé).
