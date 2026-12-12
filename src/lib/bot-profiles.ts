// FWU multi-bot ownership map, shared by the dashboard and every bot process.
// FWU PRIME is the new central profile. The historical Discord application may be
// quarantined/replaced; its new token is an OWNER setup requirement, not assumed here.
// All eleven application profiles are registered in the current fleet catalogue.
// A profile being registered does not prove that its token, guild installation,
// Gateway connection, or runtime process is currently available.
// Plain, erasable TypeScript only: the Oracle bot imports this file directly.

export type BotProfileId = "fwu" | "guard" | "fdpdlavoc" | "suckme" | "fisc" | "investplus" | "social" | "event" | "dispatch" | "arcade" | "authority";

export type BotProfile = {
  id: BotProfileId;
  label: string;
  /** Environment variable holding this application's token. */
  tokenEnv: string;
  /** Mandatory per-profile guild allowlist; specialised profiles never inherit the primary scope. */
  guildAllowlistEnv: string;
  summary: string;
  /** True when this application may be absent without degrading the five core FWU bots. */
  optional?: boolean;
  /** Planned profile: recognised in catalogues but cannot start or authenticate yet. */
  planned?: boolean;
};

export const BOT_PROFILES: Record<BotProfileId, BotProfile> = {
  fwu: {
    id: "fwu",
    label: "FWU PRIME",
    tokenEnv: "DISCORD_TOKEN",
    guildAllowlistEnv: "V4_ALLOWED_GUILD_IDS",
    summary: "Centre général, OWNER, SYS+, permissions, supervision et outils staff — slash en priorité",
  },
  guard: {
    id: "guard",
    label: "GUARD",
    tokenEnv: "PND_GUARD_TOKEN",
    guildAllowlistEnv: "PND_GUARD_GUILD_IDS",
    summary: "Protection du serveur, sécurité et prévention des abus",
  },
  fdpdlavoc: {
    id: "fdpdlavoc",
    label: "FDPDLAVOC",
    tokenEnv: "PND_FDPDLAVOC_TOKEN",
    guildAllowlistEnv: "PND_FDPDLAVOC_GUILD_IDS",
    summary: "Musique, radio, vocaux temporaires, accès vocaux, vmv et vaccessall",
  },
  suckme: {
    id: "suckme",
    label: "SUCK ME",
    tokenEnv: "PND_SUCKME_TOKEN",
    guildAllowlistEnv: "PND_SUCKME_GUILD_IDS",
    summary: "Outils membres et staff accessibles selon les droits effectifs, rôles, DOG, MENOTTE, LOCKNAME, communauté (tickets, social, giveaways, AFK, IA)",
  },
  fisc: {
    id: "fisc",
    label: "LE FISC",
    tokenEnv: "PND_FISC_TOKEN",
    guildAllowlistEnv: "PND_FISC_GUILD_IDS",
    summary: "Économie, casino, jeux et cartes",
  },
  // Ajouté le 25/11/2026 : abonnements des membres, espace privé par membre, administration.
  investplus: {
    id: "investplus",
    label: "Invest +",
    tokenEnv: "PND_INVESTPLUS_TOKEN",
    guildAllowlistEnv: "PND_INVESTPLUS_GUILD_IDS",
    summary: "Investissements virtuels en PND, abonnements des membres, espace privé, administration des formules",
    optional: true,
  },
  // Flotte de 11 bots (décision OWNER du 04/12) : applications créées par l'OWNER,
  // actives dès que leur jeton est présent dans le .env du VPS.
  social: {
    id: "social",
    label: "SOCIAL",
    tokenEnv: "PND_SOCIAL_TOKEN",
    guildAllowlistEnv: "PND_SOCIAL_GUILD_IDS",
    summary: "Profils sociaux, relations, réputation et groupes",
    optional: true,
  },
  event: {
    id: "event",
    label: "EVENT",
    tokenEnv: "PND_EVENT_TOKEN",
    guildAllowlistEnv: "PND_EVENT_GUILD_IDS",
    summary: "Calendrier, inscriptions, événements et saisons",
    optional: true,
  },
  dispatch: {
    id: "dispatch",
    label: "DISPATCH",
    tokenEnv: "PND_DISPATCH_TOKEN",
    guildAllowlistEnv: "PND_DISPATCH_GUILD_IDS",
    summary: "Routage des demandes, dossiers et coordination staff",
    optional: true,
  },
  arcade: {
    id: "arcade",
    label: "ARCADE",
    tokenEnv: "PND_ARCADE_TOKEN",
    guildAllowlistEnv: "PND_ARCADE_GUILD_IDS",
    summary: "Mini-jeux, duels, tournois et activités",
    optional: true,
  },
  authority: {
    id: "authority",
    label: "AUTHORITY",
    tokenEnv: "PND_AUTHORITY_TOKEN",
    guildAllowlistEnv: "PND_AUTHORITY_GUILD_IDS",
    summary: "Acheminement des demandes de dérogation vers l'OWNER",
    optional: true,
  },
};

