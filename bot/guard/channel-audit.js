// FWU — GUARD : contrôle des permissions des salons (demande OWNER du 03/12).
//
// Salons en lecture seule : le salon du règlement et celui des mises à jour de la
// communauté (réglages Discord), les salons d'annonces (type Discord) et les salons
// ajoutés à la main avec /scan lecture_seule. Jamais deviné d'après un nom de salon.
//
// Deux problèmes sont relevés :
//   • @everyone peut écrire (messages, fils) dans un salon en lecture seule ;
//   • une permission sensible est accordée à @everyone sur un salon (mention @everyone,
//     gérer les messages, le salon, ses permissions, les webhooks ou les fils).
// Le bouton « Corriger » est lié à son auteur, revérifie ses droits au clic et refait le
// contrôle avant d'agir. Il ne touche qu'à la permission de @everyone sur les salons
// relevés : il refuse l'écriture et retire les accords sensibles. Aucun autre rôle n'est modifié.
import { ButtonStyle, ChannelType, ComponentType, PermissionFlagsBits as P } from "discord.js";
import { db } from "../database.js";

db.exec(`
  CREATE TABLE IF NOT EXISTS guard_readonly_channels (
    guild_id TEXT NOT NULL, channel_id TEXT NOT NULL, created_by TEXT, created_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, channel_id)
  );
`);

export const WRITE_PERMISSIONS = Object.freeze({
  SendMessages: P.SendMessages,
  SendMessagesInThreads: P.SendMessagesInThreads,
  CreatePublicThreads: P.CreatePublicThreads,
  CreatePrivateThreads: P.CreatePrivateThreads,
});
export const SENSITIVE_PERMISSIONS = Object.freeze({
  MentionEveryone: P.MentionEveryone,
  ManageMessages: P.ManageMessages,
  ManageChannels: P.ManageChannels,
  ManageRoles: P.ManageRoles,
  ManageWebhooks: P.ManageWebhooks,
  ManageThreads: P.ManageThreads,
});
const LABELS = Object.freeze({
  SendMessages: "écrire", SendMessagesInThreads: "écrire dans les fils", CreatePublicThreads: "créer des fils publics", CreatePrivateThreads: "créer des fils privés",
  MentionEveryone: "mentionner @everyone", ManageMessages: "gérer les messages", ManageChannels: "gérer le salon", ManageRoles: "gérer les permissions",
  ManageWebhooks: "gérer les webhooks", ManageThreads: "gérer les fils",
});
const TEXT_TYPES = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum]);
const BUTTON_PREFIX = "guard:chanfix:";
const REASON = "Contrôle des salons : @everyone en lecture seule";

export function addReadOnlyChannel(guildId, channelId, actorId) {
  db.prepare("INSERT OR IGNORE INTO guard_readonly_channels (guild_id, channel_id, created_by, created_at) VALUES (?, ?, ?, ?)").run(String(guildId), String(channelId), actorId ? String(actorId) : null, Date.now());
}
export function removeReadOnlyChannel(guildId, channelId) {
  return Number(db.prepare("DELETE FROM guard_readonly_channels WHERE guild_id = ? AND channel_id = ?").run(String(guildId), String(channelId)).changes) > 0;
}
export function configuredReadOnlyChannels(guildId) {
  return db.prepare("SELECT channel_id FROM guard_readonly_channels WHERE guild_id = ?").all(String(guildId)).map((row) => row.channel_id);
}

/** Salons en lecture seule : réglages Discord, salons d'annonces et liste explicite. */
export function readOnlyChannelIds(guild) {
  const ids = new Set(configuredReadOnlyChannels(guild.id));
  if (guild.rulesChannelId) ids.add(guild.rulesChannelId);
  if (guild.publicUpdatesChannelId) ids.add(guild.publicUpdatesChannelId);
  for (const channel of guild.channels?.cache?.values?.() ?? []) if (channel.type === ChannelType.GuildAnnouncement) ids.add(channel.id);
  return ids;
}

const namesIn = (bits, table) => Object.entries(table).filter(([, flag]) => (BigInt(bits ?? 0) & flag) === flag).map(([name]) => name);

/**
 * Pur. `channels` : [{ id, readOnly, everyoneBits, everyoneAllow }] où everyoneBits est la
 * permission effective de @everyone sur le salon et everyoneAllow ce que sa permission de
 * salon accorde explicitement.
 */
export function auditChannels(channels) {
  const findings = [];
  for (const channel of channels) {
    const effective = BigInt(channel.everyoneBits ?? 0);
    const visible = (effective & P.ViewChannel) === P.ViewChannel;
    const writable = channel.readOnly && visible ? namesIn(effective, WRITE_PERMISSIONS) : [];
    const sensitive = namesIn(channel.everyoneAllow ?? 0, SENSITIVE_PERMISSIONS);
    if (writable.length || sensitive.length) findings.push({ id: channel.id, writable, sensitive });
  }
  return findings;
}

