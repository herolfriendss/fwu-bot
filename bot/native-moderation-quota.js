// FWU — actions de modération faites au clic droit : mêmes quotas que les commandes du bot
// (décision OWNER du 03/12).
//
//   micro coupé, casque coupé, exclusion temporaire → quota « tempmute »
//   déconnexion ou déplacement forcé                → quota « mv »
//   bannissement                                    → quota « ban » (annulé : membre débanni)
//   expulsion                                       → quota « kick » (signalée, impossible à annuler)
//   micro ou casque rétablis                        → quota « unmute »
//
// Ordre des contrôles (hotfix du 06/12) : auteur → cible → hiérarchie FWU (règle centrale de
// hierarchy-guard.js : strictement au-dessus de la cible ; pour une levée, aussi au-dessus de
// celui qui avait posé la sanction) → protections (palier 0) → quota → enregistrement.
// Un refus hiérarchique annule l'action et ne consomme aucun quota.
//
// L'auteur est lu dans le journal d'audit. L'OWNER configuré, le propriétaire du serveur,
// les bots et le palier 0 ne consomment rien. Au-delà du quota (ou sans droit de
// modération, ou pendant un gel du staff), l'action est annulée quand Discord le permet
// (micro, casque, exclusion) et l'auteur est signalé ; une déconnexion ne peut pas être
// annulée par un bot : elle est seulement signalée. Base injoignable ou quota non
// configuré : rien n'est annulé, l'événement est signalé.
import { AuditLogEvent } from "discord.js";
import { findMemberUpdateActor, isTier0Protected } from "./tier0-shield.js";
import { checkTargetHierarchy, hasFullAccess } from "./hierarchy-guard.js";
import { logCommandUsage } from "./shared/audit.js";
import { findVoiceRelocationActor } from "./anti-move.js";
import { isVoiceRelocation } from "./anti-move-policy.js";
import { ownerId, runAsActor } from "./owner-shield.js";
import { openModerationGate } from "./shared/moderation-gate.js";
import { formatQuotaRefusal } from "./shared/quotas.js";

const REVERT_REASONS = new Set(["quota", "command_forbidden", "no_access", "frozen"]);
const REASON = "Quota de modération dépassé (action faite au clic droit)";
const HIERARCHY_REASON = "Hiérarchie du staff : action au clic droit sur un rang égal ou supérieur";
const AUDIT_MAX_AGE_MS = 20_000;
let historyWaits = [0, 500, 1200]; // le journal d'audit arrive parfois après l'événement Discord

/** Tests : lectures du journal d'audit sans attente. */
export function setNativeAuditWaitsForTests(waits) {
  historyWaits = waits;
}

/** Explication montrée à l'auteur (message privé), par motif de refus. */
export const NATIVE_REFUSAL_TEXT = Object.freeze({
  hierarchy: "la cible a un rang égal ou supérieur au tien",
  superior_sanction: "cette sanction vocale a été posée par un rang égal ou supérieur au tien",
  self_lift: "tu ne peux pas lever ta propre sanction vocale",
  quota: "ton quota de modération est épuisé pour le moment",
  command_forbidden: "ton palier n'a pas le droit d'utiliser cette action (quota à 0)",
  no_access: "aucun palier de modération n'est associé à tes rôles (l'OWNER le règle avec /quota palier)",
  frozen: "le staff est gelé (mode urgence)",
});

export function nativeModerationQuotaEnabled(env = process.env) {
  return String(env.PND_NATIVE_MODERATION_QUOTA ?? "true").toLowerCase() !== "false";
}

/** Actions de modération natives visibles entre deux états vocaux. */
export function nativeVoiceActions(oldState, newState) {
  const actions = [];
  if (newState?.channelId && newState.serverMute && !oldState?.serverMute) actions.push({ kind: "micro coupé", command: "tempmute", key: "mute", hierarchy: true, undo: (reason = REASON) => newState.setMute(false, reason) });
  if (newState?.channelId && newState.serverDeaf && !oldState?.serverDeaf) actions.push({ kind: "casque coupé", command: "tempmute", key: "deaf", hierarchy: true, undo: (reason = REASON) => newState.setDeaf(false, reason) });
  return actions;
}