export const BOT_PROFILE_IDS = Object.keys(BOT_PROFILES) as BotProfileId[];

/** Applications that are actually provisioned and may appear in runtime controls. */
export const ACTIVE_BOT_PROFILE_IDS = ["fwu", "guard", "fdpdlavoc", "suckme", "fisc", "investplus", "social", "event", "dispatch", "arcade", "authority"] as const satisfies readonly BotProfileId[];
export type ActiveBotProfileId = (typeof ACTIVE_BOT_PROFILE_IDS)[number];

const ACTIVE_BOT_PROFILE_ID_SET = new Set<string>(ACTIVE_BOT_PROFILE_IDS);
export function isActiveBotProfileId(value: unknown): value is ActiveBotProfileId {
  return typeof value === "string" && ACTIVE_BOT_PROFILE_ID_SET.has(value);
}

/** Registered on every application: each bot answers for itself. */
export const SHARED_SLASH_COMMANDS: readonly string[] = ["aide", "status", "menu"];

export type PanelCategory = { id: string; label: string; emoji: string; description: string; commands: readonly string[] };
export type PanelLayout = { shortcuts: readonly string[]; categories: readonly PanelCategory[] };

/**
 * Disposition de /menu (décision OWNER du 04/12) : catégories → commande → sous-commande →
 * options, exécutées par le même chemin que les commandes slash. Depuis le 05/12, toutes les
 * commandes sont aussi enregistrées en direct ; `shortcuts` = boutons rapides du menu.
 */
