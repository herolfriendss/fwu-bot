// Mission 04 B-12 : messages supprimés, réactions, invitations et arrivées/départs/mises à jour
// des membres, extraits de bot/index.js sans changement de comportement (même ordre d'écoute).
import { recordAnalyticsMetric } from "../analytics-buffer.js";
import { buildAutomationEventFromMember, previewGuildAutomationRules } from "../automation-rules-runtime.js";
import { handleAutomationJoin } from "../automation.js";
import { enforceBlacklistOnJoin, isBlacklisted } from "../blacklist.js";
import { enforceBanwordOnJoin } from "../banword.js";
import { handleBlrMemberAdd, handleBlrMemberUpdate } from "../blr-commands.js";
import { enforceLeashNickname } from "../dog-commands.js";
import { handleCountingDelete, handleStarboardReaction } from "../features/animation-commands.js";
import { handleFlagReaction } from "../features/flag-translate.js";
import { rememberDeleted } from "../features/snipe.js";
import { welcomeFor } from "../features/welcome-config.js";
import { checkAltOnJoin } from "../guard/alt-detect.js";
import { handleGhostPing } from "../guard/ghost-ping.js";
import { guildAllowed, handleGuildGuardJoin } from "../guild-guard.js";
import { recordInviteLifecycle, recordMemberInvite, resolveMemberInvite } from "../invite-attribution.js";
import { isLogsHub } from "../logs-hub.js";
import { sendCentralLog } from "../logs.js";
import { handleManualRoleUpdate } from "../manual-role-guard.js";
import { handleNativeKick, handleNativeTimeout } from "../native-moderation-quota.js";
import { handleReactionVerificationReaction } from "../reaction-verification.js";
import { enforceProtectedNickname } from "../systems/lockname/commands.js";
import { handleTier0Kick, handleTier0MemberUpdate } from "../tier0-shield.js";
import { buildDeparturePayload, buildWelcomePayload } from "../welcome.js";
import { enforceWetOnJoin } from "../wet.js";

