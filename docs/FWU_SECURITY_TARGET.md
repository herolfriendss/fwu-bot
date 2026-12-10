# FWU — modèle de sécurité cible

> Repris de la PR #243 (06/12/2026), non fusionnée, sans modification de fond. Les écarts constatés au 10/12/2026 sont dans `docs/FWU_AUDIT_2026-12-10.md` ; les priorités à jour sont dans `docs/FWU_BACKLOG.md`.

Version : 06/12/2026. Consolide les règles d'`AGENTS.md`, `DECISIONS.md` et les audits
(`docs/security/FWU_SECURITY_AUDIT_2026-11-25.md`, `docs/SECURITY_AUDIT_2026-11-29.md`, `docs/AUDIT_MISSION_2026-12-05.md`).
En cas d'écart, `AGENTS.md` et `DECISIONS.md` font foi.

## 1. Hiérarchie (invariants)

```
OWNER (PND_OWNER_DISCORD_ID, unique, non transférable)
 ├── SYS+   (rôle configuré par ID)
 └── ADMIN+ (rôle configuré par ID, sous SYS+ — décision du 03/12)
      └── autres paliers de staff (/quota palier) → membres
```

- Aucun agent, bot, administrateur, cofondateur ou client SaaS ne devient OWNER.
- Rangs comparés par **position de rôle et IDs**, jamais par nom (`hierarchy-guard.js`, `tiers.js`).
- Tier 0 intouchable (`tier0-shield.js`) ; WHITELIST = exemption de limites + permission Stream, aucun pouvoir.
- Toute attribution de rôle passe par `role-grant-guard.js` ; les automatismes ne donnent jamais un rôle protégé.
- Une action de modération n'est possible que sur un rang **strictement inférieur**, y compris au clic droit
  (décision 127, PR #242).

## 2. Autorisations — ordre unique

auteur → cible → hiérarchie → protections (palier 0, OWNER) → permissions Discord → quota → action → audit.
Refus par défaut en cas de doute (base illisible = « injoignable », jamais « autorisé »). Point d'entrée commun
pour tout nouveau module : `core-permissions.decide()` ; validations : AUTHORITY.

## 3. Validation humaine obligatoire (🔒 OWNER)

Déploiement, accès VPS, secrets, opérations destructives sur les données, activation d'un serveur Discord,
permissions réelles, achats, capacité d'agent qui agit, contact sortant, flux financiers réels, fusion sur `main`.
Les mutations OWNER envoyées par les bots portent une preuve d'acteur vérifiée côté site (`actor-proof.js`).

## 4. Audit et journaux

- Journal chaîné SHA-256 par serveur (`core-audit.js`, `verifyAuditChain`) ; ajout seul.
- Jamais de secret, token, contenu de message brut ni donnée personnelle superflue dans un journal.
- Logs centraux : identité du serveur source conservée, aucun croisement de données privées.

## 5. Données et secrets

Secrets uniquement dans les variables d'environnement du VPS / de la plateforme ; présence seule affichée.
Historique Git analysé le 05/12 : aucun secret réel (décision 120). Rôles PostgreSQL à privilèges minimaux par
profil (décision 107, **à appliquer**). Données SaaS isolées par tenant (voir `FWU_SAAS_ARCHITECTURE.md`).

## 6. Sauvegardes et résilience

Sauvegarde chiffrée + restauration testée automatiquement (décision 103). Cible : copie hors VPS et une
restauration réelle archivée par trimestre.

## 7. SENTINEL (cible)

Signaux existants : `guardian-risk.js` (revue humaine), `staff-abuse.js`, alertes d'abus 6+, flux de membres
anormaux, intégrité de l'audit. À ajouter : SECURITY SCORE, signaux d'escalade de privilèges et de comportement
d'agent. SENTINEL **alerte et propose** ; aucune sanction ni modification sensible sans décision humaine.

## 8. Écarts ouverts au 06/12 (preuves)

| Écart | Preuve | Action |
|---|---|---|
| `main` non protégée | ruleset « fwu » actif mais `ref_name.include` vide ; `GET rules/branches/main` = 0 règle | 🔒 OWNER : cibler la branche par défaut |
| Rôles SQL GUARD/FISC non appliqués | handoff, tracker | 🔒 `install-profile-db-roles.sh` |
| VPS non durci | décision 119 | 🔒 `harden-host.sh` |
| Copie de sauvegarde hors VPS absente | audit mission | 🔒 choix du stockage |
| Bouclier 0 % vs OWNER (mute) | décision 127 | 🔒 décision : exception OWNER ou non |
