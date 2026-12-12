// Mission 04 B-12 : couche des commandes slash (enregistrement, aide, commandes cœur et
// enregistrées, panneau) extraite de bot/index.js sans changement de comportement.
// Les valeurs propres au processus arrivent par ctx ; les fonctions sont rendues à index.js.
import { COMMAND_FAMILIES, familyHelpPath } from "../command-families.js";
import { ACTIVE_BOT_PROFILE_IDS, BOT_PROFILES, PANEL_LAYOUTS, RETIRED_SLASH_COMMANDS, formatRelayLossLine, isBridgedPrefixCommand, slashCommandNamesForProfile, slashCommandOwner, slashRegistrationBody, slashRegistrationPlan, staffCommandsHidden } from "../bot-runtime.js";
import { isFavorite as isPanelFavorite, listShortcuts, recordRecent, toggleFavorite } from "../command-panel-store.js";
import { panelLayoutFor } from "../command-panel.js";
import { CONTEXT_MENUS, contextMenuBody, contextMenusFor } from "../context-menus.js";
import { commandsByBot, helpAudienceAllows, helpPayload, lockHelpChannel, memberHelpContext, publishHelpPanel } from "../features/help-panel.js";
import { commandDetailEmbed, familyDetailEmbed, invocationOf, personalHelpPages, personalHelpPayload, resolveHelpCommand } from "../features/personal-help.js";
import { REPORT_CONTEXT_COMMAND, reportButtons } from "../guard/report-message.js";
import { helpPublishRefusal } from "../help-publish-policy.js";
import { logEvent } from "../log-events.js";
import { monobotRegistrationPlan, monobotSlashPaths } from "../monobot-runtime.js";
import { parsePndOwnerId } from "../pnd-owner-policy.js";
import { menuifyPayload, slashifyPayload } from "../prefix-to-slash.js";
import { installReplyLayer } from "../reply-layer.js";
import { STAFF_ONLY_MESSAGE, isServerStaff } from "../server-staff.js";
import { formatQuotaStatus, quotaStatusForUser } from "../shared/quotas.js";
import { TIER_LABELS, memberTier } from "../shared/tiers.js";
import { isAdminPlus, isSysPlus } from "../systems/sysplus/permissions.js";
import { PermissionFlagsBits, REST } from "discord.js";