/** ctx : accès différés à l'état de bot/index.js (9 noms). */
export function registerMemberEvents(client, ctx) {
const ghostPing = (before, after = null) => {
  const guild = before?.guild;
  if (!ctx.serves("guard") || !guild || !guildAllowed(guild.id, ctx.ALLOWED_GUILDS) || isLogsHub(guild.id)) return;
  void handleGhostPing(before, after, { record: ctx.record, sendLog: async (text) => ctx.auditLog(guild, ctx.settings[guild.id], "👻 Mention fantôme", text, 0xf59e0b) }).catch(() => ctx.record("ghost_ping_error"));
};
client.on("messageDelete", (message) => {
  const guild = message.guild;
  ghostPing(message);
  // Bot principal : /snipe (mémoire seulement, 10 min).
  if (ctx.serves("fwu") && guild && guildAllowed(guild.id, ctx.ALLOWED_GUILDS) && !isLogsHub(guild.id)) { try { rememberDeleted(message); } catch { /* sans effet */ } }
  if (ctx.serves("suckme") && guild && guildAllowed(guild.id, ctx.ALLOWED_GUILDS) && !isLogsHub(guild.id)) {
    void handleCountingDelete(message).catch(() => ctx.record("counting_error"));
  }
  if (!ctx.serves("fwu") || !guild || !guildAllowed(guild.id, ctx.ALLOWED_GUILDS) || message.author?.bot) return;
  ctx.auditLog(guild, ctx.settings[guild.id], "🗑️ Message supprimé", `Auteur : ${message.author ? `<@${message.author.id}>` : "inconnu"}\nSalon : <#${message.channelId}>\nContenu non enregistré pour préserver la confidentialité.` , 0xef4444);
});
client.on("messageDeleteBulk", (messages) => {
  const first = messages.first();
  const guild = first?.guild;
  if (!ctx.serves("fwu") || !guild || !guildAllowed(guild.id, ctx.ALLOWED_GUILDS)) return;
  ctx.auditLog(guild, ctx.settings[guild.id], "🧹 Suppression groupée de messages", `Salon : <#${first.channelId}>\nNombre de messages : **${messages.size}**\nAucun contenu n'est enregistré.`, 0xef4444);
});

client.on("messageReactionAdd", async (reaction, user) => {
  try {
    const guildId = reaction.message.guildId ?? reaction.message.guild?.id;
    if (guildId && (!guildAllowed(guildId, ctx.ALLOWED_GUILDS) || isLogsHub(guildId))) return;
    if (guildId && ctx.serves("suckme")) void handleStarboardReaction(reaction, user).catch(() => ctx.record("starboard_error"));
    if (guildId && ctx.serves("suckme")) void handleFlagReaction(reaction, user, { apiUrl: ctx.API, secret: ctx.BOT_SYNC_CREDENTIAL }).catch(() => ctx.record("flag_translate_error"));
    if (!ctx.serves("guard")) return;
    await handleReactionVerificationReaction(reaction, user);
  } catch {
    ctx.record("verification_reaction_error");
  }
});
client.on("messageReactionRemove", (reaction, user) => {
  const guildId = reaction.message?.guildId ?? reaction.message?.guild?.id;
  if (!guildId || !guildAllowed(guildId, ctx.ALLOWED_GUILDS) || isLogsHub(guildId) || !ctx.serves("suckme")) return;
  void handleStarboardReaction(reaction, user).catch(() => ctx.record("starboard_error"));
});

client.on("inviteCreate", (invite) => {
  if (!ctx.serves("fwu") || !guildAllowed(invite.guild?.id, ctx.ALLOWED_GUILDS) || isLogsHub(invite.guild.id)) return;
  recordInviteLifecycle(invite, "create");
  ctx.auditLog(invite.guild, ctx.settings[invite.guild.id], "🔗 Invitation créée", `Code : \`${invite.code}\`\nCréateur : ${invite.inviter ? `<@${invite.inviter.id}>` : "inconnu"}\nSalon : ${invite.channel ? `<#${invite.channel.id}>` : "inconnu"}`);
});
client.on("inviteDelete", (invite) => {
  if (!ctx.serves("fwu") || !guildAllowed(invite.guild?.id, ctx.ALLOWED_GUILDS) || isLogsHub(invite.guild.id)) return;
  recordInviteLifecycle(invite, "delete");
  ctx.auditLog(invite.guild, ctx.settings[invite.guild.id], "🗑️ Invitation supprimée", `Code : \`${invite.code}\``);
});

/** Split mode only: let GUARD act first, then check the newcomer is still welcome. */
async function guildGuardCleared(member, guildSettings) {
  if (!guildSettings?.guildGuard?.enabled || member.user?.bot) return true;
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  const fresh = await member.guild.members.fetch({ user: member.id, force: true }).catch((error) => (error?.code === 10007 ? null : member));
  if (!fresh) return false;
  const quarantineRoleId = guildSettings.guildGuard.quarantineRoleId;
  return !(quarantineRoleId && fresh.roles?.cache?.has?.(quarantineRoleId));
}

client.on("guildMemberAdd", async (member) => {
  if (!guildAllowed(member.guild.id, ctx.ALLOWED_GUILDS)) return;
  // Retour d'un membre BLR parti : état BLR remis depuis la base.
  if (ctx.serves("suckme") && !isLogsHub(member.guild.id)) void handleBlrMemberAdd(member, { record: ctx.record }).catch(() => ctx.record("blr_error"));
  const s = ctx.settings[member.guild.id];
  const allDomains = ctx.gate.servesAll();
  // WET is the network-level sanction registry; confirmed linked accounts are enforced first.
  if (ctx.serves("guard") && await enforceWetOnJoin(member, ctx.record)) {
    ctx.auditLog(member.guild, s, "⛔ WET — compte détecté à son arrivée (bannissement tenté)", `Compte : <@${member.id}>\nID : \`${member.id}\` · vérifier l'événement wet_reban_error en cas d'échec`, 0x991b1b);
    return;
  }
  // Blacklisted accounts are banned again before anything else (GUARD owns ban and the blacklist;
  // FWU takes this protection over while GUARD is offline).
  if (ctx.serves("guard") && await enforceBlacklistOnJoin(member, ctx.record)) {
    ctx.auditLog(member.guild, s, "⛔ Blacklist — compte rebanni à son arrivée", `Compte : <@${member.id}>\nID : \`${member.id}\``, 0xef4444);
    return;
  }
  if (!allDomains && !ctx.serves("guard") && isBlacklisted(member.guild.id, member.id)) return;
  // /banmot (décision 187) : nom contenant un texte interdit par l'OWNER → banni ou expulsé à l'arrivée.
  if (ctx.serves("guard")) {
    const banword = await enforceBanwordOnJoin(member, ctx.record).catch(() => null);
    if (banword) {
      ctx.auditLog(member.guild, s, `🚫 /banmot — arrivant ${banword.action === "ban" ? "banni" : "expulsé"}`, `Compte : <@${member.id}>\nID : \`${member.id}\`\nTexte interdit : « ${banword.pattern} »`, 0xef4444);
      return;
    }
  }
  if (ctx.serves("fwu")) recordAnalyticsMetric(member.guild.id, "joins");
  if (ctx.serves("suckme")) {
    void previewGuildAutomationRules(member.guild, "member_join", `${member.id}:${member.joinedTimestamp ?? Date.now()}`, buildAutomationEventFromMember(member), client, ctx.record);
    void enforceProtectedNickname(member, s).catch(() => ctx.record("lockname_reconcile_error"));
  }
  if (ctx.serves("fwu")) {
    const invite = await resolveMemberInvite(member.guild);
    try { recordMemberInvite(member.guild.id, member.id, invite); } catch { /* la fiche membre affichera « inconnu » */ }
    const inviteLabel = invite.source === "invite" ? `\nInvitation : ${invite.code} · créée par ${invite.inviterId ? `<@${invite.inviterId}>` : "créateur inconnu"}` : invite.source === "vanity" ? "\nInvitation : URL personnalisée du serveur" : "\nInvitation : attribution inconnue";
    ctx.auditLog(member.guild, s, "👋 Arrivée d’un membre", `Membre : <@${member.id}>\nID : \`${member.id}\`${inviteLabel}`, 0x22c55e);
  }
  // GUARD : ressemblance avec un compte banni (alerte au staff, jamais de sanction automatique).
  if (ctx.serves("guard") && !isLogsHub(member.guild.id)) void checkAltOnJoin(member, { record: ctx.record, sendLog: (embed) => sendCentralLog(member.guild, s, embed, [s?.moderation?.logChannelId], [], [], { category: "moderation" }) }).catch(() => ctx.record("alt_check_error"));
  if (ctx.serves("guard") && await handleGuildGuardJoin(member, s?.guildGuard ? { ...s.guildGuard, logs: s.logs } : s?.guildGuard, ctx.record)) return;
  // Split mode: GUARD decides in another process. Wait for it, then skip the
  // welcome/automation if GuildGuard kicked or quarantined the newcomer.
  if (!allDomains && !ctx.serves("guard") && !(await guildGuardCleared(member, s))) return;
  if (ctx.serves("suckme")) await handleAutomationJoin(member, s, ctx.record).catch(() => ctx.record("automation_error"));
  if (!ctx.serves("fwu")) return;
  // Réglage Discord (/accueil) puis site ; envoyé dès l'arrivée, règlement accepté ou non.
  const w = welcomeFor(member.guild.id, s);
  if (!w?.enabled || !w.channelId) return;
  const channel = await member.guild.channels.fetch(w.channelId).catch(() => null);
  if (!channel?.isTextBased()) {
    ctx.record("welcome_channel_unavailable");
    return;
  }
  const payload = buildWelcomePayload(member, w);
  if (payload) await channel.send(payload).catch(() => ctx.record("welcome_error"));
});

client.on("guildMemberRemove", async (member) => {
  if (!guildAllowed(member.guild.id, ctx.ALLOWED_GUILDS)) return;
  if (ctx.serves("suckme")) void previewGuildAutomationRules(member.guild, "member_leave", `${member.id}:${Date.now()}`, buildAutomationEventFromMember(member), client, ctx.record);
  if (ctx.serves("suckme")) void handleTier0Kick(member, { audit: (guild, title, description, color) => ctx.auditLog(guild, ctx.settings[guild.id], title, description, color), record: ctx.record }).catch(() => ctx.record("tier0_error"));
  if (ctx.serves("suckme")) void handleNativeKick(member, { audit: (guild, title, description, color) => ctx.auditLog(guild, ctx.settings[guild.id], title, description, color), record: ctx.record }).catch(() => ctx.record("native_quota_error"));
  if (!ctx.serves("fwu")) return;
  recordAnalyticsMetric(member.guild.id, "leaves");
  const guildSettings = ctx.settings[member.guild.id];
  ctx.auditLog(member.guild, guildSettings, "🚪 Départ d’un membre", `Membre : <@${member.id}>\nID : \`${member.id}\``, 0xef4444);
  const departure = buildDeparturePayload(member, welcomeFor(member.guild.id, guildSettings));
  if (!departure) return;
  const channel = await member.guild.channels.fetch(departure.channelId).catch(() => null);
  if (!channel?.isTextBased()) { ctx.record("departure_channel_unavailable"); return; }
  await channel.send(departure.payload).catch(() => ctx.record("departure_message_error"));
});

client.on("guildMemberUpdate", (oldMember, newMember) => {
  if (!guildAllowed(newMember.guild.id, ctx.ALLOWED_GUILDS)) return;
  // BLR : un rôle donné par un autre bot ou à la main est retiré aussitôt (SUCK ME seul agit).
  if (ctx.serves("suckme") && !isLogsHub(newMember.guild.id)) void handleBlrMemberUpdate(oldMember, newMember, { settings: ctx.settings[newMember.guild.id], record: ctx.record }).catch(() => ctx.record("blr_error"));
  const logs = ctx.serves("fwu");
  const suckme = ctx.serves("suckme");
  const oldTimeout = oldMember.communicationDisabledUntilTimestamp ?? null;
  const newTimeout = newMember.communicationDisabledUntilTimestamp ?? null;
  if (logs && oldTimeout !== newTimeout) {
    if (newTimeout && newTimeout > Date.now()) ctx.auditLog(newMember.guild, ctx.settings[newMember.guild.id], "⏳ Exclusion temporaire appliquée", `Membre : <@${newMember.id}>\nFin : <t:${Math.floor(newTimeout / 1000)}:R>`, 0xf59e0b);
    else if (oldTimeout && oldTimeout > Date.now()) ctx.auditLog(newMember.guild, ctx.settings[newMember.guild.id], "⏳ Exclusion temporaire levée", `Membre : <@${newMember.id}>`, 0x22c55e);
  }
  if (ctx.serves("suckme")) {
    void handleTier0MemberUpdate(oldMember, newMember, { audit: (guild, title, description, color) => ctx.auditLog(guild, ctx.settings[guild.id], title, description, color), record: ctx.record })
      .catch(() => ctx.record("tier0_error"));
    // Rangs et dérangs : seul le bot décide ; un changement de rôle au clic droit du staff est annulé.
    if (!isLogsHub(newMember.guild.id)) {
      void handleManualRoleUpdate(oldMember, newMember, { audit: (guild, title, description, color) => ctx.auditLog(guild, ctx.settings[guild.id], title, description, color), record: ctx.record })
        .catch(() => ctx.record("manual_role_error"));
      // Exclusion temporaire au clic droit : même quota que la commande du bot.
      void handleNativeTimeout(oldMember, newMember, { audit: (guild, title, description, color) => ctx.auditLog(guild, ctx.settings[guild.id], title, description, color), record: ctx.record, applyDeps: { staffRoleIds: ctx.nativeStaffRoleIds } })
        .catch(() => ctx.record("native_quota_error"));
    }
  }
  const nicknameChanged = oldMember.nickname !== newMember.nickname;
  const rolesChanged = oldMember.roles.cache.size !== newMember.roles.cache.size
    || oldMember.roles.cache.some((role) => !newMember.roles.cache.has(role.id));
  if (!nicknameChanged && !rolesChanged) return;
  if (logs && rolesChanged) {
    const added = newMember.roles.cache.filter((role) => !oldMember.roles.cache.has(role.id)).map((role) => role.name);
    const removed = oldMember.roles.cache.filter((role) => !newMember.roles.cache.has(role.id)).map((role) => role.name);
    ctx.auditLog(newMember.guild, ctx.settings[newMember.guild.id], "🎭 Modification des rôles", `Membre : <@${newMember.id}>\nAjoutés : ${added.join(", ") || "Aucun"}\nRetirés : ${removed.join(", ") || "Aucun"}`);
  }
  if (nicknameChanged && logs) ctx.auditLog(newMember.guild, ctx.settings[newMember.guild.id], "✏️ Pseudonyme modifié", `Membre : <@${newMember.id}>\nAvant : ${oldMember.nickname || oldMember.user.username}\nAprès : ${newMember.nickname || newMember.user.username}`);
  if (!suckme) return;
  if (nicknameChanged) {
    void enforceProtectedNickname(newMember, ctx.settings[newMember.guild.id]).then((restored) => { if (restored) ctx.record("lockname_restored"); }).catch(() => ctx.record("lockname_restore_error"));
  }
  enforceLeashNickname(newMember, { onConflict: () => ctx.record("dog_conflict_paused") })
    .then((restored) => { if (restored) ctx.record("dog_nickname_restored"); })
    .catch(() => ctx.record("dog_enforcement_error"));
});
  return { ghostPing };
}