export const PANEL_LAYOUTS: Partial<Record<BotProfileId, PanelLayout>> = Object.freeze({
  suckme: {
    shortcuts: ["rank", "dog", "dogall", "undog", "lockname", "niveau", "ia", "maj"],
    categories: [
      { id: "roles", label: "Rôles et pseudos", emoji: "🎭", description: "Donner ou retirer un rôle, rôles temporaires, pseudos protégés", commands: ["rank", "unrank", "roleadd", "rankacces", "removerole", "rolelist", "rolehistory", "rankall", "roletemp", "rolepanel", "pseudo", "lockname", "tagserveur"] },
      { id: "staff", label: "Staff", emoji: "👮", description: "Équipe, historique, charte, main courante, annonces", commands: ["staff", "staffhistory", "vocalpresence", "charte", "courante", "annonce", "dmall", "garde"] },
      { id: "laisse", label: "DOG et MENOTTE", emoji: "🐕", description: "Laisses, menottes, réveil, anti-déplacement", commands: ["dog", "dogall", "undog", "undogall", "doginfo", "menotte", "unmenotte", "menotteinfo", "wakeup", "anti-moove"] },
      { id: "malus", label: "Malus et jeux", emoji: "😈", description: "Malus temporaires, WOUAF, smash or pass", commands: ["malus", "wouaf", "smash"] },
      { id: "journaux", label: "Journaux et dossiers", emoji: "📜", description: "Journaux typés, dossiers, BLR, guide des permissions", commands: ["logs", "dossier", "blr", "tipeu", "untipeu", "guide", "pourquoi"] },
      { id: "outils", label: "Outils du serveur", emoji: "🛠️", description: "Centre de contrôle, webhooks, automatisations, compteurs, mises à jour", commands: ["panel", "webhook", "automation", "compteurs", "knowledge", "presence", "stabilite", "maj", "fwu"] },
      { id: "membres", label: "Pour les membres", emoji: "✨", description: "Niveaux, assistant, rappels, statistiques", commands: ["niveau", "ia", "rappel", "stats"] },
    ],
  },
  guard: {
    shortcuts: ["bl", "unbl", "wet", "ban", "kick", "tempban", "clear", "lock", "unlock"],
    categories: [
      { id: "sanctions", label: "Sanctions", emoji: "🔨", description: "Expulser, bannir, blacklist, WET, quarantaine", commands: ["kick", "ban", "tempban", "bl", "unbl", "blacklist", "banmot", "wet", "unwet", "quarantaine"] },
      { id: "dossiers", label: "Dossiers et vérification", emoji: "🗂️", description: "Casier, doubles comptes, vérification des membres", commands: ["casier", "doublecompte", "verify"] },
      { id: "salons", label: "Salons", emoji: "💬", description: "Purge, nettoyage, mode lent, verrouillage, médias", commands: ["purge", "clear", "slowmode", "lock", "unlock", "medias"] },
      { id: "protection", label: "Protection du serveur", emoji: "🛡️", description: "GuildGuard, anti-nuke, automod, raid, panique, nuit, audit", commands: ["guildguard", "antinuke", "automod", "bouclier", "piege", "raid", "panic", "nuit", "scan"] },
    ],
  },
  fdpdlavoc: {
    shortcuts: ["music", "voc", "pv", "unpv", "mvall", "pull"],
    categories: [
      { id: "musique", label: "Musique et radio", emoji: "🎵", description: "Lecteur, playlists, effets, rôle DJ, radio, blind test", commands: ["music", "playlist", "effet", "dj", "radio", "blindtest"] },
      { id: "monvocal", label: "Mon salon vocal", emoji: "🔊", description: "Vocal temporaire, préréglages, privé, ouverture, accès", commands: ["voc", "vocal-plus", "pv", "unpv", "access", "unaccess", "accesliste", "accesreset", "amis", "accessall", "voice"] },
      { id: "masse", label: "Déplacer et gérer les vocaux", emoji: "🚚", description: "Déplacements, échanges, sourdine, déconnexion, annulation", commands: ["mvall", "mvrole", "pull", "swap", "muteall", "unmuteall", "vclear", "undo"] },
      { id: "support", label: "Lecture et support", emoji: "🗣️", description: "Lecture du chat à voix haute, salle d'attente du support", commands: ["lecture", "attente"] },
    ],
  },
  fisc: {
    shortcuts: ["balance", "daily", "work", "pay", "casino", "shop"],
    categories: [
      { id: "argent", label: "Mon argent", emoji: "💰", description: "Solde, bonus du jour, travail, métier, historique, virements, classement", commands: ["balance", "daily", "work", "job", "history", "pay", "leaderboard"] },
      { id: "banque", label: "Banque et entreprises", emoji: "🏦", description: "Banque, entreprises, prêts, impôts", commands: ["bank", "business", "pret", "facture", "faillite", "impots"] },
      { id: "boutique", label: "Boutique et avantages", emoji: "🛒", description: "Boutique de rôles, achats, inventaire, avantages", commands: ["shop", "buy", "inventory", "avantage"] },
      { id: "jeux", label: "Casino et paris", emoji: "🎰", description: "Casino, roulette, blackjack, loterie, paris, duels", commands: ["casino", "roulette", "blackjack", "lottery", "pari", "duel"] },
      { id: "crimes", label: "Vols et primes", emoji: "🦹", description: "Vol, braquage, primes, coffres largués", commands: ["rob", "braquage", "prime", "largage"] },
      { id: "cartes", label: "Cartes à collectionner", emoji: "🃏", description: "Collection, détails, packs, échanges", commands: ["cards", "card", "pack", "trade"] },
      { id: "admin", label: "Administration", emoji: "⚙️", description: "Gestion des soldes (owner)", commands: ["pnd"] },
    ],
  },
  fwu: {
    shortcuts: ["sysp", "setup", "warn", "tempmute", "sanction", "ui"],
    categories: [
      { id: "moderation", label: "Modération", emoji: "⚖️", description: "Sourdine, avertissements, historique, sanctions prédéfinies, snipe, archive", commands: ["tempmute", "unmute", "warn", "unwarn", "warnings", "sanction", "sanction-type", "snipe", "archive"] },
      { id: "sysp", label: "SYS+ et quotas", emoji: "👑", description: "Système SYS+, WHITELIST, quotas de modération, agents", commands: ["sysp", "wl", "quota", "agents"] },
      { id: "config", label: "Configuration du serveur", emoji: "⚙️", description: "Setup, arrivées et départs, écran d’adhésion, règlement, embeds, aide publique, export", commands: ["setup", "accueil", "screening", "reglement", "embed", "aide-publier", "export-config"] },
      { id: "outils", label: "Salons et outils", emoji: "🧰", description: "Salon temporaire, résumé IA, citation, heure, défi de la semaine", commands: ["salon-temp", "resume-salon", "citation", "heure", "defi"] },
      { id: "infos", label: "Infos et état", emoji: "ℹ️", description: "Fiche membre, tes permissions, état des bots", commands: ["ui", "aide-perm", "sante"] },
    ],
  },
  social: {
    shortcuts: ["profil", "moi", "rep", "afk", "confession", "famille"],
    categories: [
      { id: "profil", label: "Mon profil", emoji: "🪪", description: "Profil, fiche complète, bio, couleur, absence", commands: ["profil", "moi", "bio", "color", "afk"] },
      { id: "reputation", label: "Réputation", emoji: "⭐", description: "Donner un point, historique, classement", commands: ["rep", "toprep"] },
      { id: "liens", label: "Familles et clans", emoji: "👪", description: "Mariage, adoption, arbre familial, clans", commands: ["famille", "clan"] },
      { id: "communaute", label: "Vie du serveur", emoji: "🎉", description: "Confessions, anniversaires, membre du mois, ancienneté, invitations", commands: ["confession", "anniversaire", "membredumois", "anciennete", "invitations"] },
    ],
  },
  event: {
    shortcuts: ["giveaway", "event", "sondage", "quete", "saison"],
    categories: [
      { id: "evenements", label: "Événements", emoji: "📅", description: "Événements du serveur et de la communauté, comptes à rebours, alertes live", commands: ["event", "equipe", "pndevent", "decompte", "live"] },
      { id: "tirages", label: "Giveaways et sondages", emoji: "🎁", description: "Giveaways et sondages", commands: ["giveaway", "sondage"] },
      { id: "saison", label: "Saisons et quêtes", emoji: "🏆", description: "Saison, quêtes du jour, bilan, récompenses", commands: ["saison", "quete", "wrapped", "award"] },
      { id: "communaute", label: "Communauté", emoji: "🌟", description: "Academy, stories, animations, statistiques", commands: ["academy", "story", "anim", "radar"] },
    ],
  },
  // 05/12 (OWNER : « refaire les catégories ») : les 4 bots qui n'en avaient pas.
  investplus: {
    shortcuts: ["invest", "abonnement", "investadmin"],
    categories: [
      { id: "investissements", label: "Investissements", emoji: "💹", description: "Placements virtuels en PND : créer, suivre, clôturer", commands: ["invest"] },
      { id: "abonnements", label: "Abonnements", emoji: "📈", description: "Abonnements, avantages et parrainage", commands: ["abonnement"] },
      { id: "gestion", label: "Gestion", emoji: "⚙️", description: "Réglages et suivi des abonnements (staff)", commands: ["investadmin"] },
    ],
  },
  dispatch: {
    shortcuts: ["ticket", "suggestion", "candidature"],
    categories: [
      { id: "support", label: "Support", emoji: "🎫", description: "Tickets et demandes d'aide", commands: ["ticket"] },
      { id: "recrutement", label: "Recrutement", emoji: "📝", description: "Candidatures au staff", commands: ["candidature"] },
      { id: "idees", label: "Suggestions", emoji: "💡", description: "Proposer et voter des idées", commands: ["suggestion"] },
      { id: "staff", label: "Outils du staff", emoji: "🧰", description: "Outils et rapports du staff", commands: ["outils", "rapportstaff"] },
    ],
  },
  arcade: {
    shortcuts: ["jeu", "trivia", "tournoi"],
    categories: [
      { id: "jeux", label: "Jeux", emoji: "🎮", description: "Dés, pile ou face, quiz et jeux multijoueurs", commands: ["dice", "coinflip", "trivia", "jeu"] },
      { id: "competitions", label: "Compétitions", emoji: "🏆", description: "Tournois", commands: ["tournoi"] },
    ],
  },
  authority: {
    shortcuts: ["authority"],
    categories: [
      { id: "delegations", label: "Délégations", emoji: "📜", description: "Permissions, délégations et autorisations temporaires", commands: ["authority"] },
    ],
  },
});