/**
 * Levées natives (micro ou casque rétablis par le serveur) pendant que le membre est en vocal.
 * Un départ du salon ne change pas serverMute : ce n'est jamais une levée.
 */
export function nativeVoiceLifts(oldState, newState) {
  const lifts = [];
  if (newState?.channelId && oldState?.channelId && oldState.serverMute && newState.serverMute === false) lifts.push({ kind: "micro rétabli", command: "unmute", key: "mute", hierarchy: true, lift: true, undo: (reason = REASON) => newState.setMute(true, reason) });
  if (newState?.channelId && oldState?.channelId && oldState.serverDeaf && newState.serverDeaf === false) lifts.push({ kind: "casque rétabli", command: "unmute", key: "deaf", hierarchy: true, lift: true, undo: (reason = REASON) => newState.setDeaf(true, reason) });
  return lifts;
}

/**
 * Journal d'audit : qui vient de lever le drapeau `key` (mute/deaf) et qui l'avait posé.
 * Les entrées sont lues de la plus récente à la plus ancienne ; la levée doit être récente.
 */
export async function findVoiceFlagHistory(guild, targetId, key, { waits = historyWaits, now = () => Date.now() } = {}) {
  for (const wait of waits) {
    if (wait) await new Promise((resolve) => { setTimeout(resolve, wait); });
    const logs = await guild.fetchAuditLogs?.({ type: AuditLogEvent.MemberUpdate, limit: 25 }).catch(() => null);
    if (!logs) continue;
    const entries = [...logs.entries.values()].filter((item) => item?.target?.id === targetId);
    const change = (item) => (item.changes ?? []).find((c) => c.key === key);
    const liftIndex = entries.findIndex((item) => change(item)?.new === false && now() - Number(item.createdTimestamp ?? 0) < AUDIT_MAX_AGE_MS);
    if (liftIndex < 0) continue;
    const lift = entries[liftIndex];
    const applied = entries.slice(liftIndex + 1).find((item) => change(item)?.new === true) ?? null;
    return {
      liftedBy: lift.executor?.id ?? lift.executorId ?? null,
      appliedBy: applied ? (applied.executor?.id ?? applied.executorId ?? null) : null,
      appliedByBot: Boolean(applied?.executor?.bot),
    };
  }
  return null;
}

/**
 * Hiérarchie FWU pour une action native (règle centrale de hierarchy-guard.js) :
 * l'auteur doit être strictement au-dessus de la cible ; pour une levée, aussi au-dessus de
 * la personne qui avait posé la sanction. OWNER configuré et propriétaire du serveur : accès complet.
 * Retourne un motif de refus ou null.
 */
export async function nativeHierarchyRefusal({ guild, actorId, targetId, action, check = checkTargetHierarchy }) {
  if (!action?.hierarchy) return null;
  const full = hasFullAccess(actorId, { guildOwnerId: guild.ownerId, pndOwnerId: ownerId() });
  if (action.lift) {
    if (actorId === targetId && !full) return "self_lift";
    const muter = action.appliedBy;
    if (muter && !action.appliedByBot && muter !== actorId && !full && (await check(guild, actorId, muter))) return "superior_sanction";
  }
  if (actorId !== targetId && (await check(guild, actorId, targetId))) return "hierarchy";
  return null;
}

