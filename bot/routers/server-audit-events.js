// Écouteurs du journal d'audit du serveur (salons, rôles, bans, fils, messages modifiés, serveur).
// Extraits de bot/index.js sans changement de comportement (mission 04, B-12) : même ordre
// d'enregistrement (appelé à l'endroit exact où se trouvait le bloc), mêmes conditions.
import { AuditLogEvent } from "discord.js";
import { guildAllowed } from "../guild-guard.js";
import { logSecurityEvent } from "../security-event-log.js";
import { isLogsHub } from "../logs-hub.js";
import { labelPermissions, newlyGrantedDangerous, newlyRiskyOverwrites } from "../acl-risk.js";
import { forgetGuildTempVoices, forgetTempVoice } from "../voice-v2.js";
import { forgetVoicePanels } from "../voice-commands.js";
import { handleTicketChannelDelete } from "../tickets.js";
import { handleInvestPlusChannelDelete } from "../features/investplus-commands.js";
import { forgetStatChannel } from "../features/stat-channels.js";
import { removeMediaChannel } from "../guard/media-only.js";
import { forgetBanList } from "../guard/alt-detect.js";
import { handleTier0Ban } from "../tier0-shield.js";
import { handleNativeBan } from "../native-moderation-quota.js";
import { isBlacklisted } from "../blacklist.js";
import { rememberEdited } from "../features/snipe.js";

/**
 * ctx : { serves(domain), ALLOWED_GUILDS, IS_FWU, settingsFor(guildId), auditLog(guild, settings, title, text, color?),
 *         record(code), tickDomainLease(), ghostPing(before, after) }
 */
async function recentExecutor(guild, type, targetId) {
  try {
    const logs = await guild?.fetchAuditLogs?.({ type, limit: 5 });
    const entries = typeof logs?.entries?.values === "function" ? [...logs.entries.values()] : [];
    const now = Date.now();
    const entry = entries.find((item) => (!targetId || item?.target?.id === targetId) && now - Number(item?.createdTimestamp ?? 0) < 20_000);
    const id = entry?.executor?.id ?? entry?.executorId ?? null;
    return /^\d{17,20}$/.test(String(id ?? "")) ? String(id) : null;
  } catch {
    return null;
  }
}