/** Commandes slash que `profile` enregistre lui-même (hors /aide, /status, /menu). */
export function registeredOwnCommands(profile: BotProfileId): readonly string[] {
  // Décision OWNER du 05/12 : toutes les commandes redeviennent directes (Discord les
  // affiche à nouveau) ; /menu reste en plus, ses raccourcis ne sont que des boutons rapides.
  return SLASH_COMMAND_OWNERS[profile];
}

/** Player actions are retained under /music player, not as duplicate roots. */
export const RETIRED_MUSIC_SLASH_ROOTS: readonly string[] = Object.freeze([
  "play", "recherche", "pause", "resume", "skip", "stop", "queue", "nowplaying",
  "volume", "loop", "shuffle", "clearqueue", "remove", "join", "leave", "musicpanel",
]);

/**
 * Explicit slash ownership (never derived from help categories, which change).
 * FWU PRIME centralise OWNER, SYS+, configuration des modules et modération staff ;
 * GUARD garde les sanctions lourdes ; les autres domaines restent spécialisés.
 * Une commande n'existe que sur son bot : aucune application n'enregistre les
 * commandes d'une autre.
 */
export const SLASH_COMMAND_OWNERS: Record<BotProfileId, readonly string[]> = {
  fwu: [
    "tempmute", "unmute", "warn", "unwarn", "warnings", "sanction", "sanction-type", "quota",
    "embed", "reglement", "screening", "heure", "citation", "archive", "resume-salon", "salon-temp", "sante", "defi", "export-config",
    // 27/11 : dernier message supprimé ou modifié (staff)
    "snipe", "sysp", "setup",
    // 05/12 : WHITELIST en une commande (/wl add|temp|remove|list), décision 109
    "wl",
    // 30/11 : aide publique et aperçu personnel des droits
    "aide-publier", "aide-perm",
    // 05/12 : messages d’arrivée et de départ réglés depuis Discord
    "accueil",
    // 28/11 : fiche d'un membre
    "ui",
    // 03/12 : FWU CORE, agents en lecture seule
    "agents",
  ],
  guard: [
    "guildguard", "kick", "ban", "tempban", "bl", "unbl", "blacklist", "banmot", "wet", "unwet", "purge", "clear", "slowmode", "lock", "unlock", "verify",
    "antinuke", "automod", "casier", "quarantaine", "bouclier",
    // V2 (26/11) : anti-raid
    "piege", "raid", "scan", "panic",
    // 27/11 : doubles comptes (ressemblance avec un banni), salons médias
    "doublecompte", "medias", "nuit",
  ],
  fdpdlavoc: [
    "voice", "voc", "music", "radio", "effet", "playlist", "dj", "pv", "unpv", "access", "unaccess", "accesliste", "accesreset", "amis",
    // 27/11 : blind test vocal, lecture vocale pour les muets
    "blindtest", "lecture", "attente",
    // V2 (26/11) : vocal de masse
    "accessall", "mvall", "mvrole", "pull", "swap", "muteall", "unmuteall", "vclear", "undo",
    "vocal-plus",
  ],
  suckme: [
    "panel", "knowledge", "rank", "unrank", "roleadd", "rankacces", "rankall", "removerole", "rolelist", "rolehistory", "rolepanel",
    "staffhistory", "vocalpresence", "lockname", "webhook", "automation",
    "anti-moove", "wakeup", "malus", "garde", "dog", "dogall", "undog", "doginfo", "wouaf", "menotte", "unmenotte", "menotteinfo",
    "dmall", "undogall", "roletemp", "annonce", "staff", "pseudo", "maj",
    // venues de FWU
    "ia", "niveau", "rappel", "stats", "fwu",
    // V2 (26/11) : journaux typés et dossiers
    "logs", "dossier", "blr", "tipeu", "untipeu", "tagserveur", "guide", "pourquoi", "presence", "stabilite", "smash",
    // 27/11 : salons compteurs
    "compteurs", "charte", "courante",
  ],
  fisc: [
    "balance", "daily", "work", "job", "bank", "history", "rob", "lottery", "pay", "leaderboard",
    "inventory", "shop", "buy", "pnd", "roulette", "blackjack", "business", "casino",
    "impots", "pret", "facture", "faillite", "duel", "pari", "avantage",
    // venues de FWU
    "cards", "card", "pack", "trade",
    // 27/11 : braquage en équipe de la caisse du serveur, prime sur un membre
    "braquage", "prime", "largage",
  ],
  // 05/12 (décision 118) : /invest appartient à Invest +, plus au FISC.
  investplus: ["abonnement", "investadmin", "invest"],
  // Flotte (04/12) : commandes reprises de SUCK ME et du FISC, mêmes handlers, même base partagée.
  social: [
    "profil", "bio", "rep", "toprep", "color", "afk", "moi", "confession",
    "famille", "clan", "anniversaire", "membredumois", "anciennete", "invitations",
  ],
  event: [
    "giveaway", "event", "equipe", "pndevent", "academy", "award", "story", "radar", "wrapped", "live",
    "saison", "quete", "decompte", "sondage", "anim",
  ],
  dispatch: ["ticket", "candidature", "suggestion", "outils", "rapportstaff"],
  arcade: ["dice", "coinflip", "trivia", "jeu", "tournoi"],
  authority: ["authority"],
};

