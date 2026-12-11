# Recette Discord — vocales privées, rôles perso, familles de commandes

Décisions couvertes : **155** (`/pv` mode détection, co-hôtes, accès 1 h, révocation, historique),
**156** (rôles perso : modèles, palette, GIF, durée, suppression), **157** (familles `/dog` et `/menotte`).
Les tests automatiques passent avec des simulations ; **aucun de ces comportements n'a encore été vu sur
un vrai serveur Discord.** Cette recette est la condition pour les déclarer terminés.

## Périmètre et isolation

Même cadre que `musique-radio-discord.md` : application Discord de test, guild de recette seule
(`V4_ALLOWED_GUILD_IDS` = cette guild), backend `bot-sync` de test, copie de travail dédiée avec un dossier
`bot/data` neuf, `PND_MZ_ENABLED=false`. Jamais le token, le `BOT_SYNC_SECRET` ni les données de production.
`PND_OWNER_DISCORD_ID` = le compte qui joue l'OWNER pendant la recette. Prévoir **quatre comptes** :
OWNER, propriétaire de vocale (A), co-hôte (B), membre extérieur (C), plus un compte administrateur du
serveur (D) pour vérifier qu'il ne décide plus.

Processus à lancer : SUCK ME (rôles perso, DOG, MENOTTE, familles) et FDPDLAVOC (vocales privées), ou le
bot principal s'il héberge ces domaines. Les familles n'apparaissent qu'après l'enregistrement des
commandes au démarrage du processus.

## ⚠️ Limite de confidentialité du mode détection (`/pv`)

Pour que le bot **voie** quelqu'un entrer, Discord doit laisser @everyone **se connecter** à la vocale.
Le mode détection autorise donc techniquement la connexion, puis le bot déconnecte aussitôt toute
personne non autorisée.

- Entre l'arrivée et la déconnexion (en général moins d'une seconde, davantage si Discord ou le bot
  ralentit), **la personne peut entendre la vocale**. Les droits Parler et Vidéo ne sont pas retirés à
  @everyone : elle pourrait aussi émettre pendant ce court instant.
- Si le bot est **arrêté ou déconnecté**, personne n'est déconnecté : la vocale reste alors joignable
  par tous ceux qui la voient, tant que le bot n'est pas revenu.
- La vocale n'est jamais rendue publique au sens de `/access all` : aucune autorisation n'est donnée à
  @everyone en dehors de « Se connecter », et un accès accepté reste individuel.
- Pour une confidentialité stricte, utiliser le mode **salle d'attente** (par défaut) : l'entrée reste
  fermée et l'on demande l'accès par le bouton ; c'est le seul mode sans aucune fenêtre d'écoute.

Le propriétaire choisit en connaissance de cause ; ce texte doit rester dans la documentation tant que le
mode détection existe.

## Scénarios — vocales privées (décision 155)

| # | Action | Résultat attendu |
|---|---|---|
| P1 | A rejoint une vocale, `/pv` (ou `/voice private activer`) | Vocale privée, mode salle d'attente ; C ne peut pas se connecter |
| P2 | C clique sur « Demander l'accès » dans le chat de la vocale | Demande Accepter / Accepter 1 h / Refuser / Bloquer, texte « Seuls le propriétaire et ses co-hôtes peuvent décider » |
| P3 | D (administrateur, ni propriétaire ni co-hôte) clique sur Accepter | Refus privé « Seuls le propriétaire de la vocale et ses co-hôtes… », rien ne change |
| P4 | A : `/voice private mode mode:Détection` | Message de passage en détection ; seul le droit « Se connecter » d'@everyone change |
| P5 | B tente la même commande | Refus : seul le propriétaire change le mode |
| P6 | C rejoint la vocale | C est déconnecté aussitôt ; demande publiée ; C reçoit un message privé « vocale privée : tu as été déconnecté » ; mesurer et noter la durée de présence |
| P7 | C rejoint 3 fois en 1 minute | Déconnecté à chaque fois, **une seule** demande (anti-spam 2 min) |
| P8 | A : `/voice private cohote action:Ajouter membre:B`, puis B clique « Accepter 1 h » sur la demande de C | B peut décider ; C peut entrer et rester |
| P9 | Avancer l'échéance d'1 h dans la base de recette (ou attendre) | L'accès de C est retiré à l'échéance |
| P10 | A : `/voice private revoquer membre:C` pendant que C est dans la vocale | Accès retiré, C déconnecté ; un éventuel blocage reste en place |
| P11 | A : Bloquer une demande de C, puis C rejoint en détection | C reste refusé et déconnecté, même avec un rôle autorisé |
| P12 | `/voice private historique` (A ou B), puis par C | Dernières demandes pour A et B ; refus pour C |
| P13 | Membre ayant un rôle autorisé sur la vocale rejoint en détection | Il reste (autorisation par rôle) ; @everyone seul ne suffit jamais |
| P14 | A : `/voice private cohote action:Ajouter` × 6 | Le 6e est refusé (5 co-hôtes au plus) ; un bot est refusé |
| P15 | `/unpv` puis `/pv` à nouveau | Permissions d'origine rétablies ; co-hôtes effacés ; mode revenu à salle d'attente |
| P16 | Arrêter le processus vocal, C rejoint en détection | **Limite connue** : C n'est pas déconnecté tant que le bot est absent ; le noter |
| P17 | `/access all` comparé à une demande acceptée | `/access all` ouvre à tous ; une demande acceptée n'ouvre qu'à la personne |

