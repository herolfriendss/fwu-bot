// Mission 04 B-12 : anti-nuke GUARD, rôles perso, tag du serveur, AutoMod natif et arrivées
// anormales, extraits de bot/index.js sans changement de comportement (même ordre d'écoute).
import { grantPnd } from "../economy.js";
import { handleBoost } from "../features/fwu-plus.js";
import { createAntiNuke, fwuBotIds } from "../guard/anti-nuke.js";
import { quarantineMember } from "../guard/commands.js";
import { cachedBans, isPhishingExecution, matchBanEvader } from "../guard/extra-watch.js";
import { checkFlow, recordFlow } from "../guard/flow-watch.js";
import { handleBotAdded, handleRoleDrift, handleWebhookCreated, recordJoinForRaid } from "../guard/raid-protection.js";
import { guildAllowed } from "../guild-guard.js";
import { logEvent } from "../log-events.js";
import { isLogsHub } from "../logs-hub.js";
import { syncServerTagRole } from "../server-tag-role.js";
import { maybeAutoFreeze } from "../systems/sysplus/auto-freeze.js";
import { autoIncidentNotice, recordGuardIncident } from "../systems/sysplus/auto-incidents.js";
import { enforcePersonalRole, restoreOwnerRole } from "../systems/sysplus/personal-role-panel.js";
import { PermissionFlagsBits } from "discord.js";