/** ctx : accès différés à l'état de bot/index.js (23 noms). */
export function createSlashLayer(client, ctx) {
// Fusionne les commandes de ce bot une par une (jamais de PUT global : les commandes créées
// depuis le tableau de bord ou par d'autres outils sont conservées).
function registerSlashCommands() {
  const rest = new REST({ version: "10" }).setToken(ctx.DISCORD_TOKEN);
  const commandRoute = `/applications/${client.application.id}/commands`;
  return (async () => {
    const existing = await rest.get(commandRoute);
    const byName = new Map(
      (Array.isArray(existing) ? existing : [])
        .filter((command) => typeof command?.name === "string" && typeof command?.id === "string")
        .map((command) => [command.name, command]),
    );
    // Validate the full plan before deleting or changing existing commands. A
    // catalogue over Discord's root limit must keep the last known-good surface
    // intact instead of silently publishing a partial set.
    const plan = ctx.MONOBOT
      ? monobotRegistrationPlan({ monobotCommands: ctx.monobotModule.MONOBOT_SLASH_COMMANDS, legacyCommands: [...ctx.SLASH_COMMANDS, ...ctx.EXTRA_SLASH_COMMANDS], retired: RETIRED_SLASH_COMMANDS })
      : slashRegistrationPlan(ctx.RUNTIME, ctx.SLASH_COMMANDS, ctx.EXTRA_SLASH_COMMANDS, 100, ctx.hostedList());
    if (plan.skipped.length) {
      ctx.record("slash_commands_over_limit");
      console.error(`❌ ${ctx.BOT_LABEL} : enregistrement slash annulé ; ${plan.skipped.length} commande(s) dépassent la limite Discord de 100 : ${plan.skipped.join(", ")}`);
      return;
    }
    // /vocal-panel was folded into /voc vocal-panel to make room for the new
    // /anti-moove root command without exceeding Discord's 100-root limit.
    // Retire only this known first-party duplicate; preserve dashboard commands.
    const retiredRootCommands = ["vocal-panel"];
    for (const name of retiredRootCommands) {
      const legacy = byName.get(name);
      if (!legacy) continue;
      await rest.delete(`${commandRoute}/${legacy.id}`);
      byName.delete(name);
    }
    // Each application registers only its own commands (FWU: every domain not
    // delegated yet). Commands moved to a dedicated bot are retired one by one.
    const failed = [];
    for (const name of plan.retire) {
      const moved = byName.get(name);
      if (!moved) continue;
      try {
        await rest.delete(`${commandRoute}/${moved.id}`);
        byName.delete(name);
      } catch { failed.push(`-${name}`); }
    }
    // One refused command (invalid definition, rate limit…) no longer stops the
    // registration of all the commands after it (cause of a missing /tempmute).
    for (const command of plan.register) {
      const current = byName.get(command.name);
      try {
        const body = slashRegistrationBody(command, ctx.toDiscordCommand, ctx.STAFF_COMMAND_VISIBILITY);
        if (current) await rest.patch(`${commandRoute}/${current.id}`, { body });
        else await rest.post(commandRoute, { body });
      } catch (error) {
        failed.push(command.name);
        console.error(`❌ ${ctx.BOT_LABEL} : /${command.name} refusée par Discord (${error?.code ?? error?.status ?? error?.name ?? "erreur"}).`);
      }
    }
    // GUARD : menu clic droit « Signaler au staff » (commande de message, hors catalogue slash).
    if (ctx.RUNTIME.profile === "guard" || ctx.MONOBOT) {
      const menu = byName.get(REPORT_CONTEXT_COMMAND.name);
      try {
        if (menu) await rest.patch(`${commandRoute}/${menu.id}`, { body: REPORT_CONTEXT_COMMAND });
        else await rest.post(commandRoute, { body: REPORT_CONTEXT_COMMAND });
      } catch { failed.push(REPORT_CONTEXT_COMMAND.name); }
    }
    // Menus clic droit de ce bot (et des bots hébergés) ; ceux des autres bots sont retirés.
    if (!ctx.MONOBOT) {
      const carried = contextMenusFor(ctx.RUNTIME.profile, ctx.hostedList());
      const catalogue = [...ctx.SLASH_COMMANDS, ...ctx.EXTRA_SLASH_COMMANDS];
      for (const menu of carried) {
        const definition = catalogue.find((entry) => entry.name === menu.command);
        if (!definition) continue;
        const body = contextMenuBody(menu, ctx.registeredMemberPermissions(definition, { hideStaff: staffCommandsHidden(process.env) }));
        const current = (Array.isArray(existing) ? existing : []).find((entry) => entry.name === menu.name && entry.type === menu.type);
        try {
          if (current) await rest.patch(`${commandRoute}/${current.id}`, { body });
          else await rest.post(commandRoute, { body });
        } catch { failed.push(menu.name); }
      }
      for (const menu of CONTEXT_MENUS) {
        if (carried.some((entry) => entry.name === menu.name && entry.type === menu.type)) continue;
        const stale = (Array.isArray(existing) ? existing : []).find((entry) => entry.name === menu.name && entry.type === menu.type);
        if (stale) await rest.delete(`${commandRoute}/${stale.id}`).catch(() => failed.push(`-${menu.name}`));
      }
    }
    ctx.lastSlashRegistration = { at: Date.now(), registered: plan.register.length - failed.filter((name) => !name.startsWith("-")).length, failed };
    if (failed.length) throw new Error("partial");
    console.log(`✅ ${ctx.BOT_LABEL} : ${plan.register.length} commandes slash enregistrées.`);
  })()
    .then(() => ctx.record("slash_commands_registered"))
    .catch(() => ctx.record("slash_commands_registration_error"));
}

/** Help groups limited to the commands this application registers. */
function commandGroupsForThisBot() {
  const registered = ctx.RUNTIME.profile === "fwu"
    ? new Set([...ctx.SLASH_COMMANDS, ...ctx.EXTRA_SLASH_COMMANDS].map((command) => command.name))
    : new Set(slashRegistrationPlan(ctx.RUNTIME, ctx.SLASH_COMMANDS, ctx.EXTRA_SLASH_COMMANDS, 100, ctx.hostedList()).register.map((command) => command.name));
  const groups = new Map();
  for (const group of ctx.slashCommandsByCategory()) groups.set(group.category, group.commands.filter((command) => registered.has(command.name)));
  for (const command of ctx.EXTRA_SLASH_COMMANDS) {
    if (!registered.has(command.name)) continue;
    groups.set(command.category, [...(groups.get(command.category) ?? []), command]);
  }
  return [...groups.entries()].filter(([, commands]) => commands.length).map(([category, commands]) => ({ category, commands }));
}

/** Signalement d'un membre → logs de modération, avec les boutons Supprimer / Mute / Ignorer. */
async function reportToStaff(guild, report) {
  await logEvent(guild, ctx.settings[guild.id], {
    category: "moderation", action: "message_report", severity: "warning", actorId: report.reporter_id, targetId: report.author_id,
    title: `🚩 Signalement #${report.id}`, link: report.url,
    details: `Auteur : <@${report.author_id}>\nSignalé par : <@${report.reporter_id}>\nSalon : <#${report.channel_id}>${report.reason ? `\nRaison : ${report.reason}` : ""}\n\n> ${String(report.excerpt ?? "").replace(/\n/g, "\n> ")}`,
  }, { components: reportButtons(guild.id, report.id) });
}

let helpCommands = null;
/** Données du panneau d'aide : profils, préfixes réels, commandes de chaque bot. */
function helpContext() {
  if (!helpCommands) {
    const paths = ctx.MONOBOT ? monobotSlashPaths(ctx.monobotModule.MONOBOT_SLASH_ROUTES) : null;
    helpCommands = commandsByBot([...ctx.SLASH_COMMANDS, ...ctx.EXTRA_SLASH_COMMANDS], slashCommandOwner, { slashPathOf: paths ? (name) => paths.get(name) ?? null : familyHelpPath });
  }
  // Jamais « FWU » dans Discord : le bot principal s'affiche « Bot principal ».
  const profiles = Object.fromEntries(Object.entries(BOT_PROFILES).map(([id, profile]) => [id, id === "fwu" ? { ...profile, label: "Bot principal", summary: String(profile.summary ?? "").replace(/FWU\s*/g, "") } : profile]));
  return { profiles, prefixes: ctx.BOT_PREFIXES, commands: helpCommands };
}

/** Accès d'un membre (OWNER, SYS+, ADMIN+…) et filtre « peut-il voir cette commande ? ». */
function memberHelpAccess(interaction) {
  const member = interaction?.member;
  const userId = interaction?.user?.id;
  if (!interaction?.guild || !member?.roles?.cache || !member?.permissions?.has) return null;
  const guildSettings = ctx.settings[interaction.guildId] ?? {};
  const ownerId = parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID);
  const has = (flag) => { try { return Boolean(member.permissions.has(flag)); } catch { return false; } };
  const access = {
    owner: Boolean(ownerId && userId === ownerId),
    guildOwner: userId === interaction.guild.ownerId,
    sysPlus: isSysPlus(member, guildSettings.sysPlus?.roleId ?? null),
    adminPlus: isAdminPlus(member, guildSettings.sysPlus?.roleId ?? null, guildSettings.adminPlus?.roleId ?? null),
    whitelist: Boolean(guildSettings.sysPlus?.whitelistRoleId && member.roles.cache.has(guildSettings.sysPlus.whitelistRoleId)),
    admin: has(PermissionFlagsBits.Administrator) || has(PermissionFlagsBits.ManageGuild),
    staff: isServerStaff(member, guildSettings),
  };
  const definitions = new Map([...ctx.SLASH_COMMANDS, ...ctx.EXTRA_SLASH_COMMANDS].map((definition) => [definition.name, definition]));
  const canSee = (name, description) => {
    const definition = definitions.get(name);
    return (!definition || panelCanSee(definition, member, userId)) && helpAudienceAllows(description ?? definition?.description, access);
  };
  return { member, userId, access, canSee };
}