/** Vrai si le membre porte un des rôles staff FWU configurés par ID (jamais par nom). */
export function isConfiguredStaff(member, roleIds = []) {
  const ids = (roleIds ?? []).filter(Boolean).map(String);
  if (!ids.length) return false;
  const cache = member?.roles?.cache;
  return ids.some((id) => Boolean(cache?.has?.(id)));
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
export async function applyNativeQuota({ guild, targetId, actorId, action, bot, audit = () => {}, record = () => {}, openGate = openModerationGate, checkHierarchy = checkTargetHierarchy, isProtected = isTier0Protected, logUsage = logCommandUsage, staffRoleIds = () => [] }) {
  // 1. Acteur et cible. Les actions des bots (dont nos propres annulations) ne sont jamais rejouées.
  const actor = await guild.members.fetch({ user: actorId }).catch(() => null);
  if (!actor || actor.user?.bot) return { counted: false };
  // 2. Hiérarchie (OWNER et propriétaire du serveur : accès complet ; levée de sa propre sanction refusée).
  const refusal = await nativeHierarchyRefusal({ guild, actorId, targetId, action, check: checkHierarchy });
  if (refusal) {
    const lines = [`Auteur : <@${actorId}>`, `Membre visé : <@${targetId}>`, action.appliedBy ? `Sanction posée par : <@${action.appliedBy}>` : null, `Action : **${action.kind}**`, `Refus : ${NATIVE_REFUSAL_TEXT[refusal]}`];
    await logUsage({ guildId: guild.id, userId: actorId, bot, command: action.command, targetId, outcome: "denied", detail: `clic droit : ${action.kind} · ${refusal}` });
    return revertNative({ guild, actor, targetId, action, reason: refusal, lines, audit, record, undoReason: HIERARCHY_REASON, counter: "native_hierarchy" });
  }
  // 3. Protections : un palier 0 visé est rétabli par le bouclier du palier 0 ; rien n'est décompté.
  if (!action.lift && action.hierarchy) {
    const target = await guild.members.fetch({ user: targetId }).catch(() => null);
    if (target && (await isProtected(target).catch(() => false))) return { counted: false, protected: true };
  }
  // 4. Quota : OWNER, propriétaire du serveur et soi-même ne consomment rien (bypass complet).
  if (!actorCountsAgainstQuota({ actorId, actorIsBot: false, targetId, guildOwnerId: guild.ownerId, configuredOwnerId: ownerId() })) return { counted: false };
  const gate = await openGate({ member: actor, command: action.command, bot, targetId });
  if (gate.ok) {
    // L'action Discord a déjà eu lieu : un seul enregistrement, en succès.
    await gate.succeed(`clic droit : ${action.kind}`);
    record("native_quota_counted");
    return { counted: true, reverted: false };
  }
  const reason = gate.decision?.reason ?? "denied";
  const lines = [`Auteur : <@${actorId}>${gate.decision?.tier != null ? ` (palier ${gate.decision.tier} %)` : ""}`, `Membre visé : <@${targetId}>`, `Action : **${action.kind}** (quota « ${action.command} »)`, formatQuotaRefusal(gate.decision ?? {}, action.command)];
  // Décision 128 : un SYS+ ou ADMIN+ configuré (par ID) qui a passé la hiérarchie n'est pas
  // annulé faute de palier associé — c'était la cause du « mute puis démute » de la décision 127.
  // Un membre qui n'a que la permission Discord native, sans rôle staff FWU, reste annulé.
  if (reason === "no_access" && isConfiguredStaff(actor, staffRoleIds(guild))) {
    record("native_quota_staff_unmapped");
    await report(audit, guild, "palier non associé", [...lines, "Action conservée : l'auteur est SYS+ ou ADMIN+. Associe-lui un palier avec /quota palier pour appliquer un quota."], 0xf59e0b);
    return { counted: false, reverted: false, reason };
  }
  if (!REVERT_REASONS.has(reason) || !action.undo) {
    record("native_quota_unenforced");
    await report(audit, guild, REVERT_REASONS.has(reason) ? "action impossible à annuler" : "quota non vérifié", [...lines, action.undo ? "Rien n'a été annulé (quota indisponible ou non configuré)." : "Discord ne permet pas d'annuler une déconnexion."], 0xf59e0b);
    return { counted: false, reverted: false, reason };
  }
  return revertNative({ guild, actor, targetId, action, reason, lines, audit, record, undoReason: REASON, counter: "native_quota" });
}

async function notifyActor(actor, action, reason) {
  const why = NATIVE_REFUSAL_TEXT[reason];
  if (!why || typeof actor?.send !== "function") return;
  try { await actor.send({ content: `⛔ Ton action « ${action.kind} » au clic droit a été annulée : ${why}.` }); } catch { /* MP fermés */ }
}

/** Annule une action native refusée (quand Discord le permet), la signale et prévient l'auteur. */
async function revertNative({ guild, actor, targetId, action, reason, lines, audit, record, undoReason, counter }) {
  if (!action.undo) {
    record(`${counter}_unenforced`);
    await report(audit, guild, "action impossible à annuler", [...lines, "Discord ne permet pas d'annuler cette action."], 0xf59e0b);
    return { counted: false, reverted: false, reason };
  }
  try {
    await runAsActor(ownerId(), () => action.undo(undoReason));
  } catch {
    record(`${counter}_revert_error`);
    await report(audit, guild, "annulation impossible", [...lines, "Permission manquante ou rôle du bot trop bas."], 0xdc2626);
    return { counted: false, reverted: false, reason };
  }
  record(`${counter}_reverted`);
  await report(audit, guild, "action annulée", [...lines, counter === "native_quota" ? "Passe par les commandes du bot ou attends la fin du quota." : "Seul un rang strictement supérieur peut faire cette action."], 0xdc2626);
  await notifyActor(actor, action, reason);
  return { counted: false, reverted: true, reason, targetId };
}

/** voiceStateUpdate : micro et casque coupés, déconnexion et déplacement forcés. */
export async function handleNativeVoiceModeration(oldState, newState, { bot = "suckme", audit = () => {}, record = () => {}, env = process.env, findActor = findMemberUpdateActor, findRelocation = findVoiceRelocationActor, findHistory = findVoiceFlagHistory, applyDeps = {} } = {}) {
  const guild = newState?.guild ?? oldState?.guild;
  const targetId = newState?.id ?? oldState?.id;
  if (!guild || !targetId || !nativeModerationQuotaEnabled(env)) return [];
  const member = newState?.member ?? oldState?.member;
  if (member?.user?.bot) return [];
  const results = [];
  for (const action of nativeVoiceActions(oldState, newState)) {
    const actorId = await findActor(guild, targetId, [action.key]).catch(() => null);
    if (actorId) results.push(await applyNativeQuota({ guild, targetId, actorId, action, bot, audit, record, ...applyDeps }));
  }
  for (const lift of nativeVoiceLifts(oldState, newState)) {
    const found = await findHistory(guild, targetId, lift.key).catch(() => null);
    if (!found?.liftedBy) continue;
    const action = { ...lift, appliedBy: found.appliedBy, appliedByBot: found.appliedByBot };
    results.push(await applyNativeQuota({ guild, targetId, actorId: found.liftedBy, action, bot, audit, record, ...applyDeps }));
  }
  if (isVoiceRelocation(oldState, newState)) {
    const botId = guild.members?.me?.id ?? guild.client?.user?.id ?? null;
    const found = await findRelocation(guild, targetId, botId, oldState.channelId, newState?.channelId ?? null).catch(() => null);
    if (found?.actorId && found.actorId !== botId) {
      const action = { kind: newState?.channelId ? "déplacement forcé" : "déconnexion forcée", command: "mv", undo: null };
      results.push(await applyNativeQuota({ guild, targetId, actorId: found.actorId, action, bot, audit, record, ...applyDeps }));
    }
  }
  return results;
}

/** guildMemberUpdate : exclusion temporaire posée au clic droit. */
export async function handleNativeTimeout(oldMember, newMember, { bot = "suckme", audit = () => {}, record = () => {}, env = process.env, findActor = findMemberUpdateActor, applyDeps = {} } = {}) {
  const guild = newMember?.guild;
  if (!guild || newMember.user?.bot || !nativeModerationQuotaEnabled(env)) return null;
  const until = newMember.communicationDisabledUntilTimestamp ?? null;
  if (!until || until <= Date.now() || until === (oldMember?.communicationDisabledUntilTimestamp ?? null)) return null;
  const actorId = await findActor(guild, newMember.id, ["communication_disabled_until"], { type: AuditLogEvent.MemberUpdate }).catch(() => null);
  if (!actorId) return null;
  const action = { kind: "exclusion temporaire", command: "tempmute", hierarchy: true, undo: (reason = REASON) => newMember.timeout(null, reason) };
  return applyNativeQuota({ guild, targetId: newMember.id, actorId, action, bot, audit, record, ...applyDeps });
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
