# FWU — backlog priorisé

Référence unique des priorités à partir du 10/12/2026. Remplace pour l'ordonnancement `docs/FWU_ULTIMATE_BACKLOG.md` et le backlog de la PR #243 (non fusionnée) ; ceux-ci restent consultables pour l'historique.

Priorités : **P0** sécurité cassée en usage réel · **P1** risque élevé ou bloquant · **P2** fiabilité / exploitation · **P3** produit.
Complexité : S < ½ j · M 1–2 j · L 3–5 j · XL > 5 j (jours agent).
🔒 = décision ou action OWNER requise.

## Mission 02 — Sécurité fondamentale

✅ = fait le 10/12 sur `claude/zealous-knuth-i0c39p` (PR #268), décisions 128–130, suite bot 1858/1858.

| ID | Élément | Prio | Cx | Dépend de | Preuve / fichier |
|---|---|---|---|---|---|
| B-01 ✅ | Corriger `loadRoleTiersStrict` (base initialisée = configurée) pour rendre #264 verte | P1 | S | — | audit §1 |
| B-02 ✅ | Clic droit : ne plus annuler sur `no_access` / `not_configured` (le membre a la permission Discord native) ; annuler uniquement `quota`, `frozen`, `command_forbidden` explicite | **P0** | S | B-01 | `native-moderation-quota.js:23` |
| B-03 ✅ | Clic droit : comparer auteur ↔ cible (palier + rôle le plus haut) et annuler l'action d'un inférieur ou égal sur un supérieur | **P0** | M | B-01 | #242/#264 |
| B-04 ✅ | Tier 0 : instantané durable SQLite des rôles palier 0 (dernier état connu), utilisé si PostgreSQL est injoignable à froid ; alerte « mode dégradé » | **P0** | M | — | `tiers.js:75`, `tier0-shield.js` |
| B-05 ✅ (intégrée sur la branche de travail ; fermer #242/#263/#264 = 🔒) | Une seule branche de consolidation (#264) ; fermer #242 et #263 comme intégrées | P1 | S | B-01..B-03 | 🔒 fusion |
| B-06 ✅ (décision 131, rétrocompatible) | Capacités SYS+ individuelles (`dog`, `wouaf`, `menotte`, `wakeup`, `lockname`, `antimove`, `garde`, `moderation.*`) ; compatibilité : rôle SYS+ actuel = toutes les capacités tant que l'OWNER n'a rien restreint | P1 | L | 🔒 Q1 | audit §3.1 |
| B-07 ✅ (décision 154 : config GUARD et validation des déplacements de masse retirées au rôle SYS+ seul ; webhooks = capacité retirable, décision 131) | Retirer à SYS+ la config GUARD et les webhooks (ou en faire des capacités explicites) | P1 | S | B-06, 🔒 Q1 | `guard/commands.js:54`, `webhooks.js:21` |
| B-08 ✅ | Tests : inférieur/égal/supérieur, OWNER, propriétaire du serveur, Tier 0, PG coupé à froid/chaud, quota non configuré | P1 | M | B-02..B-04 | — |

## Missions suivantes (résumé)

| ID | Élément | Prio | Cx | Mission |
|---|---|---|---|---|
| B-10 ✅ (décision 132 : urgence + signaux ; AUTHORITY conservé) | Dérogations : faire évoluer AUTHORITY (périmètre, double validation, suspension, recherche, panneau mobile) | P1 | M | 03 · 🔒 Q2 |
| B-11 | Retirer le secret bot-sync commun après présence des secrets dédiés | P2 | S | 04 · 🔒 secrets |
| B-12 ✅ (décision 143 : 3078 → 1249 lignes, 7 modules `bot/routers/`) | Découper `bot/index.js` par routeur/scheduler, sans changement de comportement | P2 | L | 04 |
| B-13 ✅ (décisions 140, 144, 145, 146) | Contrats inter-bots : rapport de statut testé des deux côtés (140) ; contrat bot-sync testé et écriture des modules par bot dédié réparée (144) ; relais vers le Logs Hub testé (145) ; relais conditionnel des actions IA de SUCK ME par FWU PRIME et GUARD (146, migration à appliquer) | P2 | M | 04 |
| B-14 ✅ (#244 fusionnée dans la branche de travail) | Intégrer #244 (préflight Node 24 / PostgreSQL dans `verify-all.sh`) | P2 | S | 04 |
| B-15 ✅ (décision 138) | Intégrer #245 (registre d'état à 6 niveaux) après revue — fusionné et affiché sur `/statut` | P2 | M | 04 / 10 |
| B-16 🟡 (décisions 157 et 173 : `/dog`, `/menotte`, `/bl`, `/tipeu`, `/warn`, `/access`, `/wet`, `/role` faits ; `/warn remove` (174), `/role history` (175) et `/sanction` (176) faits ; `/malus modifier` (177) fait ; reste `/muteall`) | Refonte des familles de commandes (catalogue) avec alias | P2 | M | 05 · 🔒 Q7 (commandes visibles + réenregistrement Discord) |
| B-17 ✅ | Écart expliqué : 205 = 202 par bot + 3 communes (`aide`, `status`, `menu`) ; 202/202 commandes testées | P2 | S | 05 |
| B-18 | Musique : ~~choix entre plusieurs résultats~~ (décision 134), ~~favoris~~ (décision 135) ; erreurs explicites et playlists perso existaient déjà (`ytDlpFailureMessage`, `/playlist`) | P2 | M | 06 ✅ |
| B-19 ✅ (décision 155 : mode détection, co-hôtes, accès 1 h, révocation, historique ; validation staging à faire) | `/pv` : demande d'accès **déjà présente** en mode salle d'attente ; reste le mode détection-déconnexion (🔒 Q4, moins confidentiel) et les co-hôtes | P3 | M | 07 · 🔒 Q4 |
| B-20 ✅ (décision 133) | `/access all annuler` : retirer seulement les accès qu'il a donnés | P2 | S | 07 |
| B-21 ✅ (décision 156 : modèles, palette, GIF, durée et suppression ; validation staging à faire) | Personal Role Studio : ~~envoi d'image validé (type réel, taille, dimensions), aperçu~~ (décision 136) ; modèles et expiration en attente OWNER | P3 | M | 08 |
| B-22 | Invest + : arbitrer abonnements vs investissements | P3 | S | 09 · 🔒 |
| B-23 ✅ | LE FISC : règles tranchées par l'OWNER le 10/12 (décision 159). ✅ Lot 1 : factures `/facture` et journal (F-1, F-2, F-4, F-5). ✅ Lot 2 : faillite `/faillite` (F-3) et compensation par la caisse, option OWNER désactivée par défaut (F-3bis, décision 161). Reste : recette staging | P3 | L | 09 |
| B-24 ✅ | EVENT : règles tranchées par l'OWNER le 10/12 (décision 159). ✅ Lot 1 : `/event` unique sans perte (E-1), calendrier, événements Discord programmés et rappels 24 h / 1 h désactivables (E-3, décision 162). ✅ Lot 2 : équipes `/equipe` libres ou tirées au sort (E-2, décision 163). ✅ Lot 3 : résultats contestables 24 h, classement saisonnier, récompenses depuis la caisse et rôle de vainqueur (E-4, E-5, décision 164). Reste : recette staging `docs/recettes/fisc-event.md` | P3 | L | 09 / 11 |
| B-25 | Console : écrans opérationnels un par un (~~quotas~~ 137, ~~sanctions~~ 141 sur `/statut` ; AUTHORITY **existait déjà** dans `/console/` avec décisions OWNER via `authority-sync` ; reste : reprendre quotas/sanctions dans `/console/`) | P2 | XL | 10 |
| B-26 ✅ (décision 142) | GUARD : simulateur de permissions — `/quota simuler membre commande [cible]`, lecture seule | P3 | L | 09 |
| B-27 | Vérifier sur le VPS : version déployée, PM2, sauvegardes, rclone, chiffrement, dernière restauration | P1 | — | 14 · 🔒 accès VPS |
| B-28 | Vérifier la protection de `main` (force-push interdit) dans GitHub | P1 | — | 🔒 |
| B-29 ✅ | Documents historiques marqués (bannière, sans déplacement pour garder les liens) : tracker V3/V4, suivi d'exécution, backlog et plan ULTIMATE ; 1942 l'était déjà | P3 | S | 17 |
| B-30 ◐ | Dependabot (revue du 10/12, aucune fusion) : **#262** remplacée (accord OWNER du 10/12, décision 158) : vite 8.4.1 + override `rolldown` 1.3.4 ; l'override 1.2.1 venait du premier commit (modèle Lovable) et ne correspondait déjà à aucune version de vite utilisée. `bun.lock` n'est plus tenu à jour depuis le premier commit (signalé, non modifié). **#256** recharts 3 : 2 fichiers à migrer (`ui/chart.tsx`, `ServerAnalytics.tsx`, erreurs de types du composant de graphique) → lot dédié avec contrôle visuel. **#159** TypeScript 7 : bloquée en amont, `typescript-eslint` (dernière version) n'accepte que TypeScript `<6.1.0` → attendre, ou ignorer les majeures de TypeScript dans `dependabot.yml`. | P3 | M | — |