## Scénarios — rôles perso (décision 156)

| # | Action | Résultat attendu |
|---|---|---|
| R1 | Membre avec un rôle perso clique « Gérer mon rôle perso » | Panneau avec Couleurs, Modèles, Image, Retirer l'icône, Durée, Supprimer ; « jamais de permission Discord » |
| R2 | Couleurs → choisir « Menthe » | Aperçu avec la vraie couleur (exception du thème noir et blanc), bouton Appliquer ; après Appliquer, la couleur du rôle change |
| R3 | Couleurs → « Couleur libre » | Formulaire nom & couleur, `#RRGGBB` accepté |
| R4 | Modèles → « Royal » sur un serveur **sans** boost 2 | Aperçu « Icône : inchangée » ; seule la couleur change, le nom est intact |
| R5 | Même chose sur un serveur boost 2 | Couleur et émoji 👑 appliqués |
| R6 | Image : PNG, JPEG, WebP, puis **GIF animé** | Les quatre acceptés ; **noter si Discord anime ou non l'icône GIF** (non vérifié) |
| R7 | Image : fichier renommé en `.png` mais SVG, ou 300 Ko | Refusé avec un message clair |
| R8 | Retirer l'icône | Émoji et image retirés |
| R9 | Durée → 7 jours | Panneau : « temporaire, supprimé dans 7 jours » |
| R10 | SYS+ : `/rolepanel duree membre:X duree:30 jours`, puis X tente « Permanent » | X est refusé (« fixée par le staff ») |
| R11 | Avancer l'échéance en base de recette, attendre ≤ 5 min | Rôle supprimé, données effacées, événement `personal_role_expired` |
| R12 | Rôle placé au-dessus du bot, échéance passée | Rôle conservé, événement `personal_role_expiry_error` |
| R13 | Supprimer mon rôle → confirmer après 2 min | « Confirmation expirée » ; dans les 2 min : rôle supprimé |
| R14 | Un admin ajoute une permission au rôle perso dans Discord | Permission retirée par le bot aussitôt |
| R15 | Un autre membre clique un bouton du panneau d'autrui | N'agit que sur **son** propre rôle (ou « tu n'as pas de rôle perso ») |

## Scénarios — familles de commandes (décision 157)

| # | Action | Résultat attendu |
|---|---|---|
| F1 | Démarrer SUCK ME, ouvrir la liste des commandes | `/dog` (add · all · remove · removeall · info) et `/menotte` (add · remove · info) ; plus de `/dogall`, `/undog`, `/undogall`, `/doginfo`, `/unmenotte`, `/menotteinfo` ; les autres commandes du bot et celles d'autres outils sont toujours là |
| F2 | `/dog add membre:C` puis `/dog info membre:C` | Même résultat qu'avant `/dog` et `/doginfo` |
| F3 | `/dog all` par un non-SYS+ puis par un SYS+ | Même refus / même effet qu'avant `/dogall` |
| F4 | `/dog removeall` par un membre ordinaire | Refusé comme `/undogall` (SYS+) |
| F5 | Quota DOG épuisé, puis `/dog add` | Même refus de quota qu'avant |
| F6 | `/menotte add membre:C duree_minutes:5`, `/menotte info`, `/menotte remove` | Mêmes effets qu'avant |
| F7 | Préfixes `;dogall`, `;undog`, `;menotteinfo` | Toujours fonctionnels |
| F8 | `/aide` et textes d'aide | Affichent `/dog all`, `/dog remove`… (plus les anciens noms) |
| F9 | Hiérarchie : `/dog add` sur un membre plus haut | Même refus de hiérarchie qu'avant |

## Compte rendu

Pour chaque ligne : réussi, échec (avec le message exact, sans identifiant ni secret), ou non joué et
pourquoi. Noter en particulier P6 (durée de présence mesurée), P16 et R6.
