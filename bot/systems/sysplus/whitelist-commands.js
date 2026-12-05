// WHITELIST (décision 109, OWNER 05/12) : une seule commande, /wl add|temp|remove|list.
// La WHITELIST lève les limites internes (quotas, cooldowns…) et, sur décision OWNER, porte la
// permission Discord « Vidéo » (stream et caméra en vocal) au niveau du rôle. Elle ne donne aucun
// autre droit : ni SYS+, ni ADMIN+, ni permission de modération. Réservée au propriétaire.
import { PermissionFlagsBits } from "discord.js";
import { recordSysPlusAudit } from "./audit.js";
import { canManageWhitelist, isValidWhitelistRole, WHITELIST_ROLE_NAME } from "./whitelist-policy.js";
import {
  forgetTemporaryWhitelist, temporaryWhitelistMap, temporaryWhitelistOf, trackTemporaryWhitelist, whitelistSpan,
} from "./whitelist-temporary.js";

const noMentions = { parse: [] };
const ACTIONS = new Set(["add", "temp", "remove", "list"]);
const ts = (ms) => `<t:${Math.floor(ms / 1000)}:f> (<t:${Math.floor(ms / 1000)}:R>)`;

/** Seule permission Discord portée par le rôle WHITELIST (décision 109). */
export const WHITELIST_ROLE_PERMISSION = PermissionFlagsBits.Stream;

/** Ajoute « Vidéo » au rôle s'il ne l'a pas. Renvoie true si le rôle a été modifié. */
export async function ensureWhitelistStream(role, actorId) {
  if (role.permissions.has(WHITELIST_ROLE_PERMISSION)) return false;
  await role.setPermissions(role.permissions.add(WHITELIST_ROLE_PERMISSION), `WHITELIST : permission Vidéo (stream), décision OWNER ${actorId}`);
  return true;
}

/** Salons vocaux où une permission de salon bloque encore le stream pour ce rôle. */
export function voiceChannelsBlockingStream(guild, role) {
  const blocked = [];
  for (const channel of guild.channels.cache.values()) {
    if (!channel.isVoiceBased?.()) continue;
    const perms = channel.permissionsFor?.(role);
    if (perms && !perms.has(WHITELIST_ROLE_PERMISSION)) blocked.push(channel.id);
  }
  return blocked;
}

function blockedNote(guild, role) {
  const blocked = voiceChannelsBlockingStream(guild, role);
  if (!blocked.length) return "";
  const list = blocked.slice(0, 5).map((id) => `<#${id}>`).join(", ");
  return `\n⚠️ Stream encore bloqué par les réglages de ${blocked.length} salon(s) vocal(aux) : ${list}${blocked.length > 5 ? "…" : ""}. Autorise « Vidéo » pour **WHITELIST** dans ces salons si tu veux qu'il passe partout.`;
}