/**
 * Flotte (04/12) : tant qu'un nouveau bot n'est pas en ligne (pas de bail de domaine actif),
 * son ancien bot garde ses commandes. Aucune commande ne disparaît pendant l'installation.
 */
export const FLEET_HOSTS: Partial<Record<BotProfileId, BotProfileId>> = Object.freeze({
  social: "suckme",
  event: "suckme",
  dispatch: "suckme",
  authority: "suckme",
  arcade: "fisc",
});

/** Profils dont `host` porte les commandes, parce que leur bot n'est pas en ligne. */
export function hostedProfilesFor(host: BotProfileId, isLive: (profile: BotProfileId) => boolean): BotProfileId[] {
  return BOT_PROFILE_IDS.filter((id) => FLEET_HOSTS[id] === host && !isLive(id));
}

/**
 * Prefix commands: the first word decides which bot answers. Each bot reads
 * them with its own prefix (bot/config/bots.json); the handlers themselves
 * still parse the historical "=" form, the runtime rewrites the prefix.
 * Préfixes à symboles (= + ; - $ …), distincts et non ambigus.
 */
export const PREFIX_COMMAND_OWNERS: Record<BotProfileId, readonly string[]> = {
  fwu: ["sysp"],
  guard: [
    "ban", "tempban", "unban", "kick", "blacklist", "purge", "clear", "nettoyer", "slowmode", "lock", "unlock",
    "guardian-review", "verification", "piege", "raid", "scan", "panic", "doublecompte",
  ],
  fdpdlavoc: [
    "pv", "unpv", "access", "unaccess", "accesreset", "panel", "demandevocal", "mv", "accessall",
    "mvall", "moveall", "mvrole", "pull", "swap", "muteall", "unmuteall", "vclear", "undo",
    "play", "p", "pause", "resume", "skip", "stop", "queue", "nowplaying", "np", "volume", "vol",
    "loop", "shuffle", "clearqueue", "remove", "join", "leave", "musicpanel", "radio",
  ],
  suckme: [
    "rank", "unrank", "addrole", "removerole", "rankall", "rolepanel", "staffhistory", "vocalpresence",
    "lockname", "unlockname", "locknamelist", "automation", "autorule", "knowledge",
    "dog", "dogall", "undog", "doginfo", "doglist", "dogfix", "menotte", "unmenotte", "menotteinfo", "wakeup",
    "anti-moove", "anti-move", "wouaf", "waouf", "dmall", "logs", "dossier", "blr", "tipeu", "untipeu", "guide", "pourquoi",
    // venues de FWU
    "ia", "pndia",
  ],
  fisc: [
    "balance", "solde", "daily", "work", "job", "mission", "bank", "history", "rob", "lottery", "pay",
    "leaderboard", "inventory", "shop", "buy", "market", "auction", "pnd", "pnd-history", "pnd-audit",
    "pnd-add", "pnd-remove", "roulette", "blackjack", "casino", "business",
    // venues de FWU
    "card", "cards", "pack", "trade", "trades",
  ],
  investplus: ["abonnement", "abo", "invest"],
  social: ["profil", "profile", "bio", "color", "couleur", "rep", "rephistorique", "rephistory", "toprep", "afk"],
  event: ["giveaway", "event", "pndevent", "academy", "award", "story", "radar", "wrapped", "live"],
  dispatch: ["ticket", "candidature", "candidatures"],
  arcade: ["dice", "coinflip", "trivia"],
  authority: [],
};

