# Protection de la branche main

Le dépôt est un dépôt personnel. Le ruleset « FWU main protection » applique les règles suivantes à `main` :

- toutes les mises à jour passent par une Pull Request ;
- seul le compte OWNER GitHub `herolfriendss` (ID stable `350466955`) peut contourner les règles, et uniquement depuis une Pull Request ;
- aucun push direct, force push ou suppression de `main` ;
- historique linéaire obligatoire ;
- conversations de revue résolues avant fusion ;
- CI stricte obligatoire : bot, dashboard (tests, types, lint, build), shell/packaging et audits npm ;
- zéro approbation exigée : le dépôt est administré par un OWNER unique qui ne peut pas approuver sa propre PR. Le bypass OWNER reste limité aux PR et sera journalisé par GitHub.

## Application

Depuis le dépôt local, connecté à GitHub avec le compte OWNER :

```bash
gh auth login
bash scripts/protect-main-ruleset.sh
```

Le script vérifie que le compte courant est administrateur, crée le ruleset s'il n'existe pas et le met à jour s'il existe déjà. Il n'effectue aucune fusion et ne touche ni au VPS ni à Discord.

## Vérification manuelle

Ouvrir [Settings → Rules → Rulesets](https://github.com/herolfriendss/fwu-bot/settings/rules) et vérifier que « FWU main protection » est actif et cible uniquement `refs/heads/main`.

Les règles GitHub sont des paramètres du dépôt : elles ne peuvent pas être activées par un simple commit de code. L'intégration GitHub actuellement connectée peut lire les PR et les workflows, mais son accès à l'API de protection est refusé (HTTP 403) et elle ne dispose pas de l'autorisation Administration: write. Le script doit donc être exécuté avec la session GitHub CLI du OWNER.
