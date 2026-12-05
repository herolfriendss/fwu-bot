# Audit de la mission FWU V2 contre le code réel (05/12/2026)

Méthode : chaque point de la mission comparé au catalogue réel des commandes (`src/lib/slash-commands.ts`,
784 sous-commandes), au code des bots et aux décisions. ✅ existe (code + tests) · 🟡 partiel · ❌ manque.
« Existe » ne veut pas dire « essayé sur Discord » : voir `FWU_RAPPORT_FINAL.md`.

## Bots

| Bot | Demandé | État | Où / ce qui manque |
|---|---|---|---|
| PRIME | assistant IA, aide contextuelle, profils, accueil, résumés, documentation, réponses selon les fonctions actives | ✅ (IA 🔒 clé) | `/ia`, `/aide`, HELP CENTER (déc. 102), `/ui`, `/accueil`, `/resume-salon`, `/aide-publier` ; l'IA attend une clé API (OWNER) |
| GUARD | automod, anti-raid, anti-nuke, surveillance permissions, détection anormale, quarantaine, snapshots, restauration, incidents, rapports | ✅ | `/automod`, `/raid`, `/antinuke`, `/guildguard`, `/quarantaine`, `/bouclier sauvegarder|restaurer`, `/sysp diagnostic acl`, alertes `member_flow_abnormal` |
| FDPDLAVOC | vocaux temporaires, propriétaires, réservations, files d'attente, groupes, événements vocaux, défis, votes, radio, stats, nettoyage | 🟡 | ✅ `/voice private`, `/pv`, `/attente`, `/blindtest`, vote-skip, `/radio playlist`, `/vocal-plus classement`, `/vclear` · ❌ **réservation d'un salon à l'avance**, ❌ **groupes vocaux** |
| SUCK ME | control room, historique, permissions temporaires, actions de masse, suivi membres, opérations vocales, planificateur de sanctions, mode urgence, audit rôles, snapshot | 🟡 | ✅ `/panel`, `/staffhistory`, `/roletemp`, `/dogall` `/mvall`, `/presence`, `/sysp urgence`, `/sysp diagnostic acl`, `/sysp outils blueprint` · ❌ **planificateur de sanctions** (sanction programmée à une date) |
| LE FISC | économie, entreprises, métiers, salaires, contrats, factures, banques, marché, enchères, fiscalité, comptabilité, faillites | 🟡 | ✅ `/business` (salaires, paie), `/job contract`, `/bank`, `/shop market|auction`, `/impots`, `/pret` · ❌ **factures**, ❌ **faillites simulées**, 🟡 comptabilité (soldes d'entreprise, pas de bilan) |
| Invest + | portefeuilles, marchés simulés, investissements, stats, historiques, classements | 🟡 | Le bot gère aujourd'hui des **abonnements** (`/abonnement`, `/investadmin`) ; les investissements virtuels sont dans LE FISC (`/invest`). Écart de spécification à trancher par l'OWNER |
| SOCIAL | profils, réputation, présentations, interactions, onboarding | ✅ | `/profil`, `/rep`, `/bio`, `/famille`, `/anniversaire`, `/moi` |
| EVENT | calendrier, inscriptions, rappels, équipes, résultats, récompenses | 🟡 | ✅ `/event`, `/pndevent join`, `/decompte`, `/award`, `/saison` · ❌ **équipes**, ❌ **résultats d'événement**, 🟡 calendrier (liste, pas de vue calendrier) |
| DISPATCH | incidents, affectations, alertes staff, tâches | ✅ | `/staff intervention`, `/staff mission`, `/garde astreinte`, `/ticket assign`, `/candidature` |
| ARCADE | jeux multijoueurs, défis, tournois, saisons, classements | ✅ | `/jeu morpion|puissance4|pendu`, `/defi`, `/tournoi`, `/saison`, `/jeu classement` |
| AUTHORITY | permissions, délégations, autorisations temporaires, contrôle d'accès, quotas, audit | ✅ | `/authority demander|decider|historique`, quotas (`/quota`), audit SYS+ |

## Systèmes communs (FWU CORE)

| Système | État | Où |
|---|---|---|
| ACCESS | ✅ | AUTHORITY, `/roletemp`, `/wl temp` |
| CONFIG CENTER | 🟡 | réglages du site + `/setup` ; historique `config_changes` ; pas de versions restaurables de toute la configuration |
| KNOWLEDGE | ✅ | `/knowledge`, assistant borné (déc. 102) |
| OPERATIONS | ✅ | `/staff centre`, missions, interventions |
| EVENT BUS | ✅ | `bot/event-bus.js`, relais des journaux entre bots |
| AUTOMATION | ✅ | `/automation` (règles, journalisées, désactivables) |
| INSIGHT | ✅ | analyses du site, `/stats`, staff-stats |
| HEALTH | ✅ | console `/console/`, `/statut`, surveillance VPS |
| RECOVERY / RELEASE MANAGER | ✅ | `/maj` avec retour arrière par bot, `/bouclier restaurer` |
| QUALITY ENGINE | ✅ | `scripts/verify-all.sh`, CI GitHub 8 contrôles |
| MODULE SYSTEM | 🟡 | coupure de commande sans redémarrage, modules V4 ; pas d'écran unique d'activation |
| DISASTER RECOVERY | ✅ 🔒 | `fwu-sauvegarde.sh` chiffrée, restauration testée (déc. 103) ; copie hors VPS à configurer par l'OWNER |
| INTEGRATION HUB | 🟡 | `bot-sync` + catalogue des 11 profils ; pas d'écran dédié |
| AUDIT | ✅ | audit SYS+, Logs Hub, `/dossier` |
| SECURITY SCORE | ❌ | **aucun score de sécurité** calculé |

## Console et site

| Demandé | État |
|---|---|
| État réel des 11 bots, connexions, erreurs, santé | ✅ (déc. 117) |
| Statistiques, journal, historique des redémarrages | ✅ |
| Quotas, permissions, rôles, modération, tâches, incidents, sauvegardes, modules **modifiables depuis la console** | ❌ console en lecture seule pour ces écrans (réglages via Discord ou le site) |
| OAuth PRIME, OWNER réservé, protections API | ✅ audité le 05/12 (routes publiques signées ou authentifiées, corps bornés) |

## Plus gros manques, par ordre conseillé

1. SECURITY SCORE (rapide : calcul à partir de ce qui existe déjà).
2. LE FISC : factures et faillites simulées.
3. EVENT : équipes et résultats.
4. SUCK ME : planificateur de sanctions.
5. FDPDLAVOC : réservations et groupes vocaux.
6. Console : écrans modifiables (quotas, modules).
7. Invest + : trancher abonnements ou investissements (décision OWNER).

## Sécurité — passe du 05/12 au soir

| Contrôle | Résultat |
|---|---|
| Secrets dans les fichiers suivis | aucun (seul l'identifiant jetable de la base de test de la CI) ; aucun `.env` suivi |
| Routes `/api/public/*` | toutes authentifiées par profil de bot ou par signature Discord, corps bornés ; `vitrine` publique par conception (seulement si l'OWNER l'a activée) ; le diagnostic OAuth n'affiche que la présence des réglages |
| **Bug corrigé** | `/api/public/authority-sync` n'acceptait que SUCK ME : le bot AUTHORITY, désormais en ligne, recevait 401 et le panneau AUTHORITY de la console ne se mettait plus à jour |
| Base PostgreSQL | rôles dédiés prêts (décision 107), à appliquer sur le VPS |
| Dépendances, CodeQL | verts en CI sur chaque PR |
| Serveur (VPS) | à faire : `bash ~/her-v5-production/deploy/oracle/security-audit.sh` (lecture seule) puis durcissement selon ses avertissements |
| Historique Git | 1 152 commits de `main` analysés : aucun secret réel (valeurs « À REMPLACER », URL commentée, fausse clé de test) → aucune rotation nécessaire |
| Restant OWNER | protection de `main` (2 cases dans GitHub), rôles PostgreSQL (1 commande), clé IA |