/** Lecture des salons d'un serveur discord.js vers la forme pure. */
export function collectChannels(guild) {
  const everyone = guild.roles?.everyone ?? guild.roles?.cache?.get?.(guild.id);
  const readOnly = readOnlyChannelIds(guild);
  const rows = [];
  for (const channel of guild.channels?.cache?.values?.() ?? []) {
    if (!TEXT_TYPES.has(channel.type)) continue;
    const effective = everyone ? channel.permissionsFor?.(everyone)?.bitfield ?? 0n : 0n;
    const allow = channel.permissionOverwrites?.cache?.get?.(guild.id)?.allow?.bitfield ?? 0n;
    rows.push({ id: channel.id, readOnly: readOnly.has(channel.id), everyoneBits: effective, everyoneAllow: allow });
  }
  return rows;
}

export function formatFindings(findings) {
  return findings.map((finding) => {
    const parts = [];
    if (finding.writable.length) parts.push(`@everyone peut ${finding.writable.map((name) => LABELS[name]).join(", ")} (salon en lecture seule)`);
    if (finding.sensitive.length) parts.push(`@everyone a reçu : ${finding.sensitive.map((name) => LABELS[name]).join(", ")}`);
    return `• <#${finding.id}> — ${parts.join(" ; ")}`;
  });
}

/** Section ajoutée à /scan, avec le bouton lié à son auteur. */
export function channelAuditSection(guild, actorId) {
  const findings = auditChannels(collectChannels(guild));
  const readOnly = readOnlyChannelIds(guild);
  const header = `**Salons** : ${readOnly.size} en lecture seule surveillé(s).`;
  if (!findings.length) return { text: `${header}\n✅ Aucun problème de permission sur les salons.`, components: [], findings };
  const lines = formatFindings(findings);
  const shown = lines.slice(0, 15).join("\n") + (lines.length > 15 ? `\n… et ${lines.length - 15} autre(s).` : "");
  return {
    text: `${header}\n⚠️ ${findings.length} salon(s) à corriger :\n${shown}`,
    findings,
    components: [{ type: ComponentType.ActionRow, components: [{ type: ComponentType.Button, style: ButtonStyle.Danger, custom_id: `${BUTTON_PREFIX}${actorId}`, label: "Corriger les salons" }] }],
  };
}

/** Corrige la permission de @everyone sur les salons relevés. Retourne { fixed, failed }. */
export async function fixChannels(guild, findings) {
  let fixed = 0;
  const failed = [];
  for (const finding of findings) {
    const channel = guild.channels?.cache?.get?.(finding.id);
    if (!channel) continue;
    const edit = {};
    for (const name of finding.writable) edit[name] = false;
    for (const name of finding.sensitive) edit[name] = null;
    try {
      await channel.permissionOverwrites.edit(guild.id, edit, { reason: REASON });
      fixed++;
    } catch { failed.push(finding.id); }
  }
  return { fixed, failed };
}

/** Bouton « Corriger les salons ». `isAdmin(member)` revérifie les droits au clic. */
export async function handleChannelAuditButton(interaction, { isAdmin, audit = async () => {} } = {}) {
  if (!interaction?.isButton?.() || !String(interaction.customId ?? "").startsWith(BUTTON_PREFIX)) return false;
  const ownerOfButton = interaction.customId.slice(BUTTON_PREFIX.length);
  if (interaction.user?.id !== ownerOfButton) {
    await interaction.reply({ content: "⛔ Seul l'auteur du contrôle peut utiliser ce bouton.", ephemeral: true }).catch(() => {});
    return true;
  }
  const guild = interaction.guild;
  const member = guild ? await guild.members.fetch({ user: interaction.user.id, force: true }).catch(() => null) : null;
  if (!guild || !member || !isAdmin(member)) {
    await interaction.reply({ content: "⛔ Réservé aux administrateurs du serveur.", ephemeral: true }).catch(() => {});
    return true;
  }
  await interaction.deferUpdate().catch(() => {});
  const findings = auditChannels(collectChannels(guild));
  const { fixed, failed } = await fixChannels(guild, findings);
  const lines = [`Par : <@${member.id}>`, `Salons corrigés : ${fixed}`];
  if (failed.length) lines.push(`Échecs (permission « Gérer les rôles » ou rôle du bot trop bas) : ${failed.map((id) => `<#${id}>`).join(", ")}`);
  await audit(guild, "🛡️ Salons — permissions corrigées", lines.join("\n")).catch(() => {});
  await interaction.followUp({
    content: findings.length ? `✅ ${fixed} salon(s) corrigé(s).${failed.length ? ` ❌ ${failed.length} échec(s) : ${failed.map((id) => `<#${id}>`).join(", ")}.` : ""}` : "✅ Plus rien à corriger.",
    ephemeral: true, allowedMentions: { parse: [] },
  }).catch(() => {});
  await interaction.editReply({ components: [] }).catch(() => {});
  return true;
}
