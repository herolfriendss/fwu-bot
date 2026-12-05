// FWU — actions de modération faites au clic droit : mêmes quotas que les commandes du bot
// (décision OWNER du 03/12).
//
//   micro coupé, casque coupé, exclusion temporaire → quota « tempmute »
//   déconnexion ou déplacement forcé                → quota « mv »
//   bannissement                                    → quota « ban » (annulé : membre débanni)
//   expulsion                                       → quota « kick » (signalée, impossible à annuler)
//
// L'auteur est lu dans le journal d'audit. L'OWNER configuré, le propriétaire du serveur,
// les bots et le palier 0 ne consomment rien. Au-delà du quota (ou sans droit de
// modération, ou pendant un gel du staff), l'action est annulée quand Discord le permet
// (micro, casque, exclusion) et l'auteur est signalé ; une déconnexion ne peut pas être
// annulée par un bot : elle est seulement signalée. Base injoignable ou quota non
// configuré : rien n'est annulé, l'événement est signalé.
import { AuditLogEvent } from "discord.js";
import { findMemberUpdateActor } from "./tier0-shield.js";
import { findVoiceRelocationActor } from "./anti-move.js";
import { isVoiceRelocation } from "./anti-move-policy.js";
import { ownerId, runAsActor } from "./owner-shield.js";
import { openModerationGate } from "./shared/moderation-gate.js";
import { formatQuotaRefusal } from "./shared/quotas.js";

const REVERT_REASONS = new Set(["quota", "command_forbidden", "no_access", "frozen"]);
const REASON = "Quota de modération dépassé (action faite au clic droit)";

export function nativeModerationQuotaEnabled(env = process.env) {
  return String(env.PND_NATIVE_MODERATION_QUOTA ?? "true").toLowerCase() !== "false";
}

/** Actions de modération natives visibles entre deux états vocaux. */
export function nativeVoiceActions(oldState, newState) {
  const actions = [];
  if (newState?.channelId && newState.serverMute && !oldState?.serverMute) actions.push({ kind: "micro coupé", command: "tempmute", key: "mute", undo: () => newState.setMute(false, REASON) });
  if (newState?.channelId && newState.serverDeaf && !oldState?.serverDeaf) actions.push({ kind: "casque coupé", command: "tempmute", key: "deaf", undo: () => newState.setDeaf(false, REASON) });
  return actions;
}

/** Décision pure : faut-il compter cette action pour cet auteur ? */
export function actorCountsAgainstQuota({ actorId, actorIsBot, targetId, guildOwnerId, configuredOwnerId }) {
  if (!actorId || actorIsBot || actorId === targetId) return false;
  if (configuredOwnerId && actorId === configuredOwnerId) return false;
  if (guildOwnerId && actorId === guildOwnerId) return false;
  return true;
}

async function report(audit, guild, title, lines, color) {
  try { await audit(guild, `🛡️ Clic droit — ${title}`, lines.filter(Boolean).join("\n"), color); } catch { /* un journal ne bloque rien */ }
}

/**
 * Compte une action native dans le quota de son auteur et l'annule au-delà.
 * `deps` permet de remplacer la porte de quota et la lecture d'auteur dans les tests.
 */
export async function applyNativeQuota({ guild, targetId, actorId, action, bot, audit = () => {}, record = () => {}, openGate = openModerationGate }) {
  const actor = await guild.members.fetch({ user: actorId }).catch(() => null);
  if (!actor || actor.user?.bot) return { counted: false };
  if (!actorCountsAgainstQuota({ actorId, actorIsBot: false, targetId, guildOwnerId: guild.ownerId, configuredOwnerId: ownerId() })) return { counted: false };
  const gate = await openGate({ member: actor, command: action.command, bot, targetId });
  if (gate.ok) {
    await gate.succeed(`clic droit : ${action.kind}`);
    record("native_quota_counted");
    return { counted: true, reverted: false };
  }
  const reason = gate.decision?.reason ?? "denied";
  const lines = [`Auteur : <@${actorId}>`, `Membre visé : <@${targetId}>`, `Action : **${action.kind}** (quota « ${action.command} »)`, formatQuotaRefusal(gate.decision ?? {}, action.command)];
  if (!REVERT_REASONS.has(reason) || !action.undo) {
    record("native_quota_unenforced");
    await report(audit, guild, REVERT_REASONS.has(reason) ? "action impossible à annuler" : "quota non vérifié", [...lines, action.undo ? "Rien n'a été annulé (quota indisponible ou non configuré)." : "Discord ne permet pas d'annuler une déconnexion."], 0xf59e0b);
    return { counted: false, reverted: false, reason };
  }
  try {
    await runAsActor(ownerId(), action.undo);
  } catch {
    record("native_quota_revert_error");
    await report(audit, guild, "annulation impossible", [...lines, "Permission manquante ou rôle du bot trop bas."], 0xdc2626);
    return { counted: false, reverted: false, reason };
  }
  record("native_quota_reverted");
  await report(audit, guild, "action annulée", [...lines, "Passe par les commandes du bot ou attends la fin du quota."], 0xdc2626);
  return { counted: false, reverted: true, reason };
}

