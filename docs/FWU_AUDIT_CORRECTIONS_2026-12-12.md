# FWU V2 — audit actualisé et corrections du 12/12/2026

Branche : `claude/focused-rubin-suza87`, partie de `main` = `c9ea9f0` (PR #287). Aucun déploiement,
aucun réglage GitHub ni VPS modifié. PR ouvertes constatées : #256 et #159 (Dependabot, sans rapport).

Statuts : **TERMINÉ** · **PARTIEL** · **EN ATTENTE** · **BLOQUÉ** · **VALIDATION MANUELLE**.
« Terminé » veut dire : code et tests automatiques verts. Tout ce qui dépend de Discord reste à valider en staging.

## 1. Constats de l'audit, revérifiés sur `main`

| # | Constat de l'audit | Vérifié dans le code | Suite |
|---|---|---|---|
| 1 | `/banmot` lit les paliers avec `loadRoleTiers()` sans l'instantané du bouclier | **Confirmé** : `loadRoleTiers(...).catch(() => new Map())`. Base injoignable et cache vide = carte vide, donc un membre palier 0 % pouvait être banni (commande et arrivée) | Corrigé (§2) |
| 2 | Même faiblesse ailleurs | **Confirmé** : `tier0Flags` (`hierarchy-guard.js`), protection de la cible sans instantané. **Trouvé en plus** : le BLR automatique du salon piège et `/raid purge` n'exemptaient pas du tout le palier 0 % | Corrigé (§2) |
| 3 | `/roleadd` et `/removerole` séparés au lieu de `/role` | **Déjà résolu** (décision 173) : famille `/role add · remove · list · history · all · temp … · access …` dans `bot/command-families.js` ; les anciennes racines sont retirées à l'enregistrement (`families.retired`), les préfixes `=addrole`/`=removerole` restent | Rien à refaire (§3) |
| 4 | `main` non protégée | **Confirmé, et pire que prévu** : le ruleset actif « fwu » (id 28619106) a une condition `include: []`, il ne s'applique à **aucune** branche (`GET rules/branches/main` = vide). Le ruleset du script n'a jamais été appliqué | Instructions (§4) |

## 2. Palier 0 % pendant une panne PostgreSQL — TERMINÉ (VALIDATION MANUELLE en staging)

- `bot/tier0-shield.js` : nouvelle `tier0ExplicitDetailed()` qui dit d'où vient la carte : `db`, `cache`,
  `snapshot` (instantané SQLite existant), `unconfigured` (aucune base : aucune association ne peut exister)
  ou `none` (base configurée, injoignable, sans cache ni instantané). `tier0Explicit()` est inchangé pour ses appelants.
  Le système palier 0 n'est pas réécrit.
- `bot/banword.js` : `banwordTiers()` réutilise cette lecture. Sur `none` : **aucune sanction** — l'aperçu et la
  confirmation renvoient un refus lisible ; à l'arrivée, rien n'est fait et le code fixe `banword_join_unverified`
  est signalé (ajouté à la liste blanche de `src/lib/bot-status.ts`). L'OWNER est exclu avant toute lecture.
- `bot/hierarchy-guard.js` : la cible est protégée par l'instantané quand la lecture stricte échoue.
- `bot/guard/raid-protection.js` (salon piège) et `bot/guard/raid-commands.js` (`/raid purge`) : palier 0 % exempté.
- Autres lecteurs de `loadRoleTiers` examinés : `staff-freeze-gate.js` (reconnaissance du staff pour le gel :
  sans base, un staff reconnu seulement par palier n'est pas gelé — pas une sanction contre un protégé, laissé tel quel,
  à arbitrer), `install-check.js` et `quota-board.js` (affichage seulement).

Tests ajoutés (`bot/banword.test.js`, `bot/guard/raid-protection.test.js`) : base disponible ; panne avec cache ;
panne avec instantané SQLite ; panne sans instantané (aucune sanction) ; aucune base configurée ; reconnexion
(la base refait foi, un palier 0 retiré quitte l'instantané) ; OWNER, palier 0 %, membre normal ; piège sans BLR
pour un palier 0 % (test rouge sans le correctif, vert avec).

**Recette staging** : couper la base centrale du bot de test, `/banmot ajouter` avec un texte présent dans le nom
d'un membre palier 0 % → il doit apparaître dans « protégés » (instantané) ; vider l'instantané
(`DELETE FROM tier0_role_snapshot`) → l'aperçu doit refuser ; faire entrer un compte au nom interdit →
aucune sanction et `banword_join_unverified` dans `/sysp diagnostic bots`.

## 3. Rôles `/role` — TERMINÉ (code) · VALIDATION MANUELLE

Organisation réelle : `/role add|remove` (rôles décoratifs, `role-grant-guard.js`), `/role list`, `/role history`,
`/role all` (rankall), `/role temp add|remove|list`, `/role access add|remove|list` (OWNER) ; `/rank` et `/unrank`
restent à part pour les rangs (décisions 178 et 179). Les droits sont revérifiés par les handlers historiques
(inchangés). Amélioration du jour : `/aide commande:role add` (et toute commande) affiche la fiche détaillée.
À valider sur Discord : que les anciennes racines `/roleadd`, `/removerole`, `/rolelist`, `/rolehistory`
ont bien disparu de la liste du bot après le prochain enregistrement.

## 4. Protection de `main` — BLOQUÉ (droit administrateur GitHub requis)

Vérification en lecture seule : `bash scripts/protect-main-ruleset.sh --check` (ajouté ; ne modifie rien).
Résultat du 12/12 : « Règles appliquées à main : aucune ».

À faire par l'OWNER, compte administrateur du dépôt :

1. **Protection légère** (décision 120, compatible Lovable) : `bash scripts/protect-main-ruleset.sh` → interdit
   suppression et force-push de `main`. Puis `--check` doit répondre OK.
2. Corriger ou supprimer le ruleset « fwu » (id 28619106) : ajouter `refs/heads/main` (ou `~DEFAULT_BRANCH`) à
   `include`, ou le supprimer puisqu'il double le précédent (Settings → Rules → Rulesets).
3. **Protection stricte** (PR obligatoire, CI « Bot tests (Node 24 + PostgreSQL 16) » et « Dashboard tests, types,
   lint and build », conversations résolues) : `bash scripts/protect-main-ruleset.sh --strict`. **Décision produit** :
   elle bloque les envois directs de Lovable sur `main` (raison de la décision 120). À trancher par l'OWNER avant usage.

## 5. Matrice des permissions — PARTIEL

La matrice de référence reste `docs/FWU_PERMISSIONS_MATRIX.md` (10/12). Écarts revus aujourd'hui :
- corrigé : palier 0 % non exempté du salon piège et de `/raid purge` (§2) ;
- confirmé conforme : `/banmot` et `/pnd-add` OWNER seul (`isBanwordOwner`, `parsePndOwnerId`), BLR manuel soumis
  à la garde de hiérarchie globale (`blr poser`/`blr lever` dans `hierarchy-guard.js`), WHITELIST sans aucun
  passe-droit dans les gardes lues ;
- à arbitrer (non modifié, pas de changement « pour uniformiser ») : l'exemption du salon piège accorde un passe-droit
  à WHITELIST (`isTrapExempt`) — c'est une exemption de piège, pas un droit d'action ; à confirmer par l'OWNER.

## 6. Serveur central de logs — PARTIEL · VALIDATION MANUELLE

Existant (`docs/LOGS_V2.md`) : file relayée persistante, pertes comptées par raison, source conservée.
Rien reconstruit. Recette réelle des bots (à faire avec le serveur de logs de test) :
1. Pour chaque bot en ligne, une action journalisée (ex. `/warn add` sur un compte de test) → arrivée dans le bon
   salon, serveur source affiché, aucune donnée privée d'un autre serveur.
2. Arrêter le bot porteur de `/logs` 2 min, refaire une action, le relancer → le journal arrive une seule fois
   (pas de doublon) et `/sysp diagnostic bots` ne montre pas de perte.
3. Un membre sans rôle staff ne voit aucun salon du serveur central.

## 7. Sauvegardes — code TERMINÉ · BLOQUÉ (VPS)

`scripts/installation/fwu-sauvegarde.sh` couvre : copie SQLite en ligne, `pg_dump`, verrou, contrôle d'espace,
restauration d'essai (`PRAGMA integrity_check`, `pg_restore --list`), SHA-256, chiffrement AES-256 (clé OWNER),
copie rclone, rotation 3 j locale / 14 j distante, état lu par `/sysp diagnostic bots` et alerte de la surveillance
(échec ou plus de 36 h). Test de restauration de bout en bout : `scripts/test_backup_restore.py`.
Manque, côté VPS (OWNER) : destination rclone, clé `~/fwu-data/.sauvegarde-cle`, cron, webhook d'alerte, et un
**exercice de restauration réel** sur une base jetable (`docs/SAUVEGARDES.md` §Restaurer). Le `.env` n'est pas
sauvegardé (secrets) : sa copie chiffrée hors VPS est une décision OWNER.

## 8. Nouveautés

| Élément | Statut | Détail |
|---|---|---|
| C. Centre d'aide | **TERMINÉ** (code) | `/aide` est déjà la fiche personnelle filtrée par droits. Ajout : option `commande` (`role add`, `/role temp add`, `roleadd`…) → description, accès, sous-commandes ou options, exemple ; une commande non visible reçoit un refus neutre ; famille (`/role`) → seulement ses sous-commandes visibles. Embeds bornés. |
| A. Rapport hebdomadaire OWNER | **EN ATTENTE** | Proposition : MP hebdomadaire à l'OWNER assemblé depuis ce qui existe déjà (instantané de surveillance, `sauvegarde-status.json`, compteurs de sanctions 7 j, codes d'événements). Demande une tâche planifiée de plus dans `index.js` : lot séparé. |
| B. Historique central des actions | **EN ATTENTE** | Les données existent (`config_changes`, sanctions, audit SYS+, journaux relayés). Proposition : une vue console filtrable (auteur, action, bot, serveur, cible, date, résultat, motif) sur ces tables, sans nouveau journal. Lot séparé. |

## 9. Contrôles exécutés (12/12, dans ce conteneur)

| Commande | Résultat |
|---|---|
| `npm --prefix bot test` | 2131 tests, 2089 réussis, 0 échec (le reste : ignorés faute de PostgreSQL local) |
| `npm --prefix bot run audit:commands` / `audit:replies` | verts ; `PND_COMMAND_SURFACE_AUDIT.md` inchangé |
| `npm --prefix bot run smoke` | 0 constat |
| `npx vitest run` | 67 fichiers, 426 tests réussis |
| `npx tsc --noEmit` | OK |
| `npx eslint` (fichiers modifiés) | OK |

Non exécuté : `scripts/verify-all.sh` complet, tests PostgreSQL (pas de base locale), toute recette Discord.

## 10. Risques encore présents

- `main` sans aucune protection effective (§4).
- Sauvegardes probablement encore locales seulement, jamais restaurées en réel (§7).
- Gel du staff : un staff reconnu seulement par palier échappe au gel pendant une panne de base (§2).
- Tout ce qui précède n'est vérifié qu'en tests automatiques : aucune recette Discord n'a été faite.
