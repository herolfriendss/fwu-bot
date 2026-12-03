# Migration des credentials PostgreSQL FWU

Statut : préparation additive sur la branche de la PR #138. Aucune migration distante,
aucun rôle SQL, aucun mot de passe et aucun fichier de production ne sont créés ou modifiés
par ce document.

## Diagnostic sans exposition de secrets

La couche bot/shared/db.js expose maintenant dans sharedDbStatus() uniquement des
métadonnées non sensibles :

- profile : profil runtime résolu ;
- credentialScope : profile, legacy-primary, duplicate-profile, missing-profile, missing ou invalid-profile ;
- credentialEnv : nom de la variable effectivement sélectionnée ;
- recommendedEnv : variable dédiée attendue pour ce profil ;
- strictProfileUrlsRequired : vrai pour tous les profils spécialisés enregistrés ; le champ est informatif et n'est plus piloté par une variable d'environnement.

Le statut ne retourne jamais l'URL, le nom d'utilisateur ni le mot de passe. Le champ lastError est limité à un code PostgreSQL/réseau connu ou à SHARED_DB_ERROR ; les messages du driver, qui peuvent contenir des détails de connexion, ne sont pas conservés.
formatSharedDbLine() indique explicitement qu'une URL dédiée manque pour un profil spécialisé.
Le processus bot lui-même n'accepte jamais SHARED_DATABASE_URL pour ces profils.

Mode compatible (décision OWNER 65, 03/12) : tant que SHARED_DATABASE_URL_<PROFIL> est absent
du .env web, l'installateur du bot spécialisé recopie l'URL partagée historique de FWU sous le
nom SHARED_DATABASE_URL_<PROFIL> et l'annonce sans l'afficher. Dès qu'une URL dédiée est ajoutée,
elle est utilisée et les contrôles de réutilisation entre profils s'appliquent.
PRIME peut temporairement afficher son fallback historique dans son propre processus.

## Diagnostic TLS PostgreSQL

Le statut non secret expose aussi `tlsMode` :

- `verified` : `SHARED_DATABASE_SSL=require`, avec vérification du certificat activée par le client ;
- `verification-disabled` : `SHARED_DATABASE_SSL=no-verify`, mode à éviter en production ; le diagnostic affiche un avertissement orange ;
- `invalid` : valeur non reconnue, à corriger explicitement ;
- `connection-string-or-default` : aucune surcharge par variable d'environnement. Ce statut ne prouve ni l'absence ni la présence de TLS : vérifier les paramètres de l'URL et du pilote sans jamais afficher l'URL complète.

Le mode `no-verify` n'est pas une solution durable à un certificat mal configuré. Après validation de la chaîne de confiance, utiliser `require`. Les tests couvrent les quatre états et vérifient que les diagnostics ne divulguent aucune partie de l'URL.

Le démarrage refuse désormais une valeur `SHARED_DATABASE_SSL` non reconnue au lieu de continuer avec les options TLS par défaut. Le mode `no-verify` exige aussi le garde-fou explicite `FWU_ALLOW_INSECURE_DATABASE_TLS=1` ; ne l'activer que temporairement pour diagnostiquer un certificat, jamais comme configuration de production. Le mode recommandé reste `require`, qui active la vérification du certificat. Une valeur vide conserve les paramètres éventuels de l'URL/du pilote et reste donc à vérifier séparément.

## État de transition

| Profil | Variable dédiée attendue |
|---|---|
| PRIME (fwu) | SHARED_DATABASE_URL_FWU |
| GUARD | SHARED_DATABASE_URL_GUARD |
| FDPDLAVOC | SHARED_DATABASE_URL_FDPDLAVOC |
| SUCK ME | SHARED_DATABASE_URL_SUCKME |
| LE FISC | SHARED_DATABASE_URL_FISC |
| INVEST PLUS | SHARED_DATABASE_URL_INVESTPLUS |

`SHARED_DATABASE_URL` est désormais réservé au processus FWU PRIME pendant sa transition.
Chaque profil spécialisé exige toujours `SHARED_DATABASE_URL_<PROFILE>` ; l'absence de cette URL
est un refus fermé, même si un ancien environnement contient `FWU_REQUIRE_PROFILE_DATABASE_URLS=0`.
Le runtime et le packager refusent également une URL exactement identique à celle d'un autre profil
ou à la variable historique commune. Ce contrôle bloque les copier-coller de chaînes, mais ne prouve
pas que deux URLs différentes correspondent à des rôles SQL distincts. Ce réglage historique est
obsolète et n'a plus aucun effet sur la politique d'accès.

## Séquence de migration requise avant activation des bots spécialisés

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
7. Vérifier en staging que chaque installateur spécialisé refuse une URL absente,
   qu'il ne copie jamais SHARED_DATABASE_URL, et que chaque rôle SQL est limité
   aux tables, séquences et fonctions réellement nécessaires à son profil.
8. Déployer ensuite les URLs dédiées dans les environnements privés. Les anciens
   fichiers .env spécialisés doivent être réinstallés ou nettoyés avant reprise ;
   le fallback historique de PRIME se traite séparément après migration complète.

## Garde-fous

- Ne pas installer/redémarrer un profil spécialisé avant la création et la recette de son rôle/grants et de son URL dédiée.
- Ne pas retirer les droits du compte historique tant que les connexions de remplacement
  n'ont pas été testées.
- Ne pas supposer qu'une URL différente implique des droits différents : la frontière
  de sécurité dépend des grants SQL réellement appliqués.
- Les migrations versionnées restent exécutées uniquement par PRIME.
- Les changements de ce lot sont du code et de la documentation uniquement. La migration
  distante, la création des credentials et la recette staging restent des actions OWNER.
