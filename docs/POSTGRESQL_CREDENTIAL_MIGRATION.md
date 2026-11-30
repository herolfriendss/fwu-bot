# Migration des credentials PostgreSQL FWU

Statut : préparation additive sur la branche de la PR #138. Aucune migration distante,
aucun rôle SQL, aucun mot de passe et aucun fichier de production ne sont créés ou modifiés
par ce document.

## Diagnostic sans exposition de secrets

La couche bot/shared/db.js expose maintenant dans sharedDbStatus() uniquement des
métadonnées non sensibles :

- profile : profil runtime résolu ;
- credentialScope : profile, legacy-primary, legacy-shared, missing-profile,
  missing ou invalid-profile ;
- credentialEnv : nom de la variable effectivement sélectionnée ;
- recommendedEnv : variable dédiée attendue pour ce profil ;
- strictProfileUrlsRequired : état du garde-fou strict.

Le statut ne retourne jamais l'URL, le nom d'utilisateur ni le mot de passe. Le champ lastError est limité à un code PostgreSQL/réseau connu ou à SHARED_DB_ERROR ; les messages du driver, qui peuvent contenir des détails de connexion, ne sont pas conservés.
formatSharedDbLine() affiche un avertissement orange lorsqu'un profil spécialisé
utilise encore SHARED_DATABASE_URL et indique la variable dédiée à configurer.

## État de transition

| Profil | Variable dédiée attendue |
|---|---|
| PRIME (fwu) | SHARED_DATABASE_URL_FWU |
| GUARD | SHARED_DATABASE_URL_GUARD |
| FDPDLAVOC | SHARED_DATABASE_URL_FDPDLAVOC |
| SUCK ME | SHARED_DATABASE_URL_SUCKME |
| LE FISC | SHARED_DATABASE_URL_FISC |
| INVEST PLUS | SHARED_DATABASE_URL_INVESTPLUS |

Le fallback SHARED_DATABASE_URL reste temporairement disponible pour compatibilité.
Pour les profils spécialisés, il doit être considéré comme un signal de migration,
pas comme une isolation acceptable.

## Séquence de migration requise avant le mode strict

1. Cartographier les tables et opérations SQL réellement utilisées par chaque profil,
   y compris les lectures, écritures, séquences, fonctions RPC et migrations.
2. Définir une matrice de privilèges par profil. Ne pas accorder service_role,
   BYPASSRLS, CREATEROLE, CREATEDB ou des privilèges globaux aux bots.
3. Faire valider la matrice et les scripts SQL par l'OWNER avant toute application
   sur Supabase ou PostgreSQL de production.
4. Créer les rôles et credentials hors du dépôt. Ne jamais committer une URL réelle,
   un mot de passe ou un secret.
5. Configurer chaque URL uniquement dans l'environnement privé du processus concerné.
   Le packager ne doit injecter que la variable correspondant à son profil.
6. Tester en staging les opérations autorisées et les refus explicites de chaque profil.
   Vérifier notamment que GUARD ne peut pas modifier les paramètres SYS+, que FDPDLAVOC
   ne peut pas lire les données d'économie privées et que les bots non propriétaires
   ne peuvent pas exécuter de DDL.
7. Activer FWU_REQUIRE_PROFILE_DATABASE_URLS=1 profil par profil seulement après
   validation de la connexion dédiée et de tous les tests de compatibilité.
8. Retirer ensuite l'ancien SHARED_DATABASE_URL des environnements spécialisés,
   puis planifier séparément la suppression du fallback PRIME.

## Garde-fous

- Ne pas activer le mode strict avant la création et la recette des rôles/grants.
- Ne pas retirer les droits du compte historique tant que les connexions de remplacement
  n'ont pas été testées.
- Ne pas supposer qu'une URL différente implique des droits différents : la frontière
  de sécurité dépend des grants SQL réellement appliqués.
- Les migrations versionnées restent exécutées uniquement par PRIME.
- Les changements de ce lot sont du code et de la documentation uniquement. La migration
  distante, la création des credentials et la recette staging restent des actions OWNER.
