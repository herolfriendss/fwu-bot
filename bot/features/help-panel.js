// Panneau d'aide (/aide, =aide, +aide, ;aide, -aide, $aide, *aide) : un menu pour choisir un bot,
// la liste de ses commandes avec le bon préfixe (pages de 20), et une page « Permissions »
// qui explique les paliers, les quotas (tempmute compris), SYS+ et où trouver le détail.
// Le contenu est calculé depuis le catalogue et les profils : il suit les déplacements de commandes.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } from "discord.js";
import { db } from "../database.js";
import { TIER_LABELS, MODERATION_TIERS } from "../shared/tiers.js";
import { QUOTA_COMMANDS, formatDurationFr } from "../shared/quotas.js";
import { HELP_ASK_BUTTON_ID } from "../help-assistant.js";

export const HELP_PREFIX = "aide:";
export const PUBLIC_HELP_PREFIX = "aidepub:";
export const HELP_PAGE_SIZE = 20;

db.exec(`CREATE TABLE IF NOT EXISTS help_panel_publications (
  guild_id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL
)`);
const SHARED = new Set(["aide", "status"]);
const PUBLIC_HELP_COMMANDS = new Set([
  "aide", "status", "profil", "ui", "niveau", "stats", "suggestion", "anniversaire", "rappel",
  "event", "pndevent", "jeu", "duel", "music", "play", "recherche", "pause", "resume", "skip",
  "stop", "queue", "nowplaying", "radio", "balance", "daily", "work", "job", "bank", "history",
  "inventory", "shop", "buy", "leaderboard", "clan", "saison", "quete", "giveaway", "wrapped",
  "cards", "card", "pack", "trade", "blindtest", "voice", "voc", "pv", "unpv",
]);
const BOT_EMOJI = Object.freeze({ fwu: "🛡️", guard: "🚨", fdpdlavoc: "🎧", suckme: "✨", fisc: "💰", investplus: "📈", social: "💬", event: "🎉", dispatch: "📨", arcade: "🎮", authority: "📜" });
const PUBLIC_PROFILE_SUMMARIES = Object.freeze({
  fwu: "Centre d’aide et services du serveur",
  guard: "Sécurité du serveur",
  fdpdlavoc: "Musique et espaces vocaux",
  suckme: "Services membres et communauté",
  fisc: "Économie et jeux",
  investplus: "Services d’abonnement",
  social: "Profils, réputation et familles",
  event: "Événements, giveaways et saisons",
  dispatch: "Tickets, candidatures et suggestions",
  arcade: "Mini-jeux",
  authority: "Demandes de dérogation",
});

/** Quotas par défaut (migration 001), affichés si la base partagée n'en donne pas d'autres. */
export const DEFAULT_QUOTAS = Object.freeze({
  tempmute: { 50: [2, 1800], 10: [4, 1800], 5: [8, 1800], 1: [15, 1800] },
  warn: { 50: [3, 1800], 10: [6, 1800], 5: [12, 1800], 1: [20, 1800] },
  unmute: { 50: [4, 1800], 10: [8, 1800], 5: [16, 1800], 1: [30, 1800] },
  kick: { 50: [1, 86400], 10: [2, 86400], 5: [4, 86400], 1: [8, 86400] },
  ban: { 50: [0, 86400], 10: [1, 86400], 5: [2, 86400], 1: [4, 86400] },
  unban: { 50: [0, 86400], 10: [1, 86400], 5: [2, 86400], 1: [4, 86400] },
  blacklist: { 50: [0, 86400], 10: [0, 86400], 5: [1, 86400], 1: [4, 86400] },
  mv: { 50: [5, 600], 10: [10, 600], 5: [20, 600], 1: [40, 600] },
});

const PERMISSION_LABELS = Object.freeze({ 32: "Gérer le serveur", 8192: "Gérer les messages", 16: "Gérer les salons", 2: "Expulser", 4: "Bannir", 1099511627776: "Modérer les membres" });