/**
 * Answered by every prefix bot with its own prefix (=aide, +aide, ;aide, etc.):
 * each bot lists its own commands. Not owned by any single bot.
 */
export const SHARED_PREFIX_COMMANDS: readonly string[] = ["aide", "help", "commandes"];

/**
 * Préfixes par défaut (décision OWNER du 05/12 : retour aux symboles d'avant).
 * Modifiables dans bot/config/bots.json ; les commandes réservées au slash restent en slash.
 */
export const DEFAULT_PREFIXES: Record<BotProfileId, string | null> = {
  fwu: "*",
  guard: "+",
  fdpdlavoc: ";",
  suckme: "=",
  fisc: "-",
  investplus: "$",
  social: "?",
  event: "!",
  dispatch: "&",
  arcade: "~",
  authority: "^",
};

/**
 * Lettres utilisées du 30/11 au 05/12. Un bots.json qui contient encore la lettre par défaut
 * d'un bot reprend le symbole par défaut : seul un choix personnalisé est conservé.
 */
export const LEGACY_LETTER_PREFIXES: Readonly<Record<BotProfileId, string>> = Object.freeze({
  fwu: "p", guard: "g", fdpdlavoc: "v", suckme: "s", fisc: "f", investplus: "i",
  social: "c", event: "e", dispatch: "d", arcade: "a", authority: "h",
});