/** /aide commande:<nom> : fiche d'une commande que ce membre peut voir ; sinon refus neutre (rien n'est révélé). */
function commandDetailReply(interaction, asked) {
  const unknown = { content: "ℹ️ Commande inconnue ou non accessible avec tes rôles actuels. `/aide` liste tes commandes." };
  const scope = memberHelpAccess(interaction);
  const definitions = new Map([...ctx.SLASH_COMMANDS, ...ctx.EXTRA_SLASH_COMMANDS].map((definition) => [definition.name, definition]));
  const found = resolveHelpCommand(asked, definitions, COMMAND_FAMILIES);
  if (!found) return unknown;
  const visible = (name) => (scope ? scope.canSee(name) : panelCanSee(definitions.get(name) ?? {}, interaction.member, interaction.user?.id));
  if (found.family) {
    const members = found.family.members.filter((member) => definitions.has(member.legacy) && visible(member.legacy));
    return members.length ? { embeds: [familyDetailEmbed(found.family, members)] } : unknown;
  }
  const definition = definitions.get(found.name);
  if (!visible(found.name)) return unknown;
  const bits = ctx.registeredMemberPermissions(definition, { hideStaff: staffCommandsHidden(process.env) });
  const permissionText = bits && BigInt(bits) !== 0n ? "Permission Discord requise pour la voir dans la liste des commandes." : null;
  return { embeds: [commandDetailEmbed(definition, { path: found.path, legacySub: found.legacySub, permissionText })] };
}