/** Commandes de chaque bot, triées : [{ name, description, permission, quota }]. */
export function commandsByBot(catalog, ownerOf, { slashPathOf = null } = {}) {
  const out = {};
  for (const command of catalog) {
    if (SHARED.has(command.name)) continue;
    const owner = ownerOf(command.name);
    if (!owner) continue;
    (out[owner] ??= []).push({
      name: command.name,
      description: String(command.description ?? ""),
      permission: PERMISSION_LABELS[command.defaultMemberPermissions] ?? null,
      requiresDiscordPermission: command.defaultMemberPermissions !== null && command.defaultMemberPermissions !== undefined,
      quota: QUOTA_COMMANDS.includes(command.name),
      // Monobot : chemin réellement enregistré (ex. /moderation ban run).
      ...(slashPathOf?.(command.name) ? { slashPath: slashPathOf(command.name) } : {}),
    });
  }
  for (const list of Object.values(out)) list.sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return out;
}

/**
 * Pur : la commande est-elle à afficher pour ce membre dans « =help » / « /aide » ?
 * Filtre d'affichage seulement (les commandes gardent leurs propres contrôles). Se base
 * sur le public annoncé en tête de la description (« OWNER : », « SYS+ : », « Staff : »…),
 * jamais sur le nom d'un rôle. Public inconnu : affichée.
 */
export function helpAudienceAllows(description, access = {}) {
  const text = String(description ?? "").trim();
  const owner = Boolean(access.owner);
  const sysPlus = owner || Boolean(access.sysPlus);
  const adminPlus = sysPlus || Boolean(access.adminPlus);
  if (/^(OWNER|Owner)( technique)? :/.test(text)) return owner;
  if (/^OWNER et SYS\+/.test(text) || /^SYS\+ :/.test(text)) return sysPlus;
  if (/^ADMIN\+/.test(text)) return adminPlus;
  if (/^(Admins|OWNER\/admins) :/.test(text)) return owner || Boolean(access.admin);
  if (/^Staff :/.test(text)) return owner || Boolean(access.staff) || Boolean(access.admin);
  if (/^Propriétaire :/.test(text)) return owner || Boolean(access.guildOwner);
  return true;
}

/** Contexte d'aide limité aux commandes visibles par un membre (`canSee(name, command)`). */
export function memberHelpContext(ctx, canSee) {
  const commands = Object.fromEntries(Object.entries(ctx.commands).map(([botId, list]) => [botId, list.filter((command) => canSee(command.name, command))]));
  return { ...ctx, commands, memberMode: true };
}

/** Build one safe public view for both the published panel and every follow-up interaction. */
function publicHelpContext(ctx) {
  const commands = Object.fromEntries(Object.entries(ctx.commands).map(([botId, list]) => [
    botId,
    list.filter((command) => PUBLIC_HELP_COMMANDS.has(command.name) && !command.permission && !command.requiresDiscordPermission),
  ]));
  const profiles = Object.fromEntries(Object.entries(ctx.profiles)
    .filter(([botId]) => (commands[botId] ?? []).length > 0)
    .map(([botId, profile]) => [
      botId,
      { ...profile, summary: PUBLIC_PROFILE_SUMMARIES[botId] ?? "Services accessibles aux membres" },
    ]));
  return { ...ctx, profiles, commands, publicMode: true };
}

const invocation = (name, botId, prefixes) => (botId === "fwu" && !SHARED.has(name) || !prefixes[botId] ? `/${name}` : `${prefixes[botId]}${name}`);

function line(command, botId, prefixes) {
  const tags = [command.quota ? "⏳" : "", command.permission ? "🔒" : ""].filter(Boolean).join("");
  const description = command.description.length > 80 ? `${command.description.slice(0, 79)}…` : command.description;
  return `\`${command.slashPath ?? invocation(command.name, botId, prefixes)}\`${tags ? ` ${tags}` : ""} ${description}`;
}