/** ctx : accès différés à l'état de bot/index.js (9 noms). */
export function registerGuardEvents(client, ctx) {
// GUARD anti-nuke: destructive actions in bulk are reverted and their author neutralised.
const antiNuke = createAntiNuke({
  client, report: ctx.guardReport, record: (code) => ctx.record(code),
  // S5 : chaque attaque bloquée ouvre (ou complète) un incident SYS+.
  onTriggered: async (guild, { executorId, action, outcome }) => {
    // V2 : alerte typée (salon d'alertes + staff de garde) en plus du rapport GUARD.
    void logEvent(guild, ctx.settings[guild.id], { category: "security", action: "antinuke", severity: "critical", actorId: executorId, details: `${action} — mesure : ${outcome}`, bot: ctx.RUNTIME.profile }).catch(() => ctx.record("central_log_error"));
    const result = recordGuardIncident({ guildId: guild.id, botId: client.user.id, kind: "nuke", detail: `${action} par ${executorId}, mesure : ${outcome}` });
    const notice = autoIncidentNotice(result);
    if (notice) await ctx.guardReport(guild, { title: "📋 Incident SYS+", description: notice, color: 0xf59e0b });
    // Gel automatique (opt-in) : un compte du staff est peut-être piraté, on suspend les commandes de pouvoir.
    const frozen = await maybeAutoFreeze({ guildId: guild.id, botId: client.user.id, bot: ctx.RUNTIME.profile, reason: `${action} par ${executorId}` });
    if (frozen.frozen) await ctx.guardReport(guild, { title: "🧊 Gel automatique du staff", description: `Attaque repoussée : le staff est gelé ${frozen.minutes} min (commandes de pouvoir suspendues, l'owner garde tout). \`/sysp degel\` pour lever.`, color: 0x3b82f6 });
  },
});
const guardWatch = (guild) => guild && ctx.serves("guard") && guildAllowed(guild.id, ctx.ALLOWED_GUILDS) && !isLogsHub(guild.id);
client.on("channelDelete", (channel) => { if (guardWatch(channel.guild)) void antiNuke.channelDelete(channel).catch(() => ctx.record("antinuke_error")); });
client.on("roleDelete", (role) => { if (guardWatch(role.guild)) void antiNuke.roleDelete(role).catch(() => ctx.record("antinuke_error")); });
client.on("guildBanAdd", (ban) => { if (guardWatch(ban.guild)) void antiNuke.ban(ban).catch(() => ctx.record("antinuke_error")); });
client.on("guildMemberRemove", async (member) => { if (guardWatch(member.guild)) void antiNuke.memberRemove(member).catch(() => ctx.record("antinuke_error")); });
client.on("webhooksUpdate", (channel) => { if (guardWatch(channel.guild)) void antiNuke.webhooksUpdate(channel).catch(() => ctx.record("antinuke_error")); });
// V2 GUARD : webhook créé hors écosystème → signalé ; dérive de permissions d'un rôle → alerte typée.
client.on("webhooksUpdate", (channel) => { if (guardWatch(channel.guild)) void handleWebhookCreated(channel, { settings: ctx.settings[channel.guild.id], trustedIds: new Set([client.user?.id, ...fwuBotIds()].filter(Boolean)), untrusted: ctx.guardLockdown(channel.guild) }).catch(() => ctx.record("antinuke_error")); });
// Rôles perso (espace membres) : jamais de permission, état restauré si la protection est active.
client.on("roleUpdate", (oldRole, newRole) => { if (ctx.serves("suckme") && guildAllowed(newRole.guild?.id, ctx.ALLOWED_GUILDS)) void enforcePersonalRole(newRole, { record: ctx.recordcord }).catch(() => ctx.record("personal_role_restore_error")); });
client.on("guildMemberUpdate", (oldMember, newMember) => { if (ctx.serves("suckme") && guildAllowed(newMember.guild?.id, ctx.ALLOWED_GUILDS)) void restoreOwnerRole(oldMember, newMember, { record: ctx.recordcord }).catch(() => ctx.record("personal_role_restore_error")); });
// Tag du serveur : Discord signale le changement de tag par une mise à jour du compte.
client.on("userUpdate", (_oldUser, newUser) => {
  if (!ctx.serves("suckme")) return;
  for (const guild of client.guilds.cache.values()) {
    if (!guildAllowed(guild.id, ctx.ALLOWED_GUILDS)) continue;
    const member = guild.members.cache.get(newUser.id);
    if (member) void syncServerTagRole(member, { settings: ctx.settings[guild.id] }).then((r) => { if (r) ctx.record(`server_tag_${r}`); }).catch(() => ctx.record("server_tag_error"));
  }
});
client.on("guildMemberAdd", (member) => { if (ctx.serves("suckme") && guildAllowed(member.guild?.id, ctx.ALLOWED_GUILDS)) void syncServerTagRole(member, { settings: ctx.settings[member.guild.id] }).catch(() => ctx.record("server_tag_error")); });
client.on("roleUpdate", (oldRole, newRole) => { if (guardWatch(newRole.guild)) void handleRoleDrift(oldRole, newRole, { settings: ctx.settings[newRole.guild.id], untrusted: ctx.guardLockdown(newRole.guild) }).catch(() => ctx.record("antinuke_error")); });
client.on("guildMemberAdd", (member) => {
  if (!guardWatch(member.guild)) return;
  void recordJoinForRaid(member, { settings: ctx.settings[member.guild.id] }).catch(() => ctx.record("guild_guard_error"));
  if (member.user?.bot && !fwuBotIds().has(member.id)) void handleBotAdded(member, { settings: ctx.settings[member.guild.id], untrusted: ctx.guardLockdown(member.guild) }).catch(() => ctx.record("guild_guard_error"));
  if (guardWatch(member.guild)) { recordFlow(member.guild.id, "join"); reportFlow(member.guild); }
  // Contournement de ban : compte récent avec le pseudo ou l'avatar d'un banni.
  void cachedBans(member.guild).then((bans) => {
    const hit = matchBanEvader(member, bans);
    if (!hit) return;
    ctx.record("ban_evader_suspected");
    ctx.auditLog(member.guild, ctx.settings[member.guild.id], "🚩 Contournement de ban possible", `<@${member.id}> (compte créé <t:${Math.floor(member.user.createdTimestamp / 1000)}:R>) a ${hit.reason} que le banni **${String(hit.ban.username).replace(/[*_`~|]/g, "")}** (\`${hit.ban.id}\`).\nÀ vérifier : \`/garde enquete\`, puis \`/quarantaine\` si besoin.`, 0xef4444);
  }).catch(() => {});
});
// AutoMod natif : un lien de phishing bloqué → l'auteur part en quarantaine (compte probablement piraté).
client.on("autoModerationActionExecution", (execution) => {
  if (!guardWatch(execution.guild) || execution.action?.type !== 1) return;
  void (async () => {
    const rule = execution.autoModerationRule ?? await execution.guild.autoModerationRules.fetch(execution.ruleId).catch(() => null);
    if (!isPhishingExecution(execution, rule?.name)) return;
    const member = execution.member ?? await execution.guild.members.fetch(execution.userId).catch(() => null);
    if (!member || member.permissions.has(PermissionFlagsBits.ManageMessages)) return;
    const result = await quarantineMember(execution.guild, member, { reason: "Lien de phishing bloqué par l'AutoMod (compte peut-être piraté)", actorId: client.user.id, settings: ctx.settings[execution.guild.id] });
    ctx.record(result.ok ? "phishing_quarantine" : "guild_guard_error");
    if (result.ok) ctx.auditLog(execution.guild, ctx.settings[execution.guild.id], "🎣 Phishing : auteur en quarantaine", `<@${member.id}> a tenté de poster un lien de phishing (bloqué par Discord). Il est en quarantaine : son compte est peut-être piraté.\n\`/quarantaine retirer\` quand c'est réglé.`, 0xef4444);
  })().catch(() => ctx.record("guild_guard_error"));
});
client.on("guildMemberUpdate", (oldMember, newMember) => {
  if (ctx.IS_FWU && guildAllowed(newMember.guild.id, ctx.ALLOWED_GUILDS) && !isLogsHub(newMember.guild.id)) void handleBoost(oldMember, newMember, { grant: grantPnd }).catch(() => ctx.record("fwu_plus_error"));
});
client.on("guildMemberRemove", (member) => {
  if (!guardWatch(member.guild)) return;
  recordFlow(member.guild.id, "leave");
  reportFlow(member.guild);
});
// Arrivées / départs anormaux : alerte (jamais de sanction), une par heure et par type.
function reportFlow(guild) {
  try {
    for (const alert of checkFlow(guild.id)) {
      ctx.record("member_flow_abnormal");
      ctx.auditLog(guild, ctx.settings[guild.id], alert.kind === "joins" ? "📈 Arrivées anormales" : "📉 Départs anormaux",
        `${alert.count} ${alert.kind === "joins" ? "arrivées" : "départs"} cette heure-ci, contre ${alert.baseline} d'habitude à la même heure.${alert.kind === "joins" ? "\nSi c'est un raid : \`/raid on\` puis \`/raid purge\`." : "\nVérifie qu'il n'y a pas de purge ou de problème dans un salon."}`, 0xf59e0b);
    }
  } catch { ctx.record("guild_guard_error"); }
}
client.on("guildIntegrationsUpdate", (guild) => {
  if (!guardWatch(guild)) return;
  ctx.record("integration_changed");
  ctx.auditLog(guild, ctx.settings[guild.id], "🔌 Intégrations du serveur modifiées", "Une intégration (application, bot, webhook d'abonnement) a été ajoutée, modifiée ou retirée. Vérifie dans Paramètres du serveur → Intégrations que c'est voulu.", 0xf59e0b);
});
  return { guardWatch };
}