/** « =help » et « /aide » : seulement les commandes que ce membre peut utiliser (filtre d'affichage). */
function helpContextFor(interaction) {
  const base = helpContext();
  const scope = memberHelpAccess(interaction);
  if (!scope) return base;
  return memberHelpContext(base, (name, command) => scope.canSee(name, command.description));
}

const BOT_HELP_EMOJI = Object.freeze({ fwu: "🛡️", guard: "🚨", fdpdlavoc: "🎧", suckme: "✨", fisc: "💰", investplus: "📈", social: "💬", event: "🎉", dispatch: "📨", arcade: "🎮", authority: "📜" });

/** Fiche =help d'un membre : identité, rôle, quotas, puis ses commandes bot par bot. */
async function personalHelpFor(interaction) {
  const scope = memberHelpAccess(interaction);
  if (!scope) return null;
  const { member, access } = scope;
  let tier = null;
  let quotaText = "⏳ Quotas indisponibles pour le moment.";
  try {
    tier = await memberTier(member);
    quotaText = formatQuotaStatus(await quotaStatusForUser({ guildId: interaction.guildId, userId: interaction.user.id, tier }), tier == null ? "" : (TIER_LABELS[tier] ?? `palier ${tier}`));
  } catch {
    // Jamais de quotas inventés si la base centrale est indisponible.
  }
  const identities = [
    access.owner ? "👑 OWNER" : null,
    access.guildOwner ? "🏠 Propriétaire du serveur" : null,
    access.sysPlus ? "⭐ SYS+" : null,
    access.adminPlus && !access.sysPlus ? "🛠️ ADMIN+" : null,
    access.whitelist ? "📃 WHITELIST" : null,
    access.staff && !access.sysPlus && !access.adminPlus ? "👮 Staff" : null,
  ].filter(Boolean);
  const highest = member.roles?.highest && member.roles.highest.id !== interaction.guildId ? `<@&${member.roles.highest.id}>` : "Aucun rôle";
  const roleCount = Math.max(0, (member.roles?.cache?.size ?? 1) - 1);
  // Le bot qui répond d'abord, puis les autres.
  const profiles = [...ACTIVE_BOT_PROFILE_IDS].filter((id) => BOT_PROFILES[id]).sort((a, b) => (b === ctx.RUNTIME.profile) - (a === ctx.RUNTIME.profile));
  const sections = profiles.map((profile) => {
    const owned = slashCommandNamesForProfile(profile).filter((name) => !["aide", "status", "menu"].includes(name));
    const visible = owned.filter((name) => scope.canSee(name));
    const shortcuts = new Set(owned);
    const prefix = ctx.BOT_PREFIXES[profile] ?? null;
    const form = (name) => invocationOf(name, {
      registered: !ctx.MONOBOT && shortcuts.has(name),
      prefix: profile === "fwu" ? (name === "sysp" ? prefix : null) : (isBridgedPrefixCommand(profile, name) ? prefix : null),
    });
    const layout = PANEL_LAYOUTS[profile];
    const placed = new Set();
    const categories = (layout?.categories ?? []).map((category) => {
      const commands = category.commands.filter((name) => visible.includes(name) && !placed.has(name));
      commands.forEach((name) => placed.add(name));
      return { label: category.label, emoji: category.emoji, commands: commands.map(form) };
    });
    const rest = visible.filter((name) => !placed.has(name));
    if (rest.length) categories.push({ label: layout ? "Autres" : "Commandes", emoji: "📋", commands: rest.map(form) });
    // Jamais « FWU » dans Discord : le bot principal s'appelle « Bot principal ».
    return { label: profile === "fwu" ? "Bot principal" : BOT_PROFILES[profile].label, emoji: BOT_HELP_EMOJI[profile], categories };
  }).filter((section) => section.categories.some((category) => category.commands.length));
  return personalHelpPages({
    name: member.displayName ?? interaction.user.username,
    avatarUrl: member.displayAvatarURL?.({ size: 128 }) ?? interaction.user.displayAvatarURL?.({ size: 128 }) ?? null,
    roleText: `${highest}${roleCount > 1 ? ` · ${roleCount} rôles au total` : ""}`,
    accessText: identities.length ? identities.join(" · ") : "Membre",
    tierText: tier == null ? "Aucun palier de modération" : `Palier : **${TIER_LABELS[tier] ?? tier}**`,
    quotaText,
  }, sections);
}