/** Page d'accueil : un bloc par bot (préfixe, rôle, nombre de commandes). */
export function overviewEmbed({ profiles, prefixes, commands, publicMode = false }) {
  const fields = Object.values(profiles).map((profile) => ({
    name: `${BOT_EMOJI[profile.id] ?? "🤖"} ${profile.label} · ${prefixes[profile.id] ? `préfixe \`${prefixes[profile.id]}\` ou /` : "commandes /"}`,
    value: `${publicMode ? (PUBLIC_PROFILE_SUMMARIES[profile.id] ?? "Services accessibles aux membres") : profile.summary}\n${(commands[profile.id] ?? []).length} commande(s)`.slice(0, 1024),
  }));
  return {
    title: "📖 Aide · toutes les commandes",
    description: publicMode
      ? "Choisis un service dans le menu pour découvrir les commandes accessibles aux membres. Tes accès et quotas personnels sont consultables avec **/aide-perm**."
      : "Choisis un bot dans le menu pour voir ses commandes, ou **Permissions** pour savoir qui peut faire quoi.\nChaque commande existe sur **un seul** bot : avec son préfixe, ou en / partout.",
    fields: fields.slice(0, 25),
    footer: { text: publicMode ? "Commandes accessibles aux membres · consulte /aide-perm pour tes accès" : "⏳ commande à quota · 🔒 permission Discord requise" },
  };
}

/** Page des commandes d'un bot. */
export function botPageEmbed({ botId, page = 0, profiles, prefixes, commands, publicMode = false, memberMode = false }) {
  const list = commands[botId] ?? [];
  const pages = Math.max(1, Math.ceil(list.length / HELP_PAGE_SIZE));
  const current = Math.min(Math.max(0, page), pages - 1);
  const slice = list.slice(current * HELP_PAGE_SIZE, (current + 1) * HELP_PAGE_SIZE);
  const profile = profiles[botId];
  return {
    embed: {
      title: `${BOT_EMOJI[botId] ?? "🤖"} ${profile?.label ?? botId}${pages > 1 ? ` · page ${current + 1}/${pages}` : ""}`,
      description: (slice.length ? slice.map((c) => line(c, botId, prefixes)).join("\n") : "Aucune commande.").slice(0, 4096),
      footer: { text: `${memberMode ? "Seulement les commandes que tu peux utiliser · " : ""}${prefixes[botId] ? `Préfixe ${prefixes[botId]} ou /` : "Slash uniquement"} · ⏳ quota${publicMode ? "" : " · 🔒 permission Discord"}` },
    },
    page: current,
    pages,
  };
}

/** Page « Permissions » : paliers, quotas (tempmute en tête), SYS+, liens vers le guide. */
export function permissionsEmbed({ prefixes, quotas = DEFAULT_QUOTAS, publicMode = false }) {
  if (publicMode) {
    return {
      title: "🔐 Tes permissions et tes quotas",
      description: "Chaque membre peut consulter uniquement ses propres accès avec **/aide-perm**. Le résultat tient compte de ses rôles réels, des autorisations Discord et des quotas actifs. Les permissions du personnel et de l'OWNER ne sont pas détaillées dans ce panneau public.",
    };
  }
  const tiers = MODERATION_TIERS.map((tier) => {
    const parts = ["tempmute", "warn", "kick", "ban"].map((command) => {
      const [max, window] = quotas[command]?.[tier] ?? [0, 0];
      return max ? `${command} ${max}/${formatDurationFr(window)}` : `${command} ⛔`;
    });
    return `**${TIER_LABELS[tier]}** : ${parts.join(" · ")}`;
  });
  const suck = prefixes.suckme ?? "/";
  return {
    title: "🔐 Permissions · qui peut faire quoi",
    description: [
      "**Paliers** : chaque rôle staff reçoit un palier (`/quota palier`). Plus il est petit, plus il a de droits. Le nom du rôle ne donne jamais de droit.",
      `**${TIER_LABELS[0]}** : aucune limite.`,
      ...tiers,
      "",
      "**Tempmute** : `/tempmute membre sanction` applique une sanction prédéfinie (durées réglées par les admins avec `/sanctions`). Il faut le palier 50 % au moins, et chaque palier a son quota par 30 min, partagé entre tous les bots.",
      "**Quotas** : les commandes ⏳ (tempmute, warn, unmute, kick, ban, unban, blacklist, mv) sont comptées pour tous les bots ensemble. `/quota moi` montre ce qu'il te reste.",
      "**SYS+** : gestion des rôles et du système, réservée aux membres SYS+ (`/sysp config permissions` pour le détail). Le gel du staff par l'owner suspend toutes les commandes ⏳.",
      "**🔒 Permission Discord** : certaines commandes demandent en plus Gérer le serveur, Gérer les salons ou Gérer les messages.",
      "",
      `Guide complet des droits : \`${suck}guide\` · pourquoi une commande t'est refusée : \`${suck}pourquoi commande\`.`,
    ].join("\n").slice(0, 4096),
  };
}