/** voiceStateUpdate : micro et casque coupés, déconnexion et déplacement forcés. */
export async function handleNativeVoiceModeration(oldState, newState, { bot = "suckme", audit = () => {}, record = () => {}, env = process.env, findActor = findMemberUpdateActor, findRelocation = findVoiceRelocationActor } = {}) {
  const guild = newState?.guild ?? oldState?.guild;
  const targetId = newState?.id ?? oldState?.id;
  if (!guild || !targetId || !nativeModerationQuotaEnabled(env)) return [];
  const member = newState?.member ?? oldState?.member;
  if (member?.user?.bot) return [];
  const results = [];
  for (const action of nativeVoiceActions(oldState, newState)) {
    const actorId = await findActor(guild, targetId, [action.key]).catch(() => null);
    if (actorId) results.push(await applyNativeQuota({ guild, targetId, actorId, action, bot, audit, record }));
  }
  if (isVoiceRelocation(oldState, newState)) {
    const botId = guild.members?.me?.id ?? guild.client?.user?.id ?? null;
    const found = await findRelocation(guild, targetId, botId, oldState.channelId, newState?.channelId ?? null).catch(() => null);
    if (found?.actorId && found.actorId !== botId) {
      const action = { kind: newState?.channelId ? "déplacement forcé" : "déconnexion forcée", command: "mv", undo: null };
      results.push(await applyNativeQuota({ guild, targetId, actorId: found.actorId, action, bot, audit, record }));
    }
  }
  return results;
}

/** guildMemberUpdate : exclusion temporaire posée au clic droit. */
export async function handleNativeTimeout(oldMember, newMember, { bot = "suckme", audit = () => {}, record = () => {}, env = process.env, findActor = findMemberUpdateActor } = {}) {
  const guild = newMember?.guild;
  if (!guild || newMember.user?.bot || !nativeModerationQuotaEnabled(env)) return null;
  const until = newMember.communicationDisabledUntilTimestamp ?? null;
  if (!until || until <= Date.now() || until === (oldMember?.communicationDisabledUntilTimestamp ?? null)) return null;
  const actorId = await findActor(guild, newMember.id, ["communication_disabled_until"], { type: AuditLogEvent.MemberUpdate }).catch(() => null);
  if (!actorId) return null;
  const action = { kind: "exclusion temporaire", command: "tempmute", undo: () => newMember.timeout(null, REASON) };
  return applyNativeQuota({ guild, targetId: newMember.id, actorId, action, bot, audit, record });
}

/**
 * guildBanAdd : bannissement fait au clic droit. Quota « ban » ; au-delà, le membre est
 * débanni (il devra être réinvité : Discord ne permet pas de le faire revenir).
 * Les bannissements faits par les commandes du bot ont le bot pour auteur : ils ne sont pas recomptés.
 */
export async function handleNativeBan(ban, { bot = "suckme", audit = () => {}, record = () => {}, env = process.env, findActor = findMemberUpdateActor, apply = applyNativeQuota } = {}) {
  const guild = ban?.guild;
  const targetId = ban?.user?.id;
  if (!guild || !targetId || !nativeModerationQuotaEnabled(env)) return null;
  const actorId = await findActor(guild, targetId, null, { type: AuditLogEvent.MemberBanAdd }).catch(() => null);
  if (!actorId) return null;
  const action = { kind: "bannissement", command: "ban", undo: () => guild.bans.remove(targetId, REASON) };
  return apply({ guild, targetId, actorId, action, bot, audit, record });
}

/** guildMemberRemove : expulsion faite au clic droit. Quota « kick » ; impossible à annuler, seulement signalée. */
export async function handleNativeKick(member, { bot = "suckme", audit = () => {}, record = () => {}, env = process.env, findActor = findMemberUpdateActor, apply = applyNativeQuota } = {}) {
  const guild = member?.guild;
  if (!guild || !member?.id || member.user?.bot || !nativeModerationQuotaEnabled(env)) return null;
  const actorId = await findActor(guild, member.id, null, { type: AuditLogEvent.MemberKick }).catch(() => null);
  if (!actorId) return null;
  const action = { kind: "expulsion", command: "kick", undo: null };
  return apply({ guild, targetId: member.id, actorId, action, bot, audit, record });
}