async function handleCoreSlashInteraction(interaction) {
  if (!interaction.isChatInputCommand()) return false;

  const command = interaction.commandName;

  if (command === "status") {
    const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(ctx.startedAt)) / 1000));
    const uptime = `${Math.floor(seconds / 86400)}j ${Math.floor(seconds / 3600) % 24}h ${Math.floor(seconds / 60) % 60}min`;
    await interaction.reply({
      content: `🟢 **${ctx.BOT_LABEL} est en ligne**\nConnexion Discord : ${client.isReady() ? "Connecté" : "Déconnecté"}\nSynchronisation : ${ctx.lastSync ? "Opérationnelle" : "En attente"}\nTemps de fonctionnement : ${uptime}\n${formatRelayLossLine()}`,
      ephemeral: true,
    });
    return true;
  }

  if (command === "aide-publier") {
    const guild = interaction.guild;
    const channel = guild ? interaction.options.getChannel("salon", true) : null;
    const refusal = helpPublishRefusal({
      isFwu: ctx.IS_FWU,
      guild,
      userId: interaction.user.id,
      configuredOwnerId: parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID),
      memberPermissions: interaction.memberPermissions,
      channel,
      botPermissions: channel?.permissionsFor?.(client.user) ?? null,
    });
    if (refusal) {
      await interaction.reply({ content: refusal, ephemeral: true, allowedMentions: { parse: [] } });
      return true;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const result = await publishHelpPanel(guild, channel, helpContext());
      const url = `https://discord.com/channels/${guild.id}/${channel.id}/${result.messageId}`;
      // Centre d'aide en lecture seule (option) : les membres lisent et cliquent, sans écrire.
      let lockLine = "";
      if (interaction.options.getBoolean("lecture_seule", false) === true) {
        const locked = await lockHelpChannel(channel, guild, client.user.id).then(() => true).catch(() => false);
        lockLine = locked ? "\n🔒 Salon en lecture seule : les membres lisent et utilisent les boutons, sans écrire." : "\n⚠️ Lecture seule non appliquée : il me faut « Gérer les salons » et « Gérer les permissions » sur ce salon.";
      }
      await interaction.editReply({ content: `✅ Panneau d'aide ${result.updated ? "actualisé" : "publié"} dans <#${channel.id}>. [Ouvrir le panneau](${url})${lockLine}` });
    } catch (error) {
      console.error("[help-panel] publication failed:", error instanceof Error ? error.message : "unknown error");
      await interaction.editReply({ content: "❌ Publication impossible. Vérifie les permissions du salon et réessaie." });
    }
    return true;
  }

  if (command === "aide-perm") {
    if (!interaction.guild) {
      await interaction.reply({ content: "Cette commande doit être utilisée sur un serveur.", ephemeral: true });
      return true;
    }
    let member = interaction.member;
    if (!member?.roles?.cache || !member?.permissions?.has) {
      member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    }
    if (!member) {
      await interaction.reply({ content: "Impossible de lire tes rôles et permissions actuels. Réessaie dans un instant.", ephemeral: true });
      return true;
    }
    const guildSettings = ctx.settings[interaction.guildId] ?? {};
    const ownerId = parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID);
    const isConfiguredOwner = Boolean(ownerId && interaction.user.id === ownerId);
    const isGuildOwner = interaction.user.id === interaction.guild.ownerId;
    const sysPlus = isSysPlus(member, guildSettings.sysPlus?.roleId ?? null);
    const adminPlus = isAdminPlus(member, guildSettings.sysPlus?.roleId ?? null, guildSettings.adminPlus?.roleId ?? null);
    const whitelist = Boolean(guildSettings.sysPlus?.whitelistRoleId && member.roles.cache.has(guildSettings.sysPlus.whitelistRoleId));
    let tier = null;
    let quotaText = "⏳ Quotas indisponibles pour le moment. Les commandes à quota restent protégées si la base est inaccessible.";
    try {
      tier = await memberTier(member);
      quotaText = formatQuotaStatus(await quotaStatusForUser({ guildId: interaction.guildId, userId: interaction.user.id, tier }), tier == null ? "" : (TIER_LABELS[tier] ?? `palier ${tier}`));
    } catch {
      // Ne jamais inventer de quotas si la base centrale est indisponible.
    }
    const nativePermissions = [
      [PermissionFlagsBits.Administrator, "Administrateur"],
      [PermissionFlagsBits.ManageGuild, "Gérer le serveur"],
      [PermissionFlagsBits.ManageChannels, "Gérer les salons"],
      [PermissionFlagsBits.ManageMessages, "Gérer les messages"],
      [PermissionFlagsBits.ModerateMembers, "Modérer les membres"],
      [PermissionFlagsBits.KickMembers, "Expulser"],
      [PermissionFlagsBits.BanMembers, "Bannir"],
    ].filter(([permission]) => member.permissions.has(permission)).map(([, label]) => label);
    const heldRoles = [...member.roles.cache.values()].filter((role) => role.id !== interaction.guildId).slice(0, 12).map((role) => `<@&${role.id}>`);
    const identities = [
      isConfiguredOwner ? "OWNER technique" : null,
      isGuildOwner ? "Propriétaire du serveur" : null,
      sysPlus ? "SYS+" : null,
      adminPlus ? "ADMIN+" : null,
      whitelist ? "WHITELIST" : null,
    ].filter(Boolean);
    const tierLabel = tier == null ? "Aucun palier de modération attribué" : (TIER_LABELS[tier] ?? `Palier ${tier}`);
    const embed = {
      title: "🔐 Tes rôles et permissions",
      description: `Cette fiche ne concerne que ton compte et reflète les droits actuellement détectés sur ce serveur.\n\n**Accès applicatifs** : ${identities.length ? identities.join(" · ") : "Membre"}\n**Palier de modération** : ${tierLabel}\n**Permissions Discord natives** : ${nativePermissions.length ? nativePermissions.join(", ") : "Aucune permission spéciale détectée"}\n**Rôles détenus** : ${heldRoles.length ? heldRoles.join(" ") : "Aucun rôle supplémentaire"}`,
      fields: [
        { name: "Tes quotas", value: quotaText.slice(0, 1024) },
        { name: "À savoir", value: "Les rôles de classement et les rangs temporaires ne donnent pas de droits de modération. SYS+ et ADMIN+ restent soumis à leurs périmètres propres. Pour demander un accès, contacte le staff." },
      ],
      footer: { text: "Les droits sensibles ne sont jamais accordés par le classement d'activité." },
    };
    await interaction.reply({ embeds: [embed], ephemeral: true, allowedMentions: { parse: [] } });
    return true;
  }

  if (command === "aide") {
    const asked = interaction.options?.getString?.("commande", false);
    if (asked) {
      await interaction.reply({ ...commandDetailReply(interaction, asked), ephemeral: true, allowedMentions: { parse: [] } });
      return true;
    }
    // Décision OWNER du 05/12 : fiche personnelle (rôle, quotas, commandes accessibles par bot).
    const pages = interaction.guild ? await personalHelpFor(interaction).catch(() => null) : null;
    if (pages) {
      await interaction.reply({ content: `${ctx.IS_FWU ? "🤖 **Commandes du bot principal**" : `🤖 **Commandes de ${ctx.BOT_LABEL}**`} · ta fiche personnelle`, ...personalHelpPayload(pages, 0, interaction.user.id), ephemeral: true });
      return true;
    }
    // Hors serveur ou rôles illisibles : ancien panneau, commandes de CE bot.
    await interaction.reply({ content: `${ctx.IS_FWU ? "🤖 **Commandes du bot principal**" : `🤖 **Commandes de ${ctx.BOT_LABEL}**`}\n📋 \`/menu\` : toutes les commandes de ce bot, rangées par catégorie, avec un formulaire guidé.`, ...helpPayload({ section: ctx.RUNTIME.profile }, helpContextFor(interaction)), ephemeral: true });
    return true;
  }

  if (command === "salut") {
    await interaction.reply({ content: `👋 Salut ${interaction.user} ! Ravi de te voir !` });
    return true;
  }

  if (command === "sondage") {
    if (!isServerStaff(interaction.member, ctx.settings[interaction.guildId])) {
      await interaction.reply({ content: STAFF_ONLY_MESSAGE, ephemeral: true });
      return true;
    }
    const question = interaction.options.getString("question", true);
    const options = [1, 2, 3, 4, 5]
      .map((n) => interaction.options.getString(`option_${n}`))
      .filter(Boolean);
    const emojis = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];

    const content = `📊 **${question}**\n\n${options.map((option, i) => `${emojis[i]} ${option}`).join("\n")}\n\nVote avec les réactions ci-dessus !`;
    await interaction.reply({ content, allowedMentions: { parse: [] } });

    try {
      const message = await interaction.fetchReply();
      for (let i = 0; i < options.length; i++) {
        await message.react(emojis[i]);
      }
    } catch {
      // Enrich the poll message itself rather than posting a separate notice under it.
      await interaction.editReply({
        content: "⚠️ Sondage publié sans réactions : vérifie ma permission « Ajouter des réactions ».",
      }).catch(() => {});
    }
    return true;
  }

  if (command === "info-serveur") {
    if (!interaction.guild) {
      await interaction.reply({ content: "Cette commande doit être utilisée sur un serveur.", ephemeral: true });
      return true;
    }

    const guild = interaction.guild;
    const owner = await guild.fetchOwner().catch(() => null);

    await interaction.reply({
      content: `📊 **Informations du serveur : ${guild.name}**\n👑 Propriétaire : ${owner?.user.tag ?? "Inconnu"}\n👥 Membres : ${guild.memberCount}\n💬 Salons : ${guild.channels.cache.size}\n🎭 Rôles : ${guild.roles.cache.size}\n📅 Créé le : ${guild.createdAt.toLocaleDateString("fr-FR")}`,
      allowedMentions: { parse: [] },
    });
    return true;
  }

  if (command === "clear") {
    if (!interaction.guild || !interaction.channel || typeof interaction.channel.bulkDelete !== "function") {
      await interaction.reply({ content: "Cette commande doit être utilisée dans un salon textuel d'un serveur.", ephemeral: true });
      return true;
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      await interaction.reply({ content: "🔒 Tu dois avoir la permission Gérer les messages.", ephemeral: true });
      return true;
    }

    const botMember = interaction.guild.members.me;
    if (!botMember?.permissionsIn(interaction.channel).has(PermissionFlagsBits.ManageMessages)) {
      await interaction.reply({ content: "Je n'ai pas la permission Gérer les messages dans ce salon.", ephemeral: true });
      return true;
    }

    const amount = interaction.options.getInteger("nombre", true);
    await interaction.deferReply({ ephemeral: true });

    try {
      let deletedCount = 0;

      if (amount === 1) {
        const messages = await interaction.channel.messages.fetch({ limit: 1 });
        const latest = messages.first();
        if (latest) {
          await latest.delete();
          deletedCount = 1;
        }
      } else {
        const deleted = await interaction.channel.bulkDelete(amount, true);
        deletedCount = deleted.size;
      }

      await interaction.editReply(`🧹 ${deletedCount} message(s) supprimé(s). Les messages datant de plus de 14 jours ne peuvent pas être supprimés en masse.`);
    } catch {
      await interaction.editReply("Impossible de supprimer les messages. Vérifie mes permissions et réessaie.");
    }
    return true;
  }

  return false;
}

