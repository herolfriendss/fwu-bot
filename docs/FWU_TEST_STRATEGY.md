# FWU — stratégie de tests

## 1. Contrôles existants (vérifiés le 10/12/2026 sur `main`)

| Commande | Portée | Résultat 10/12 |
|---|---|---|
| `npm --prefix bot test` | Bot, Node 24 ; tests PostgreSQL si `SHARED_DATABASE_URL_TEST` est défini | 1823 / 1823 (PostgreSQL 16 présent, 0 ignoré) |
| `npm --prefix bot run smoke` | Toutes les commandes reçoivent une réponse | 0 anomalie |
| `npm --prefix bot run audit:commands` · `audit:replies` | Surface et réponses | en CI |
| `npx vitest run` | Console / site | 57 fichiers, 372 tests |
| `npx tsc --noEmit` · `npx eslint .` | Types, lint | OK |
| `scripts/verify-all.sh` | Tout ce qui précède + Python | en CI |
| CI `.github/workflows/ci.yml` | Node 24 + PostgreSQL 16 de service | verte sur `main` |
| `dependency-audit.yml`, `codeql.yml` | Dépendances (seuil high), CodeQL | verts |

## 2. Règles

- Node 24 obligatoire ; sans PostgreSQL de test, les tests PG sont ignorés : **toujours lancer avec `SHARED_DATABASE_URL_TEST`** avant de déclarer une mission terminée (ou intégrer #244 qui rend ce contrôle bloquant).
- `bot/test-db-isolation.mjs` interdit l'usage de la base de production par les tests ; ne jamais le contourner.
- Jamais le jeton du bot de production en test ; serveur et application de staging séparés.
- Un test en échec n'est ni ignoré, ni supprimé, ni marqué `skip` pour obtenir du vert.
- Une compilation réussie n'est pas une validation : tout comportement Discord a un plan de recette staging écrit.

## 3. Scénarios de régression obligatoires (mission 02)

Modération (commande et clic droit) : auteur inférieur / égal / supérieur à la cible ; OWNER ; propriétaire du serveur ; cible Tier 0 ; auteur sans palier mappé mais avec la permission Discord ; quota atteint ; quota non configuré ; membre gelé ; PostgreSQL coupé **avant** tout cache et **après** cache chaud ; permission Discord retirée au bot ; confirmation de ban expirée ou rejouée ; double clic.

## 4. Scénarios transverses (cahier des charges §39)

PostgreSQL indisponible · Discord indisponible · redémarrage pendant une opération · actions concurrentes · permissions modifiées en cours de route · dérogation expirée · double interaction · API externe indisponible (musique, IA) · fichier invalide (rôles perso) · restauration de sauvegarde · déploiement interrompu · perte de connexion vocale.
