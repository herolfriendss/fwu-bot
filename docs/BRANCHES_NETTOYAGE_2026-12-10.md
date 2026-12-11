# Nettoyage des branches Git : liste préparée (10 décembre 2026)

**Statut : préparé, rien n'est supprimé.** Décision OWNER 166 : aucune suppression sans validation finale.
Méthode, branche par branche, sur l'historique complet (`git fetch --unshallow`) :

- `git rev-list origin/main..branche` : commits absents de `main` ;
- `git cherry origin/main branche` : commits dont le contenu n'est pas déjà dans `main` ;
- PR ouvertes : aucune branche listée n'est la tête ni la base d'une PR ouverte (vérifié en direct sur GitHub) ;
- branches fusionnées par « squash » : la pointe de la branche est exactement la tête de la PR au moment de la fusion, donc aucun commit n'a été poussé après ;
- branches fermées sans fusion : part des lignes ajoutées que l'on retrouve dans `main`, et constat de fermeture.

**Conservées** : `main` ; `pnd-v5` (archive historique) ; les 5 branches de PR ouvertes (`claude/zealous-knuth-i0c39p` #269, `claude/vite-8.4.1-rolldown-1.3.4` #270, `claude/bun-lock-sync-1765400000` #271, `dependabot/npm_and_yarn/recharts-3.11.3` #256, `dependabot/npm_and_yarn/typescript-7.0.2` #159).

**Trouvé pendant la vérification** : `fix/trust-score-advisory-only` portait 3 commits poussés après la fusion de #125 et jamais intégrés (motif obligatoire pour une sanction de capacité). Ils ont été repris dans #269 (décision 166) ; la branche passe donc en liste A une fois #269 fusionnée.


## Liste A : contenu entièrement dans `main` (78 branches), suppression simple

| Branche | Commits hors `main` | PR |
|---|---|---|
| `audit/complete-fwu-2026-12-09` | 0 (aucun) | #267 |
| `audit/fwu-complet-2026-12-09` | 0 (aucun) | aucune |
| `claude/audit-securite` | 0 (aucun) | #235 |
| `claude/console-sync` | 0 (aucun) | aucune |
| `claude/durcissement-vps` | 0 (aucun) | #236 |
| `claude/emojis-packs` | 0 (aucun) | #231 |
| `claude/epic-curie-dg0bud` | 0 (aucun) | aucune |
| `claude/festive-ramanujan-rn1dzs` | 0 (aucun) | aucune |
| `claude/fwu-finalisation-2026-12-03` | 0 (aucun) | #150 |
| `claude/fwu-pg-roles-logs-v2` | 0 (aucun) | #226 |
| `claude/fwu-v2-audit-session-budget` | 0 (aucun) | #76 |
| `claude/fwu-v2-authority-commands` | 0 (aucun) | #88 |
| `claude/fwu-v2-authority-console` | 0 (aucun) | #90 |
| `claude/fwu-v2-authority-core` | 0 (aucun) | #87 |
| `claude/fwu-v2-authority-quota` | 0 (aucun) | #89 |
| `claude/fwu-v2-command-docs` | 0 (aucun) | #93 |
| `claude/fwu-v2-core-audit` | 0 (aucun) | #85 |
| `claude/fwu-v2-core-permissions` | 0 (aucun) | #86 |
| `claude/fwu-v2-core-queue` | 0 (aucun) | #83 |
| `claude/fwu-v2-extension-plan` | 0 (aucun) | #94 |
| `claude/fwu-v2-fleet-watch` | 0 (aucun) | #77 |
| `claude/fwu-v2-help-bots` | 0 (aucun) | #95 |
| `claude/fwu-v2-personal-role-panel` | 0 (aucun) | #92 |
| `claude/fwu-v2-specs` | 0 (aucun) | #84 |
| `claude/fwu-v2-staff-cases` | 0 (aucun) | #79 |
| `claude/fwu-v2-staff-center` | 0 (aucun) | #78 |
| `claude/fwu-v2-staff-command` | 0 (aucun) | #82 |
| `claude/fwu-v2-staff-missions` | 0 (aucun) | #80 |
| `claude/fwu-v2-staff-training` | 0 (aucun) | #81 |
| `claude/fwu-v2-ui-card` | 0 (aucun) | #91 |
| `claude/hotfix-mute-vocal` | 0 (aucun) | #242 |
| `claude/invest-sur-investplus` | 0 (aucun) | #234 |
| `claude/keen-planck-imynhs` | 0 (aucun) | #151, #152, #153, #163, #164, #165, #166, #167, #168, #169, #170, #171, #172, #173, #174, #175, #176, #177, #178, #179, #180, #181, #182, #183, #184, #185, #186, #187, #188, #189, #190, #191, #192, #193, #194, #195, #196, #197, #198, #199, #200, #201, #202, #203, #204, #205, #206, #207, #208, #209, #210, #211, #212, #213, #214, #215, #216, #217, #218, #219, #220, #221, #222, #223, #224, #247, #248, #249, #250, #251, #252, #253 |
| `claude/logs-v2-installer` | 0 (aucun) | #227 |
| `claude/moins-emojis` | 0 (aucun) | #232 |
| `claude/musique-youtube-bloque` | 0 (aucun) | #230 |
| `claude/p0-13-verify-env` | 0 (aucun) | #244 |
| `claude/p1-01-registre-etat` | 0 (aucun) | #245 |
| `claude/p1-06-security-score` | 0 (aucun) | #246 |
| `claude/project-thread-95s22y` | 0 (aucun) | #34 |
| `claude/project-thread-cs5rop` | 0 (aucun) | #33 |
| `claude/rapport-final` | 0 (aucun) | #229 |
| `claude/secrets-protection` | 0 (aucun) | #237 |
| `claude/site-synchro-categories` | 0 (aucun) | #233 |
| `claude/sorties-sanctions` | 0 (aucun) | #228 |
| `dashboard-sauvegarde-par-section` | 0 (aucun) | #2 |
| `docs-remise-en-ordre` | 0 (aucun) | #6 |
| `docs/sync-11-app-ecosystem-2026-12-05` | 0 (aucun) | #225 |
| `eclaireur-propositions` | 0 (aucun) | #8 |
| `eclaireur-sysplus` | 0 (aucun) | #10 |
| `eclaireur-sysplus-lot1` | 0 (aucun) | #15 |
| `eclaireur-sysplus-lot2` | 0 (aucun) | #19 |
| `eclaireur-sysplus-lot3` | 0 (aucun) | #21 |
| `fix-dog-state-cache` | 0 (aucun) | #24 |
| `fwu-investplus-scripts` | 0 (aucun) | #23 |
| `fwu-quotas-prefixes` | 0 (aucun) | #7 |
| `invest-plus` | 0 (aucun) | #16 |
| `maintenance-sante-bots` | 0 (aucun) | #3 |
| `nouveautes-animation` | 0 (aucun) | #12 |
| `nouveautes-instantane-activite` | 0 (aucun) | #13 |
| `nouveautes-jeux` | 0 (aucun) | #18 |
| `nouveautes-outils-staff` | 0 (aucun) | #20 |
| `nouveautes-statut-riche` | 0 (aucun) | #22 |
| `resolve/pr242-with-main` | 0 (aucun) | #264 |
| `securite-paliers-roles` | 0 (aucun) | #5 |
| `securite-roles-paliers` | 0 (aucun) | #9 |
| `setup-sans-brouillon` | 0 (aucun) | #1 |
| `setup/copilot-cloud-agent` | 0 (aucun) | #265 |
| `site-activite` | 0 (aucun) | #14 |
| `site-nouveautes` | 0 (aucun) | #11 |
| `vocaux-temporaires-v2` | 0 (aucun) | #17 |
| `work/fwu-ultimate-autonomous-2026-11-28` | 0 (aucun) | #138 |
| `claude/project-thread-6m32ro` | 1 (tous déjà présents) | #74 |
| `dog-laisse-nom-noir` | 1 (tous déjà présents) | #238 |
| `fix-update-env` | 1 (tous déjà présents) | aucune |
| `tag-blr-tipeu` | 1 (tous déjà présents) | #241 |
| `wakeup-complet-pv-hierarchie` | 1 (tous déjà présents) | #240 |
| `wakeup-intensite` | 1 (tous déjà présents) | #239 |

## Liste B : PR fusionnée par « squash » (24 branches), suppression simple

Le contenu est dans `main` par le commit de fusion.

| Branche | PR fusionnée | Remarque |
|---|---|---|
| `ci/dependency-audit-dependabot` | #101 | Pointe = tête de la PR fusionnée |
| `claude/fwu-finalization-c4alv9` | #128, #132, #135, #136, #137 | Seuls des commits de fusion de `main` après la dernière PR : aucune ligne propre |
| `claude/project-thread-k9309o` | #35, #36, #37, #38, #39, #40, #41, #42, #43, #44, #45, #46, #47, #48, #49, #50, #51, #52, #53, #54, #55, #56, #57, #58, #59, #60, #61, #62, #63, #64, #65, #66, #67, #68, #69, #70, #71, #72, #73 | Pointe = tête de la PR fusionnée |
| `codex/fwu-hardening-2026-11-26` | #25 | Pointe = tête de la PR fusionnée |
| `feat/ai-command-help-main-final` | #131 | Pointe = tête de la PR fusionnée |
| `feat/global-maintenance-mode` | #104 | 94/104 lignes ; le reste a été déplacé de `bot/index.js` vers `bot/routers/interaction-router.js` (décision 143) |
| `feat/global-maintenance-panel-buttons` | #124 | Pointe = tête de la PR fusionnée |
| `feat/help-troubleshooting-tutorial` | #120 | Pointe = tête de la PR fusionnée |
| `feat/interactive-help-tutorials` | #105 | 94/115 lignes ; le reste a été réécrit dans `help-panel.js` (`tutorialControls`, préfixe paramétrable) |
| `feat/reliable-community-digests` | #97 | Pointe = tête de la PR fusionnée |
| `feat/staff-response-templates` | #129 | Pointe = tête de la PR fusionnée |
| `fix/authority-atomic-decisions` | #96 | Pointe = tête de la PR fusionnée |
| `fix/auto-update-8am-paris` | #119 | Pointe = tête de la PR fusionnée |
| `fix/console-owner-logout` | #149 | Pointe = tête de la PR fusionnée |
| `fix/dave-voice-and-discord-api-compat` | #103 | Pointe = tête de la PR fusionnée |
| `fix/dog-conflict-main-after-maintenance` | #122 | Pointe = tête de la PR fusionnée |
| `fix/domain-lease-fail-closed` | #100 | Pointe = tête de la PR fusionnée |
| `fix/hierarchy-absent-target-guard` | #98 | Pointe = tête de la PR fusionnée |
| `fix/isolate-production-db-from-tests` | #26 | Pointe = tête de la PR fusionnée |
| `fix/knowledge-owner-policy` | #133 | Pointe = tête de la PR fusionnée |
| `fix/member-profile-privacy` | #126 | Pointe = tête de la PR fusionnée |
| `fix/trust-score-advisory-only` | #125 | 3 commits manquants **repris dans #269** |
| `fix/webhook-encryption-key` | #99 | Pointe = tête de la PR fusionnée |
| `ops/oracle-read-only-security-audit` | #102 | Pointe = tête de la PR fusionnée |

## Liste C : commits propres, remplacés autrement (18 branches), étiquette d'archive puis suppression

Pour ne perdre aucun commit, chaque branche reçoit d'abord une étiquette `archive/<branche>` qui garde ses commits accessibles. Les lignes « présentes » mesurent la part du contenu ajouté retrouvée telle quelle dans `main` ; quand la part est faible, l'équivalent existe sous une autre forme (voir le rapport d'audit, §2.2).

| Branche | PR | Lignes présentes dans `main` | Raison |
|---|---|---|---|
| `agents-superviseur-observateur` | aucune | 177/1070 | Abandon validé (décision 166) : doublon des agents CORE, architecture refusée |
| `claude/fwu-master-plan-2026-12-06` | #243 | 190/346 | Documents remplacés par `docs/FWU_BACKLOG.md` et le plan maître |
| `dependabot/npm_and_yarn/jsdom-31.0.1` | #114 | 58/64 | jsdom déjà en ^31.0.1 |
| `feat/ai-command-help-assistant` | #109 | 201/211 | Assistant d'aide intégré par #131 |
| `feat/ai-command-help-main-2026-11-28` | #127 | 200/212 | Assistant d'aide intégré par #131 |
| `feat/ai-help-current-main` | #130 | 200/210 | Assistant d'aide intégré par #131 |
| `fix/dog-conflict-main-2026-11-28` | #121 | 183/190 | Correctif DOG intégré (commit 9a86dd0) |
| `fix/dog-conflict-port-main` | #123 | 179/191 | Correctif DOG intégré (commit 9a86dd0) |
| `fix/dog-conflit-dogfix` | #75 | 179/192 | Correctif DOG intégré (commit 9a86dd0) |
| `fix/maintenance-button-ack` | #134 | 2/4 | `deferUpdate` déjà dans le routeur (#134) |
| `fix/tier-cache-ban-preview` | #263 | 0/0 | Remplacée par `loadRoleTiersDetailed` (#263) |
| `fix/webhook-crypto-key-2026-11-26` | #32 | 12/20 | `bot/webhooks-crypto.js` (#32) |
| `maintenance-discordjs-voix` | #4 | 151/154 | Mêmes versions déjà dans `main` (#4) |
| `reliability/domain-lease-fail-closed-2026-11-26` | #28 | 7/19 | Refus du bail illisible dans `bot/bot-runtime.js` (#28) |
| `security/dependency-audit-2026-11-26` | #29 | 10/10 | Intégré autrement (rapport §2.2) |
| `security/hierarchy-fail-closed-2026-11-26` | #27 | 10/50 | `bot/hierarchy-guard.js`, implémentation différente et testée (#27) |
| `security/patch-vite-zod-2026-11-26` | #31 | 11/13 | Versions dépassées (#31) |
| `security/vps-read-only-audit-2026-11-26` | #30 | 115/115 | Intégré autrement (rapport §2.2) |

## Commandes prévues (à n'exécuter qu'après validation de l'OWNER)

```bash
# Liste C : garder les commits sous une étiquette, puis supprimer la branche
git tag archive/<branche> origin/<branche> && git push origin archive/<branche>
git push origin --delete <branche>
# Listes A et B
git push origin --delete <branche>
```

Avant d'exécuter, relancer la vérification : une branche peut avoir reçu des commits ou une PR entre-temps.