/** Dashboard-created slash commands are answered from the shared server table. */
async function handleSavedSlashCommand(interaction) {
  if (!interaction.isChatInputCommand() || interaction.replied || interaction.deferred) return false;
  if (!interaction.guildId) {
    await interaction.reply({
      content: "Les commandes personnalisées sont disponibles uniquement dans un serveur autorisé.",
      ephemeral: true,
      allowedMentions: { parse: [] },
    }).catch(() => {});
    return true;
  }
  let data;
  try {
    const res = await fetch(ctx.API, {
      method: "POST",
      headers: { ...ctx.AUTH, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        action: "custom-command",
        guildId: interaction.guildId,
        applicationId: client.application.id,
        name: interaction.commandName,
        permissions: interaction.memberPermissions?.bitfield.toString() ?? "0",
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch {
    ctx.record("interaction_error");
    return false;
  }
  if (!data?.found) {
    await interaction.reply({
      content: "Commande inconnue. Mets à jour les commandes depuis le panneau de configuration.",
      ephemeral: true,
    }).catch(() => {});
    return true;
  }
  if (!data.allowed) {
    await interaction.reply({ content: "Tu n’as pas la permission d’utiliser cette commande.", ephemeral: true }).catch(() => {});
    return true;
  }
  await interaction.reply({
    content: String(data.content ?? "").slice(0, 2000),
    allowedMentions: { parse: [] },
    ephemeral: !!data.ephemeral,
  }).catch(() => {});
  return true;
}

/** Every answer to a slash command points to slash commands, never to the former "=" ones. */
// Couche de réponses centrale (reply-layer.js) : visibilité, embed, suppression des refus.
function slashifyInteractionReplies(interaction) {
  installReplyLayer(interaction, { bot: ctx.RUNTIME.profile, transform: (payload) => menuifyPayload(slashifyPayload(payload), ctx.MENU_ONLY_COMMANDS) });
}

/** Permissions par défaut qu'aurait appliquées Discord : l'OWNER voit tout. */
function panelCanSee(definition, member, userId) {
  const bits = ctx.registeredMemberPermissions(definition, { hideStaff: staffCommandsHidden(process.env) });
  if (!bits || BigInt(bits) === 0n) return true;
  if (userId && userId === parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID)) return true;
  try { return Boolean(member?.permissions?.has?.(BigInt(bits))); } catch { return false; }
}

function commandPanelContext(interaction) {
  const catalogue = [...ctx.SLASH_COMMANDS, ...ctx.EXTRA_SLASH_COMMANDS];
  const profiles = ctx.MONOBOT ? [...ACTIVE_BOT_PROFILE_IDS] : [ctx.RUNTIME.profile, ...ctx.hostedList().filter((id) => id !== ctx.RUNTIME.profile)];
  const ownedBy = (profile) => slashCommandNamesForProfile(profile).filter((name) => !["aide", "status", "menu"].includes(name));
  const carried = new Set(profiles.flatMap(ownedBy));
  return {
    label: ctx.IS_FWU ? "Bot principal" : ctx.BOT_LABEL,
    prefix: ctx.OWN_PREFIX ?? "=",
    catalogue,
    carried,
    layout: panelLayoutFor(profiles, { layouts: PANEL_LAYOUTS, ownedBy, catalogue }),
    canSee: (definition) => panelCanSee(definition, interaction.member, interaction.user?.id),
    // Récents et favoris propres à ce membre, ce serveur et ce bot.
    shortcuts: interaction.guildId ? {
      list: () => listShortcuts(interaction.guildId, interaction.user.id, ctx.RUNTIME.profile),
      record: (path) => recordRecent(interaction.guildId, interaction.user.id, ctx.RUNTIME.profile, path),
      toggle: (path) => toggleFavorite(interaction.guildId, interaction.user.id, ctx.RUNTIME.profile, path),
      isFavorite: (path) => isPanelFavorite(interaction.guildId, interaction.user.id, ctx.RUNTIME.profile, path),
    } : null,
  };
}
  return { registerSlashCommands, commandGroupsForThisBot, reportToStaff, helpContextFor, personalHelpFor, handleCoreSlashInteraction, handleSavedSlashCommand, slashifyInteractionReplies, panelCanSee, commandPanelContext };
}