export async function handleWhitelistInteraction(interaction, settings, { audit = () => {}, now = Date.now() } = {}) {
  if (!interaction.isChatInputCommand?.() || interaction.commandName !== "wl") return false;
  const action = interaction.options.getSubcommand(false);
  if (!ACTIONS.has(action)) return false;
  const guild = interaction.guild;
  if (!guild) {
    await interaction.reply({ content: "Cette commande est réservée à un serveur.", ephemeral: true });
    return true;
  }

  const actor = await guild.members.fetch({ user: interaction.user.id, force: true }).catch(() => null);
  const owner = await guild.fetchOwner().catch(() => null);
  if (!actor || !owner || !canManageWhitelist(actor.id, owner.id, guild.id)) {
    await interaction.reply({ content: "⛔ Seul le propriétaire du serveur peut gérer WHITELIST.", ephemeral: true });
    return true;
  }

  const roleId = settings?.[guild.id]?.sysPlus?.whitelistRoleId;
  const role = roleId ? await guild.roles.fetch(roleId, { force: true }).catch(() => null) : null;
  if (!role || role.name !== WHITELIST_ROLE_NAME) {
    await interaction.reply({ content: "Configure d’abord le rôle exact **WHITELIST** avec `/sysp config whitelist-role`.", ephemeral: true });
    return true;
  }

  if (action === "list") {
    const expiries = temporaryWhitelistMap(guild.id);
    const members = [...role.members.values()];
    const lines = members.slice(0, 50).map((member) => {
      const until = expiries.get(member.id);
      return `• <@${member.id}> — ${until ? `jusqu'au ${ts(until)}` : "permanente"}`;
    });
    await interaction.reply({
      content: `**WHITELIST · ${members.length} membre(s)**\n${lines.join("\n") || "Aucun membre WHITELIST."}${members.length > 50 ? "\n…" : ""}`,
      ephemeral: true,
      allowedMentions: noMentions,
    });
    recordSysPlusAudit(guild.id, actor.id, "whitelist.list", null, { count: members.length });
    return true;
  }

  const targetUser = interaction.options.getUser("membre", true);
  const target = await guild.members.fetch({ user: targetUser.id, force: true }).catch(() => null);
  if (!target) {
    await interaction.reply({ content: "❌ Ce membre ne se trouve pas sur ce serveur.", ephemeral: true });
    return true;
  }
  if (target.user?.bot) {
    await interaction.reply({ content: "❌ La WHITELIST est pour les membres, pas pour les bots (voir `/quota bot`).", ephemeral: true });
    return true;
  }
  const bot = await guild.members.fetchMe({ force: true });
  if (!bot.permissions.has(PermissionFlagsBits.ManageRoles) || !isValidWhitelistRole(role, guild.id, bot.roles.highest.position)) {
    await interaction.reply({ content: "❌ Le bot doit pouvoir gérer le rôle WHITELIST, placé sous son rôle le plus élevé.", ephemeral: true });
    return true;
  }

  if (action === "remove") {
    const hadTemp = Boolean(temporaryWhitelistOf(guild.id, target.id));
    if (!target.roles.cache.has(role.id)) {
      if (hadTemp) forgetTemporaryWhitelist(guild.id, target.id);
      await interaction.reply({ content: "Ce membre n'a pas la WHITELIST.", ephemeral: true });
      return true;
    }
    await target.roles.remove(role, `WHITELIST retirée par le propriétaire ${actor.id}`);
    forgetTemporaryWhitelist(guild.id, target.id);
    recordSysPlusAudit(guild.id, actor.id, "whitelist.remove", target.id, { roleId: role.id });
    audit(guild, "WHITELIST — retrait", `Propriétaire : <@${actor.id}>\nMembre : <@${target.id}>`);
    await interaction.reply({ content: `✅ WHITELIST retirée à <@${target.id}>.`, ephemeral: true, allowedMentions: noMentions });
    return true;
  }

  let seconds = null;
  if (action === "temp") {
    try {
      seconds = whitelistSpan(interaction.options.getString("duree", true));
    } catch (error) {
      await interaction.reply({ content: `❌ ${error.message}`, ephemeral: true });
      return true;
    }
  }

  let streamAdded = false;
  try {
    streamAdded = await ensureWhitelistStream(role, actor.id);
  } catch {
    await interaction.reply({ content: "❌ Impossible d'ajouter la permission Vidéo au rôle WHITELIST (permissions du bot ?). Rien n'a été donné.", ephemeral: true });
    return true;
  }
  if (streamAdded) recordSysPlusAudit(guild.id, actor.id, "whitelist.role_stream", null, { roleId: role.id });

  const already = target.roles.cache.has(role.id);
  if (!already) await target.roles.add(role, `WHITELIST ${seconds ? "temporaire " : ""}attribuée par le propriétaire ${actor.id}`);

  let content;
  if (seconds) {
    const until = trackTemporaryWhitelist({ guildId: guild.id, userId: target.id, roleId: role.id, grantedBy: actor.id, seconds }, now);
    recordSysPlusAudit(guild.id, actor.id, "whitelist.temp", target.id, { roleId: role.id, seconds });
    audit(guild, "WHITELIST — temporaire", `Propriétaire : <@${actor.id}>\nMembre : <@${target.id}>\nFin : ${ts(until)}`);
    content = `✅ WHITELIST ${already ? "désormais temporaire" : "donnée"} à <@${target.id}> jusqu'au ${ts(until)}. Elle sera retirée toute seule.`;
  } else {
    const wasTemp = Boolean(temporaryWhitelistOf(guild.id, target.id));
    forgetTemporaryWhitelist(guild.id, target.id);
    if (already && !wasTemp) {
      await interaction.reply({ content: `Ce membre a déjà la WHITELIST (permanente).${blockedNote(guild, role)}`, ephemeral: true, allowedMentions: noMentions });
      return true;
    }
    recordSysPlusAudit(guild.id, actor.id, "whitelist.add", target.id, { roleId: role.id, fromTemporary: wasTemp });
    audit(guild, "WHITELIST — attribution", `Propriétaire : <@${actor.id}>\nMembre : <@${target.id}>\nDurée : jusqu'à /wl remove`);
    content = `✅ WHITELIST ${wasTemp ? "rendue permanente pour" : "donnée à"} <@${target.id}>, jusqu'à \`/wl remove\`.`;
  }
  await interaction.reply({
    content: `${content}\nElle lève les limites internes et autorise le stream/la caméra en vocal.${streamAdded ? "\n🎥 Permission Vidéo ajoutée au rôle WHITELIST." : ""}${blockedNote(guild, role)}`,
    ephemeral: true,
    allowedMentions: noMentions,
  });
  return true;
}