/** Un préfixe valide : 1 à 3 symboles (pas de lettre, chiffre, espace, / @ # < > `) ou une seule lettre minuscule. */
export function isValidPrefix(value: unknown): value is string {
  return typeof value === "string" && (/^[^\p{L}\p{N}\s/@#<>`]{1,3}$/u.test(value) || /^[a-z]$/.test(value));
}

/** Remplace les anciennes lettres par défaut par les symboles par défaut ; le reste est inchangé. */
export function upgradeLegacyPrefixes(prefixes: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(prefixes ?? {}) };
  for (const id of BOT_PROFILE_IDS) if (out[id] === LEGACY_LETTER_PREFIXES[id]) out[id] = DEFAULT_PREFIXES[id];
  return out;
}

function invert(map: Record<BotProfileId, readonly string[]>): Map<string, BotProfileId> {
  const owners = new Map<string, BotProfileId>();
  for (const profile of BOT_PROFILE_IDS) {
    for (const name of map[profile]) {
      if (owners.has(name)) throw new Error(`Commande « ${name} » attribuée à deux bots.`);
      owners.set(name, profile);
    }
  }
  return owners;
}

const slashOwners = invert(SLASH_COMMAND_OWNERS);
const prefixOwners = invert(PREFIX_COMMAND_OWNERS);

/**
 * V2 (26/11) : slash commands on specialized profiles bridge to the same prefix
 * unless the name is already owned by a native prefix command. FWU PRIME keeps domain
 * administration commands slash-only; its "*" prefix is for shared help shortcuts.
 */
const SLASH_ONLY_COMMANDS = new Set(["wet", "unwet"]);

export const BRIDGED_PREFIX_COMMANDS: Record<BotProfileId, readonly string[]> = Object.fromEntries(
  BOT_PROFILE_IDS.map((id) => [id, id === "fwu" ? [] : SLASH_COMMAND_OWNERS[id].filter((name) => !prefixOwners.has(name) && !SLASH_ONLY_COMMANDS.has(name))]),
) as unknown as Record<BotProfileId, readonly string[]>;
for (const id of BOT_PROFILE_IDS) for (const name of BRIDGED_PREFIX_COMMANDS[id]) prefixOwners.set(name, id);

/** True when `name` reaches the slash handler through the prefix bridge on `profile`. */
export function isBridgedPrefixCommand(profile: BotProfileId, name: string): boolean {
  const command = String(name ?? "").toLowerCase();
  return profile !== "fwu" && !SLASH_ONLY_COMMANDS.has(command) && SLASH_COMMAND_OWNERS[profile].includes(command);
}

export function isBotProfileId(value: unknown): value is BotProfileId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(BOT_PROFILES, value);
}

/** Owner of a slash command; null for shared commands and unknown (dashboard) commands. */
export function slashCommandOwner(name: string): BotProfileId | null {
  return slashOwners.get(String(name ?? "")) ?? null;
}

/** Owner of a prefix command line ("=play ..."); null when it is not a built-in command. */
export function prefixCommandOwner(content: string): BotProfileId | null {
  const match = /^=([a-z][a-z0-9-]{0,30})(?=$|\s)/i.exec(String(content ?? "").trim());
  return match ? prefixOwners.get((match[1] ?? "").toLowerCase()) ?? null : null;
}