export const HELP_TUTORIALS = Object.freeze({
  start: Object.freeze({
    title: "Bien démarrer",
    description: "Découvre comment trouver le bon bot et lancer une commande.",
    steps: Object.freeze([
      { title: "1 · Choisir le bon service", content: "Ouvre `/aide` et sélectionne le bot correspondant à ton besoin. Chaque bot a une mission précise ; le panneau affiche sa description et ses commandes." },
      { title: "2 · Lancer une commande", content: "Les commandes slash commencent par `/`. Certains bots acceptent aussi leur préfixe affiché dans l'aide. Le bot principal fonctionne en slash uniquement." },
      { title: "3 · Lire les indications", content: "Les symboles ⏳ signalent une commande soumise à quota ; 🔒 indique une permission Discord requise. Une commande peut aussi dépendre de ton palier ou de tes accès." },
      { title: "4 · Comprendre un refus", content: "Lis le motif affiché par le bot. Pour les permissions, consulte la rubrique « Permissions et quotas » de l'aide, puis le guide disponible via `/guide` sur SUCK ME." },
      { title: "5 · Continuer", content: "Tu peux relancer ce parcours à tout moment depuis `/aide`. Si tu as besoin d'une intervention du staff, utilise le panneau de support publié sur le serveur." },
    ]),
  }),
  permissions: Object.freeze({
    title: "Comprendre les permissions",
    description: "Comprends les paliers, les quotas et les protections.",
    steps: Object.freeze([
      { title: "1 · Palier et rôle", content: "Les droits de modération dépendent du palier configuré, pas du nom du rôle. Le guide des permissions explique les niveaux et leurs limites." },
      { title: "2 · Quotas partagés", content: "Les commandes marquées ⏳ consomment un quota commun aux bots. Utilise `/quota moi` pour consulter tes limites et ton usage." },
      { title: "3 · Permissions Discord", content: "Un palier ne remplace jamais les permissions natives Discord ni la hiérarchie des rôles. Une action peut être refusée même si ton palier l'autorise." },
    ]),
  }),
  troubleshoot: Object.freeze({
    title: "Dépanner un problème",
    description: "Vérifie les points essentiels avant d'ouvrir un ticket.",
    steps: Object.freeze([
      { title: "1 · Identifier le bon bot", content: "Ouvre `/aide`, sélectionne le service concerné et vérifie la syntaxe exacte de la commande." },
      { title: "2 · Vérifier tes accès", content: "Consulte `/quota moi` pour tes limites et `/guide voir` pour les paliers, permissions et règles d'accès." },
      { title: "3 · Isoler l'erreur", content: "Si le problème persiste, note le nom du bot, la commande exacte, l'heure et le message d'erreur. Évite de relancer la même action en boucle." },
      { title: "4 · Ouvrir un ticket", content: "Utilise le panneau de tickets existant et joins les informations relevées. Ne transmets jamais de token, mot de passe ou secret." },
      { title: "5 · Suivre la résolution", content: "Réponds dans le ticket si le staff demande une précision. Une fois le problème résolu, ferme le ticket avec son bouton." },
    ]),
  }),
  support: Object.freeze({
    title: "Demander de l'aide",
    description: "Prépare une demande claire et protège tes informations.",
    steps: Object.freeze([
      { title: "1 · Trouver le support", content: "Repère le panneau de tickets publié par l'équipe du serveur, puis utilise le bouton d'ouverture. Le système de tickets existant du serveur est réutilisé." },
      { title: "2 · Décrire le problème", content: "Explique ce que tu essayais de faire, la commande utilisée et le message de refus ou d'erreur. N'envoie pas de mot de passe, token ou secret." },
      { title: "3 · Suivre le ticket", content: "Réponds dans le salon privé du ticket et attends la prise en charge. Quand le problème est résolu, utilise le bouton de fermeture." },
    ]),
  }),
});