export function registerServerAuditEvents(client, { serves, ALLOWED_GUILDS, IS_FWU, settingsFor, auditLog, record, tickDomainLease, ghostPing }) {
  const serializeChannelOverwrites = (channel) => [...(channel.permissionOverwrites?.cache?.values?.() ?? [])]
    .map((o) => ({ id: o.id, type: o.type, allow: o.allow?.bitfield ?? 0n, deny: o.deny?.bitfield ?? 0n }));
  client.on("channelCreate", (channel) => {
    if (!serves("fwu") || !channel.guild || !guildAllowed(channel.guild.id, ALLOWED_GUILDS)) return;
    auditLog(channel.guild, settingsFor(channel.guild.id), "➕ Salon créé", `Salon : **${channel.name}**\nID : \`${channel.id}\`\nType : \`${channel.type}\``);
  });
  client.on("channelUpdate", (oldChannel, newChannel) => {
    if (!serves("fwu") || !newChannel.guild || !guildAllowed(newChannel.guild.id, ALLOWED_GUILDS) || isLogsHub(newChannel.guild.id)) return;
    if (oldChannel.name !== newChannel.name) {
      auditLog(newChannel.guild, settingsFor(newChannel.guild.id), "✏️ Salon renommé", `Salon : <#${newChannel.id}>\nAvant : **${oldChannel.name}**\nAprès : **${newChannel.name}**`);
    }
    const before = serializeChannelOverwrites(oldChannel);
    const after = serializeChannelOverwrites(newChannel);
    const fingerprint = (list) => list.map((o) => `${o.id}:${o.allow}:${o.deny}`).sort().join("|");
    if (fingerprint(before) === fingerprint(after)) return;
    auditLog(newChannel.guild, settingsFor(newChannel.guild.id), "🔐 Permissions d’un salon modifiées", `Salon : <#${newChannel.id}>\nOverwrites : **${before.length}** → **${after.length}**`);
    for (const risk of newlyRiskyOverwrites(before, after, newChannel.guild.id)) {
      record("acl_risk_detected");
      const beneficiary = risk.everyone ? "@everyone" : `<@${risk.id}>`;
      const base = `Salon : <#${newChannel.id}>\nBénéficiaire : ${beneficiary}\nNouvelles autorisations : **${labelPermissions(risk.added)}**\nAucune correction automatique : vérification humaine requise.`;
      void (async () => {
        const actorId = await recentExecutor(newChannel.guild, AuditLogEvent.ChannelOverwriteUpdate, newChannel.id);
        const description = actorId ? `${base}\nAuteur : <@${actorId}>` : base;
        auditLog(newChannel.guild, settingsFor(newChannel.guild.id), "🚨 ACL risquée sur un salon", description, 0xdc2626);
        await logSecurityEvent(newChannel.guild, settingsFor(newChannel.guild.id), {
          category: "permissions",
          action: "acl_risky_overwrite",
          severity: risk.everyone ? "critical" : "warning",
          actorId,
          targetId: risk.everyone ? null : risk.id,
          title: "ACL risquée sur un salon",
          details: description.slice(0, 500),
          bot: "fwu",
        });
      })().catch(() => {});
    }
  });
  client.on("channelDelete", (channel) => {
    if (channel.guild && !guildAllowed(channel.guild.id, ALLOWED_GUILDS)) return;
    if (channel.guild && serves("fwu")) auditLog(channel.guild, settingsFor(channel.guild.id), "➖ Salon supprimé", `Nom : **${channel.name ?? "inconnu"}**\nID : \`${channel.id}\``);
    // Local memory cleanup is harmless in every process.
    forgetTempVoice(channel.id);
    forgetVoicePanels(channel.id);
    if (serves("fwu")) handleTicketChannelDelete(channel, record);
    if (channel.guild && serves("investplus")) { try { handleInvestPlusChannelDelete(channel); } catch { record("investplus_job_error"); } }
    try { forgetStatChannel(channel.id); } catch { record("stat_channels_error"); }
    try { removeMediaChannel(channel.id); } catch { record("media_only_error"); }
  });
  client.on("roleCreate", (role) => {
    if (serves("fwu") && guildAllowed(role.guild.id, ALLOWED_GUILDS)) auditLog(role.guild, settingsFor(role.guild.id), "🎭 Rôle créé", `Rôle : **${role.name}**\nID : \`${role.id}\``);
  });
  client.on("roleDelete", (role) => {
    if (serves("fwu") && guildAllowed(role.guild.id, ALLOWED_GUILDS)) auditLog(role.guild, settingsFor(role.guild.id), "🎭 Rôle supprimé", `Rôle : **${role.name}**\nID : \`${role.id}\``);
  });
  client.on("roleUpdate", (oldRole, newRole) => {
    if (!serves("fwu") || !guildAllowed(newRole.guild.id, ALLOWED_GUILDS)) return;
    const changed = oldRole.name !== newRole.name || oldRole.color !== newRole.color
      || oldRole.hoist !== newRole.hoist || oldRole.mentionable !== newRole.mentionable
      || oldRole.permissions.bitfield !== newRole.permissions.bitfield;
    if (!changed) return;
    const granted = newlyGrantedDangerous(oldRole.permissions.bitfield, newRole.permissions.bitfield);
    if (granted.length) {
      record("acl_risk_detected");
      const everyone = newRole.id === newRole.guild.id;
      const base = `Rôle : ${everyone ? "@everyone" : `<@&${newRole.id}>`}\nMembres concernés : **${everyone ? newRole.guild.memberCount : newRole.members?.size ?? "?"}**\nNouvelles permissions : **${labelPermissions(granted)}**\nAucune correction automatique : vérification humaine requise.`;
      void (async () => {
        const actorId = await recentExecutor(newRole.guild, AuditLogEvent.RoleUpdate, newRole.id);
        const description = actorId ? `${base}\nAuteur : <@${actorId}>` : base;
        auditLog(newRole.guild, settingsFor(newRole.guild.id), "🚨 Permission dangereuse accordée", description, 0xdc2626);
        await logSecurityEvent(newRole.guild, settingsFor(newRole.guild.id), {
          category: "permissions",
          action: "dangerous_permission",
          severity: everyone || granted.includes("Administrator") ? "critical" : "warning",
          actorId,
          title: "Permission dangereuse accordée",
          details: description.slice(0, 500),
          bot: "fwu",
        });
      })().catch(() => {});
    }
    auditLog(newRole.guild, settingsFor(newRole.guild.id), "✏️ Rôle modifié", `Rôle : <@&${newRole.id}>\nNom : **${oldRole.name}** → **${newRole.name}**\nPermissions ou affichage modifiés : ${oldRole.permissions.bitfield !== newRole.permissions.bitfield || oldRole.hoist !== newRole.hoist || oldRole.mentionable !== newRole.mentionable ? "oui" : "non"}`);
  });
  client.on("guildBanAdd", (ban) => {
    forgetBanList(ban.guild.id);
    if (serves("suckme") && guildAllowed(ban.guild.id, ALLOWED_GUILDS)) {
      void handleTier0Ban(ban, { audit: (guild, title, description, color) => auditLog(guild, settingsFor(guild.id), title, description, color), record }).catch(() => record("tier0_error"));
      void handleNativeBan(ban, { audit: (guild, title, description, color) => auditLog(guild, settingsFor(guild.id), title, description, color), record }).catch(() => record("native_quota_error"));
    }
    if (serves("fwu") && guildAllowed(ban.guild.id, ALLOWED_GUILDS)) auditLog(ban.guild, settingsFor(ban.guild.id), "⛔ Membre banni", `Membre : <@${ban.user.id}>\nID : \`${ban.user.id}\`` , 0xef4444);
  });
  client.on("guildBanRemove", (ban) => {
    forgetBanList(ban.guild.id);
    if (!serves("fwu") || !guildAllowed(ban.guild.id, ALLOWED_GUILDS)) return;
    const stillBlacklisted = isBlacklisted(ban.guild.id, ban.user.id);
    auditLog(ban.guild, settingsFor(ban.guild.id), "✅ Bannissement retiré", `Membre : <@${ban.user.id}>\nID : \`${ban.user.id}\`${stillBlacklisted ? "\n⚠️ Ce compte est toujours **blacklisté** : il sera rebanni s'il revient. Retire-le avec \`/blacklist remove\` si c'est voulu." : ""}` , 0x22c55e);
  });
  // Reconnected: renew the lease at once, so a backup bot stops relaying without waiting 20 s.
  client.on("shardReady", () => tickDomainLease());
  client.on("shardResume", () => tickDomainLease());
  client.on("guildDelete", (guild) => { forgetGuildTempVoices(guild.id); if (!IS_FWU) tickDomainLease(); });
  client.on("messageUpdate", (oldMessage, newMessage) => {
    const guild = newMessage.guild;
    ghostPing(oldMessage, newMessage);
    if (serves("fwu") && guild && guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id)) { try { rememberEdited(oldMessage, newMessage); } catch { /* sans effet */ } }
    if (!serves("fwu") || !guild || !guildAllowed(guild.id, ALLOWED_GUILDS) || isLogsHub(guild.id) || newMessage.author?.bot) return;
    // Embeds unfurling also emit messageUpdate: only log a real text edit. Content is never copied.
    if (oldMessage.partial || oldMessage.content == null || oldMessage.content === newMessage.content) return;
    auditLog(guild, settingsFor(guild.id), "✏️ Message modifié", `Auteur : <@${newMessage.author?.id ?? "inconnu"}>\nSalon : <#${newMessage.channelId}>\nLien : ${newMessage.url ?? "indisponible"}\nContenu non enregistré pour préserver la confidentialité.`);
  });
  client.on("guildUpdate", (oldGuild, newGuild) => {
    if (!serves("fwu") || !guildAllowed(newGuild.id, ALLOWED_GUILDS) || isLogsHub(newGuild.id)) return;
    const changes = [];
    if (oldGuild.name !== newGuild.name) changes.push(`Nom : **${oldGuild.name}** → **${newGuild.name}**`);
    if (oldGuild.verificationLevel !== newGuild.verificationLevel) changes.push(`Niveau de vérification : ${oldGuild.verificationLevel} → ${newGuild.verificationLevel}`);
    if (oldGuild.explicitContentFilter !== newGuild.explicitContentFilter) changes.push(`Filtre de contenu : ${oldGuild.explicitContentFilter} → ${newGuild.explicitContentFilter}`);
    if (oldGuild.mfaLevel !== newGuild.mfaLevel) changes.push(`2FA modération : ${oldGuild.mfaLevel} → ${newGuild.mfaLevel}`);
    if (oldGuild.vanityURLCode !== newGuild.vanityURLCode) changes.push("URL personnalisée modifiée");
    if (oldGuild.ownerId !== newGuild.ownerId) changes.push(`Propriété transférée : <@${oldGuild.ownerId}> → <@${newGuild.ownerId}>`);
    if (oldGuild.icon !== newGuild.icon) changes.push("Icône modifiée");
    if (!changes.length) return;
    const ownerChanged = oldGuild.ownerId !== newGuild.ownerId;
    const mfaOff = oldGuild.mfaLevel !== newGuild.mfaLevel && Number(newGuild.mfaLevel) === 0 && Number(oldGuild.mfaLevel) > 0;
    const verificationDown = Number(newGuild.verificationLevel) < Number(oldGuild.verificationLevel);
    const color = ownerChanged ? 0xdc2626 : 0xe21d2f;
    if (!ownerChanged && !mfaOff && !verificationDown) {
      auditLog(newGuild, settingsFor(newGuild.id), "⚙️ Serveur modifié", changes.join("\n"), color);
      return;
    }
    void (async () => {
      const actorId = await recentExecutor(newGuild, AuditLogEvent.GuildUpdate, newGuild.id);
      const description = changes.join("\n") + (actorId ? `\nAuteur : <@${actorId}>` : "");
      auditLog(newGuild, settingsFor(newGuild.id), "⚙️ Serveur modifié", description, color);
      const settings = settingsFor(newGuild.id);
      if (ownerChanged) await logSecurityEvent(newGuild, settings, { category: "security", action: "guild_owner_changed", severity: "critical", actorId, targetId: newGuild.ownerId, title: "Propriété du serveur transférée", details: description.slice(0, 500), bot: "fwu" });
      if (mfaOff) await logSecurityEvent(newGuild, settings, { category: "security", action: "guild_mfa_disabled", severity: "critical", actorId, title: "Double authentification de modération désactivée", details: description.slice(0, 500), bot: "fwu" });
      if (verificationDown) await logSecurityEvent(newGuild, settings, { category: "security", action: "guild_verification_lowered", severity: "critical", actorId, title: "Niveau de vérification abaissé", details: description.slice(0, 500), bot: "fwu" });
    })().catch(() => {});
  });
  client.on("threadCreate", (thread, newlyCreated) => {
    if (!serves("fwu") || !newlyCreated || !thread.guild || !guildAllowed(thread.guild.id, ALLOWED_GUILDS) || isLogsHub(thread.guild.id)) return;
    auditLog(thread.guild, settingsFor(thread.guild.id), "🧵 Fil créé", `Fil : <#${thread.id}>\nSalon parent : <#${thread.parentId}>\nCréateur : ${thread.ownerId ? `<@${thread.ownerId}>` : "inconnu"}`);
  });
  client.on("threadDelete", (thread) => {
    if (!serves("fwu") || !thread.guild || !guildAllowed(thread.guild.id, ALLOWED_GUILDS) || isLogsHub(thread.guild.id)) return;
    auditLog(thread.guild, settingsFor(thread.guild.id), "🧵 Fil supprimé", `Nom : **${thread.name ?? "inconnu"}**\nSalon parent : <#${thread.parentId}>`);
  });
}