/** Parse "guard,fisc" (legacy PND_FWU_DELEGATED, kept for the dashboard; no effect on commands). */
export function parseDelegatedProfiles(value: unknown): BotProfileId[] {
  const out: BotProfileId[] = [];
  for (const raw of String(value ?? "").split(/[\s,]+/)) {
    const id = raw.trim().toLowerCase();
    if (!id) continue;
    if (!isBotProfileId(id) || id === "fwu") throw new Error(`Profil délégué inconnu : ${raw}`);
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

/** Names one application registers: its own commands only (plus /aide and /status). */
export function slashCommandNamesForProfile(profile: BotProfileId, hosted: readonly BotProfileId[] = []): string[] {
  return [...SHARED_SLASH_COMMANDS, ...SLASH_COMMAND_OWNERS[profile], ...hosted.filter((id) => id !== profile).flatMap((id) => SLASH_COMMAND_OWNERS[id])];
}

/** Names an application must remove from itself: every command owned by another bot. */
export function slashCommandNamesOwnedElsewhere(profile: BotProfileId, hosted: readonly BotProfileId[] = []): string[] {
  return BOT_PROFILE_IDS.filter((id) => id !== profile && !hosted.includes(id)).flatMap((id) => SLASH_COMMAND_OWNERS[id]);
}

/** Legacy name kept for the dashboard: commands FWU must not expose. */
export function slashCommandNamesDelegatedAway(_delegated: readonly BotProfileId[] = []): string[] {
  return slashCommandNamesOwnedElsewhere("fwu");
}

/**
 * Valide les préfixes : 1 à 3 symboles ou une lettre minuscule, tous différents,
 * aucun n'étant le début d'un autre. Lève une erreur claire sinon.
 */
export function validatePrefixes(prefixes: Record<string, unknown>): Record<BotProfileId, string | null> {
  const out = { ...DEFAULT_PREFIXES };
  const seen = new Map<string, BotProfileId>();
  for (const id of BOT_PROFILE_IDS) {
    const value = Object.prototype.hasOwnProperty.call(prefixes ?? {}, id) ? prefixes[id] : DEFAULT_PREFIXES[id];
    if (!isValidPrefix(value)) {
      throw new Error(`Préfixe invalide pour ${BOT_PROFILES[id].label} : 1 à 3 symboles (pas de lettre, chiffre, espace, / @ # < > \`) ou une seule lettre minuscule.`);
    }
    for (const [other, owner] of seen) {
      if (other === value || other.startsWith(value) || value.startsWith(other)) {
        throw new Error(`Préfixes en conflit : ${BOT_PROFILES[owner].label} « ${other} » et ${BOT_PROFILES[id].label} « ${value} ».`);
      }
    }
    seen.set(value, id);
    out[id] = value;
  }
  return out;
}

/**
 * Read a message as a prefix command. Returns the owning bot, the command word,
 * and the canonical "=word args" form the handlers parse; null otherwise.
 */
export function parsePrefixedMessage(content: string, prefixes: Record<BotProfileId, string | null>): { owner: BotProfileId; prefix: string; word: string; canonical: string } | null {
  const text = String(content ?? "").trim();
  for (const id of BOT_PROFILE_IDS) {
    const prefix = prefixes[id];
    if (!prefix || !text.startsWith(prefix)) continue;
    const rest = text.slice(prefix.length);
    const match = /^([a-z][a-z0-9-]{0,30})(?=$|\s)/i.exec(rest);
    if (!match) return null;
    const word = (match[1] ?? "").toLowerCase();
    if (prefixOwners.get(word) !== id && !SHARED_PREFIX_COMMANDS.includes(word)) return null;
    return { owner: id, prefix, word, canonical: `=${rest}` };
  }
  return null;
}

/**
 * A built-in command typed with ANOTHER bot's prefix ("=pv" while pv belongs to
 * FDPDLAVOC, whose prefix is ";"). Only the owning bot uses this, to tell the
 * member the right form; the command itself is never run.
 */
export function misprefixedCommand(content: string, prefixes: Record<BotProfileId, string | null>): { owner: BotProfileId; typedPrefix: string; word: string; correct: string } | null {
  const text = String(content ?? "").trim();
  if (parsePrefixedMessage(text, prefixes)) return null;
  for (const id of BOT_PROFILE_IDS) {
    const typedPrefix = prefixes[id];
    if (!typedPrefix || !text.startsWith(typedPrefix)) continue;
    const match = /^([a-z][a-z0-9-]{0,30})(?=$|\s)/i.exec(text.slice(typedPrefix.length));
    if (!match) return null;
    const word = (match[1] ?? "").toLowerCase();
    const owner = prefixOwners.get(word);
    const ownerPrefix = owner ? prefixes[owner] : null;
    if (!owner || owner === id || !ownerPrefix) return null;
    return { owner, typedPrefix, word, correct: `${ownerPrefix}${word}` };
  }
  return null;
}