function mainHelpMenu(view, profiles, customPrefix = HELP_PREFIX, publicMode = false) {
  const options = [
    { label: "Vue d'ensemble", value: "accueil", emoji: "📖", default: !profiles[view.section] && view.section !== "permissions" && view.section !== "tutorials" },
    ...Object.values(profiles).map((profile) => ({ label: profile.label.slice(0, 100), value: profile.id, emoji: BOT_EMOJI[profile.id] ?? "🤖", description: profile.summary.slice(0, 100), default: view.section === profile.id })),
  ];
  if (!publicMode) options.push({ label: "Permissions et quotas", value: "permissions", emoji: "🔐", default: view.section === "permissions" });
  options.push({ label: "Tutoriels interactifs", value: "tutorials", emoji: "🧭", default: view.section === "tutorials" });
  const select = new StringSelectMenuBuilder().setCustomId(`${customPrefix}menu`).setPlaceholder("Choisis un bot ou une rubrique").addOptions(...options);
  return new ActionRowBuilder().addComponents(select);
}

function tutorialControls(userId, tutorialId, page, count, intro = false, customPrefix = HELP_PREFIX) {
  const id = (action, targetPage = page) => `${customPrefix}tutorial:${userId}:${tutorialId}:${action}:${targetPage}`;
  if (intro) return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(id("start", 0)).setLabel("Commencer").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(id("quit", 0)).setLabel("Quitter").setStyle(ButtonStyle.Secondary),
  );
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(id("back", Math.max(0, page - 1))).setLabel("Retour").setStyle(ButtonStyle.Secondary).setDisabled(page === 0),
    new ButtonBuilder().setCustomId(id("next", Math.min(count - 1, page + 1))).setLabel("Suivant").setStyle(ButtonStyle.Primary).setDisabled(page >= count - 1),
    new ButtonBuilder().setCustomId(id("restart", 0)).setLabel("Recommencer").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(id("quit", 0)).setLabel("Quitter").setStyle(ButtonStyle.Danger),
  );
}

/** Page de tutoriel interactive : les boutons restent liés à l'utilisateur qui a ouvert le panneau. */
export function tutorialPayload({ tutorialId = null, page = -1, userId }, ctx, customPrefix = HELP_PREFIX) {
  const tutorialIds = ctx.publicMode ? ["start", "troubleshoot", "support"] : Object.keys(HELP_TUTORIALS);
  const tutorials = Object.fromEntries(tutorialIds.map((id) => [id, HELP_TUTORIALS[id]]));
  const safeTutorialId = tutorialIds.includes(tutorialId) ? tutorialId : null;
  const tutorial = tutorials[safeTutorialId] ?? null;
  const components = [mainHelpMenu({ section: "tutorials" }, ctx.profiles, customPrefix, Boolean(ctx.publicMode))];
  const chooser = new StringSelectMenuBuilder().setCustomId(`${customPrefix}tutorial-menu`).setPlaceholder("Choisis un tutoriel").addOptions(
    ...Object.entries(tutorials).map(([value, item]) => ({ label: item.title, value, description: item.description.slice(0, 100), emoji: "🧭", default: value === safeTutorialId })),
  );
  components.push(new ActionRowBuilder().addComponents(chooser));
  if (!tutorial) {
    return {
      embeds: [{ title: "🧭 Tutoriels interactifs", description: "Choisis un parcours dans le menu ci-dessous. Tu peux avancer, revenir en arrière, recommencer ou quitter à tout moment." }],
      components,
      allowedMentions: { parse: [] },
    };
  }
  if (page < 0) {
    components.push(tutorialControls(userId, tutorialId, -1, tutorial.steps.length, true, customPrefix));
    return {
      embeds: [{ title: `🧭 ${tutorial.title}`, description: `${tutorial.description}\n\n**${tutorial.steps.length} étapes** · Commence quand tu es prêt.` }],
      components,
      allowedMentions: { parse: [] },
    };
  }
  const current = Math.max(0, Math.min(tutorial.steps.length - 1, Number(page) || 0));
  const step = tutorial.steps[current];
  components.push(tutorialControls(userId, tutorialId, current, tutorial.steps.length, false, customPrefix));
  return {
    embeds: [{
      title: `🧭 ${tutorial.title} · étape ${current + 1}/${tutorial.steps.length}`,
      description: `**${step.title}**\n\n${step.content}`,
      footer: { text: "Retour · Suivant · Recommencer · Quitter" },
    }],
    components,
    allowedMentions: { parse: [] },
  };
}

