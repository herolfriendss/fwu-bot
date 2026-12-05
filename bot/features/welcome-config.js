// Messages d'arrivée et de départ réglés depuis Discord (/accueil), décision OWNER du 05/12.
// Le réglage Discord, s'il existe, prend le pas sur celui du site, champ par champ.
// Le message part dès l'arrivée, avant l'acceptation du règlement, et à chaque départ.
import { db } from "../database.js";
import { parsePndOwnerId } from "../pnd-owner-policy.js";
import { isSysPlus } from "../systems/sysplus/permissions.js";
import { buildDeparturePayload, buildWelcomePayload } from "../welcome.js";

const SNOWFLAKE = /^\d{5,25}$/;
const MAX_MESSAGE = 1800;
const MANAGE_GUILD = 1n << 5n;
const ADMINISTRATOR = 1n << 3n;

db.exec(`CREATE TABLE IF NOT EXISTS welcome_local_config (
  guild_id TEXT PRIMARY KEY,
  join_enabled INTEGER,
  join_channel_id TEXT,
  join_message TEXT,
  leave_enabled INTEGER,
  leave_channel_id TEXT,
  leave_message TEXT,
  updated_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL
)`);

export const WELCOME_CONFIG_DENIED = "⛔ Réservé à l'OWNER, aux SYS+ et aux membres qui peuvent gérer le serveur.";

export function canConfigureWelcome(member, settings = null) {
  if (!member?.id) return false;
  if (member.id === parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID)) return true;
  if (isSysPlus(member, settings?.sysPlus?.roleId ?? null)) return true;
  try { return Boolean(member.permissions?.has?.(MANAGE_GUILD) || member.permissions?.has?.(ADMINISTRATOR)); } catch { return false; }
}

export function getLocalWelcome(guildId) {
  if (!SNOWFLAKE.test(String(guildId ?? ""))) return null;
  return db.prepare("SELECT * FROM welcome_local_config WHERE guild_id=?").get(guildId) ?? null;
}

function cleanMessage(value) {
  if (value == null) return null;
  const text = String(value).replace(/\\n/g, "\n").trim().slice(0, MAX_MESSAGE);
  return text || null;
}

