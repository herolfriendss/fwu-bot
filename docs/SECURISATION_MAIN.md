# Protection de la branche `main`

## État vérifié au 30 novembre 2026

À la dernière vérification, `main` n'était pas protégée : l'API GitHub renvoyait `protected: false` et aucun ruleset actif pour le dépôt. La connexion GitHub utilisée dans ce chantier n'a pas le droit Administration: write ; elle ne peut donc pas activer ce paramètre à la place de l'OWNER.

## Règles à appliquer

Le script `scripts/protect-main-ruleset.sh` crée ou met à jour le ruleset « FWU main protection », limité à `refs/heads/main` :

- toutes les mises à jour normales passent par une Pull Request ;
- seul le compte OWNER GitHub `herolfriendss` (ID stable `350466955`) dispose d'un bypass, et uniquement depuis une Pull Request ;
- aucun push direct, force push ou suppression de `main` ;
- historique linéaire obligatoire ;
- conversations de revue résolues avant fusion ;
- CI stricte obligatoire : Bot tests (Node 24 + PostgreSQL 16), Dashboard tests/types/lint/build, Shell and packaging checks, Build and verify installable FWU packages, npm audit bot/dashboard et CodeQL ;
- aucune approbation n'est exigée par défaut : le dépôt a un OWNER unique, qui ne peut pas approuver sa propre PR. CODEOWNERS conserve l'OWNER comme responsable des fichiers, sans rendre l'auto-approbation obligatoire.

Le bypass OWNER est une exception de secours. `pull_request` signifie qu'il ne peut être utilisé que depuis une PR ; il peut contourner les règles de ce ruleset, notamment les checks obligatoires. Il ne faut donc l'utiliser qu'après avoir examiné le diff, vérifié les résultats CI et résolu les conversations. GitHub enregistre le bypass.

## Application

Depuis le dépôt local, connecté à GitHub avec le compte OWNER :

```bash
gh auth login
bash scripts/protect-main-ruleset.sh
```

Le script vérifie que le compte courant est administrateur, crée le ruleset s'il n'existe pas et le met à jour s'il existe déjà. Il n'effectue aucune fusion et ne touche ni au VPS ni à Discord.

## Vérification

Ouvrir [Settings → Rules → Rulesets](https://github.com/herolfriendss/fwu-bot/settings/rules) et vérifier que « FWU main protection » est actif et cible uniquement `refs/heads/main`.

Après exécution, vérifier aussi par API que le ruleset est `active`, que le bypass est limité à l'OWNER en mode `pull_request` et que les sept contrôles CI sont requis. Tant que l'OWNER n'a pas exécuté le script, `main` reste non protégée.