/** Message complet : embed + menu (+ boutons de page ou tutoriel). */
export function helpPayload(view, ctx, customPrefix = HELP_PREFIX) {
  const { profiles } = ctx;
  if (view.section === "tutorials") return tutorialPayload(view, ctx, customPrefix);
  let embed;
  let nav = null;
  if (view.section === "permissions") embed = permissionsEmbed({ ...ctx, publicMode: Boolean(ctx.publicMode) });
  else if (profiles[view.section]) {
    const result = botPageEmbed({ ...ctx, botId: view.section, page: view.page ?? 0 });
    embed = result.embed;
    if (result.pages > 1) {
      nav = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`${customPrefix}${view.section}:${result.page - 1}`).setLabel("◀").setStyle(ButtonStyle.Secondary).setDisabled(result.page === 0),
        new ButtonBuilder().setCustomId(`${customPrefix}${view.section}:${result.page + 1}`).setLabel("▶").setStyle(ButtonStyle.Secondary).setDisabled(result.page >= result.pages - 1),
      );
    }
  } else embed = overviewEmbed(ctx);
  return { embeds: [embed], components: [mainHelpMenu(view, profiles, customPrefix, Boolean(ctx.publicMode)), ...(nav ? [nav] : [])], allowedMentions: { parse: [] } };
}

/** Lit la vue demandée par un composant du panneau ; null si ce n'est pas le nôtre. */
export function helpViewFromInteraction(interaction) {
  const rawId = String(interaction?.customId ?? "");
  const isPublic = rawId.startsWith(PUBLIC_HELP_PREFIX);
  const id = isPublic ? HELP_PREFIX + rawId.slice(PUBLIC_HELP_PREFIX.length) : rawId;
  const decorate = (view) => view && isPublic ? { ...view, public: true } : view;
  if (!id.startsWith(HELP_PREFIX)) return null;
  if (id === HELP_PREFIX + "menu") return decorate({ section: interaction.values?.[0] ?? "accueil", page: 0 });
  if (id === HELP_PREFIX + "tutorial-menu") return decorate({ section: "tutorials", tutorialId: interaction.values?.[0] ?? null, page: -1 });
  if (id.startsWith(HELP_PREFIX + "tutorial:")) {
    const parts = id.split(":");
    const ownerId = parts[2];
    const fourth = parts[3];
    const fifth = parts[4];
    const page = parts[5];
    const actions = new Set(["start", "back", "next", "restart", "quit"]);
    const actionFirst = actions.has(fourth);
    const tutorialId = actionFirst ? fifth : fourth;
    const action = actionFirst ? fourth : fifth;
    if (!ownerId || !HELP_TUTORIALS[tutorialId] || !actions.has(action)) return null;
    return decorate({ section: "tutorials", ownerId, tutorialId, action, page: Number(page) || 0 });
  }
  const [, section, page] = id.split(":");
  return decorate({ section, page: Number(page) || 0 });
}