/** Enregistre un côté (« join » ou « leave ») ; les champs absents gardent leur valeur. */
export function saveLocalWelcome(guildId, side, { enabled, channelId, message } = {}, actorId, now = Date.now()) {
  if (!SNOWFLAKE.test(String(guildId ?? "")) || !SNOWFLAKE.test(String(actorId ?? ""))) throw new Error("Serveur ou auteur invalide.");
  if (!["join", "leave"].includes(side)) throw new Error("Côté inconnu.");
  if (channelId != null && !SNOWFLAKE.test(String(channelId))) throw new Error("Salon invalide.");
  const current = getLocalWelcome(guildId) ?? {};
  const next = {
    join_enabled: current.join_enabled ?? null, join_channel_id: current.join_channel_id ?? null, join_message: current.join_message ?? null,
    leave_enabled: current.leave_enabled ?? null, leave_channel_id: current.leave_channel_id ?? null, leave_message: current.leave_message ?? null,
  };
  if (enabled != null) next[`${side}_enabled`] = enabled ? 1 : 0;
  if (channelId != null) next[`${side}_channel_id`] = String(channelId);
  const text = cleanMessage(message);
  if (text) next[`${side}_message`] = text;
  db.prepare(`INSERT INTO welcome_local_config(guild_id,join_enabled,join_channel_id,join_message,leave_enabled,leave_channel_id,leave_message,updated_by,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?)
    ON CONFLICT(guild_id) DO UPDATE SET join_enabled=excluded.join_enabled, join_channel_id=excluded.join_channel_id, join_message=excluded.join_message,
      leave_enabled=excluded.leave_enabled, leave_channel_id=excluded.leave_channel_id, leave_message=excluded.leave_message,
      updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
    .run(guildId, next.join_enabled, next.join_channel_id, next.join_message, next.leave_enabled, next.leave_channel_id, next.leave_message, actorId, now);
  return getLocalWelcome(guildId);
}

/** Pur : réglage effectif (format du site) = site, recouvert champ par champ par le réglage Discord. */
export function effectiveWelcome(site, local) {
  const base = site ?? {};
  if (!local) return { ...base };
  const pick = (value, fallback) => (value == null || value === "" ? fallback : value);
  return {
    ...base,
    enabled: local.join_enabled == null ? base.enabled === true : local.join_enabled === 1,
    channelId: pick(local.join_channel_id, base.channelId ?? ""),
    message: pick(local.join_message, base.message ?? ""),
    leaveEnabled: local.leave_enabled == null ? base.leaveEnabled === true : local.leave_enabled === 1,
    leaveChannelId: pick(local.leave_channel_id, base.leaveChannelId ?? ""),
    leaveMessage: pick(local.leave_message, base.leaveMessage ?? ""),
  };
}

export function welcomeFor(guildId, siteSettings) {
  return effectiveWelcome(siteSettings?.welcome ?? null, getLocalWelcome(guildId));
}

function stateText(welcome) {
  const join = welcome.enabled && welcome.channelId ? `✅ dans <#${welcome.channelId}>` : "❌ désactivées";
  const leaveChannel = welcome.leaveChannelId || welcome.channelId;
  const leave = welcome.leaveEnabled && leaveChannel ? `✅ dans <#${leaveChannel}>` : "❌ désactivés";
  return [
    `**Arrivées** : ${join}`,
    `Message : ${welcome.message || "Bienvenue {user} sur **{server}** !"}`,
    `**Départs** : ${leave}`,
    `Message : ${welcome.leaveMessage || "{user} a quitté **{server}**."}`,
    "",
    "Variables : `{user}` `{server}` `{memberCount}` `{accountCreatedAt}` · `\\n` pour un retour à la ligne.",
    "Le message d'arrivée part dès l'arrivée, même avant l'acceptation du règlement.",
  ].join("\n");
}

async function textChannel(guild, channelId) {
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  return channel?.isTextBased?.() ? channel : null;
}

export async function handleWelcomeConfigInteraction(interaction, settings = null) {
  if (!interaction?.isChatInputCommand?.() || interaction.commandName !== "accueil") return false;
  if (!interaction.guild || !interaction.member) {
    await interaction.reply({ content: "Cette commande s'utilise sur un serveur.", ephemeral: true }).catch(() => {});
    return true;
  }
  if (!canConfigureWelcome(interaction.member, settings)) {
    await interaction.reply({ content: WELCOME_CONFIG_DENIED, ephemeral: true }).catch(() => {});
    return true;
  }
  const guildId = interaction.guild.id;
  const action = interaction.options.getSubcommand(false) ?? "etat";
  await interaction.deferReply({ ephemeral: true });
  try {
    if (action === "arrivees" || action === "departs") {
      const side = action === "arrivees" ? "join" : "leave";
      const channel = interaction.options.getChannel?.("salon") ?? null;
      if (!channel?.id) throw new Error("Choisis le salon.");
      const resolved = await textChannel(interaction.guild, channel.id);
      if (!resolved) throw new Error("Ce salon n'est pas un salon textuel accessible au bot.");
      saveLocalWelcome(guildId, side, { enabled: true, channelId: channel.id, message: interaction.options.getString("message") }, interaction.user.id);
      const welcome = welcomeFor(guildId, settings);
      await interaction.editReply({ content: `✅ ${side === "join" ? "Message d'arrivée activé" : "Message de départ activé"}.\n\n${stateText(welcome)}`, allowedMentions: { parse: [] } });
      return true;
    }
    if (action === "desactiver") {
      const which = interaction.options.getString("quoi") ?? "les-deux";
      if (which !== "departs") saveLocalWelcome(guildId, "join", { enabled: false }, interaction.user.id);
      if (which !== "arrivees") saveLocalWelcome(guildId, "leave", { enabled: false }, interaction.user.id);
      await interaction.editReply({ content: `✅ Désactivé.\n\n${stateText(welcomeFor(guildId, settings))}`, allowedMentions: { parse: [] } });
      return true;
    }
    if (action === "test") {
      const welcome = welcomeFor(guildId, settings);
      const sent = [];
      const join = buildWelcomePayload(interaction.member, welcome);
      if (join) {
        const channel = await textChannel(interaction.guild, welcome.channelId);
        if (channel && await channel.send(join).then(() => true, () => false)) sent.push(`arrivée dans <#${welcome.channelId}>`);
      }
      const leave = buildDeparturePayload(interaction.member, welcome);
      if (leave) {
        const channel = await textChannel(interaction.guild, leave.channelId);
        if (channel && await channel.send(leave.payload).then(() => true, () => false)) sent.push(`départ dans <#${leave.channelId}>`);
      }
      await interaction.editReply({ content: sent.length ? `✅ Aperçu envoyé : ${sent.join(" · ")} (avec toi comme exemple).` : "ℹ️ Rien à envoyer : active d'abord les arrivées ou les départs, ou vérifie que le bot peut écrire dans le salon.", allowedMentions: { parse: [] } });
      return true;
    }
    await interaction.editReply({ content: stateText(welcomeFor(guildId, settings)), allowedMentions: { parse: [] } });
  } catch (error) {
    await interaction.editReply({ content: `❌ ${error instanceof Error ? error.message : "Réglage impossible."}`, allowedMentions: { parse: [] } }).catch(() => {});
  }
  return true;
}