/** Génère une aide publique limitée aux commandes de découverte, sans catalogue staff. */
export function publicHelpPayload(ctx) {
  const payload = helpPayload({ section: "accueil" }, publicHelpContext(ctx), PUBLIC_HELP_PREFIX);
  // Centre d'aide : question libre à l'assistant (réponse privée, bornée au catalogue et aux pages /knowledge).
  const ask = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(HELP_ASK_BUTTON_ID).setLabel("Poser une question").setEmoji("🤖").setStyle(ButtonStyle.Primary),
  );
  return { ...payload, components: [...payload.components, ask] };
}

/** Publie ou actualise un panneau public par serveur, sans dupliquer le message. */
export async function publishHelpPanel(guild, channel, ctx) {
  if (!guild?.id || !channel?.id || typeof channel.send !== "function") throw new Error("Choisis un salon textuel où le bot peut publier.");
  const existing = db.prepare("SELECT channel_id, message_id FROM help_panel_publications WHERE guild_id=?").get(guild.id);
  if (existing?.channel_id === channel.id) {
    const message = await channel.messages?.fetch?.(existing.message_id).catch(() => null);
    if (message) {
      await message.edit(publicHelpPayload(ctx));
      db.prepare("UPDATE help_panel_publications SET updated_at=? WHERE guild_id=?").run(Date.now(), guild.id);
      return { messageId: message.id, updated: true };
    }
  }
  const message = await channel.send(publicHelpPayload(ctx));
  db.prepare("INSERT INTO help_panel_publications(guild_id,channel_id,message_id,updated_at) VALUES(?,?,?,?) ON CONFLICT(guild_id) DO UPDATE SET channel_id=excluded.channel_id,message_id=excluded.message_id,updated_at=excluded.updated_at")
    .run(guild.id, channel.id, message.id, Date.now());
  return { messageId: message.id, updated: false };
}

/** Les choix du panneau public ouvrent une réponse privée ; les panneaux perso restent édités sur place. */
export async function handleHelpComponent(interaction, ctx) {
  const view = helpViewFromInteraction(interaction);
  if (!view) return false;
  if (view.ownerId && interaction.user?.id !== view.ownerId) {
    await interaction.reply({ content: "Ce tutoriel appartient à une autre session d'aide.", ephemeral: true, allowedMentions: { parse: [] } }).catch(() => {});
    return true;
  }
  let nextView = view;
  if (view.action === "quit") nextView = { section: "accueil" };
  else if (view.action === "start" || view.action === "restart") nextView = { section: "tutorials", tutorialId: view.tutorialId, page: 0, userId: view.ownerId };
  else if (view.action === "back" || view.action === "next") nextView = { section: "tutorials", tutorialId: view.tutorialId, page: view.page, userId: view.ownerId };
  else if (view.section === "tutorials") nextView = { ...view, userId: interaction.user?.id };
  const publicCtx = view.public ? publicHelpContext(ctx) : ctx;
  const payload = helpPayload(nextView, publicCtx, view.public ? PUBLIC_HELP_PREFIX : HELP_PREFIX);
  if (view.public) await interaction.reply({ ...payload, ephemeral: true }).catch(() => {});
  else await interaction.update(payload).catch(() => {});
  return true;
}

/**
 * Centre d'aide en lecture seule : @everyone ne peut plus écrire ni ouvrir de fil dans ce salon,
 * le bot garde l'envoi. Rien d'autre n'est modifié (lecture et boutons restent possibles).
 */
export async function lockHelpChannel(channel, guild, botUserId) {
  const reason = "Centre d'aide en lecture seule (demandé avec /aide-publier)";
  await channel.permissionOverwrites.edit(guild.roles.everyone, {
    SendMessages: false, SendMessagesInThreads: false, CreatePublicThreads: false, CreatePrivateThreads: false, AddReactions: false,
  }, { reason });
  await channel.permissionOverwrites.edit(botUserId, { ViewChannel: true, SendMessages: true, EmbedLinks: true }, { reason });
}
