// FWU — rôles : toute décision passe par le bot (décision OWNER du 03/12).
//
// Un rang, un dérang ou tout autre changement de rôle fait au clic droit par un membre du
// staff est annulé aussitôt et signalé dans les logs. Restent libres : l'OWNER configuré,
// le propriétaire Discord du serveur, les bots (dont les bots FWU) et le membre lui-même
// quand il n'a pas « Gérer les rôles » (rôles d'accueil ou en libre-service).
// L'auteur est lu dans le journal d'audit ; s'il est introuvable, rien n'est annulé
// (pas de décision à l'aveugle) mais l'événement est signalé.
// L'annulation remet seulement l'état précédent : ce n'est jamais un don de rôle.
import { AuditLogEvent, PermissionFlagsBits } from "discord.js";
import { ownerId, runAsActor } from "./owner-shield.js";

const REVERT_MAX = 8;
const REVERT_WINDOW_MS = 60_000;
const AUDIT_MAX_AGE_MS = 20_000;
const REASON = "Rôles : décision réservée au bot (clic droit annulé)";
const history = new Map();
let auditWaits = [0, 600, 1500];

export function setManualRoleAuditWaitsForTests(waits) { auditWaits = waits; }
export function resetManualRoleGuardState() { history.clear(); usedEntries.clear(); }

export function manualRoleGuardEnabled(env = process.env) {
  return String(env.PND_MANUAL_ROLE_GUARD ?? "true").toLowerCase() !== "false";
}

/** Rôles ajoutés et retirés entre deux états d'un membre (@everyone et rôles gérés exclus). */
export function roleDiff(oldMember, newMember) {
  const before = oldMember?.roles?.cache ?? new Map();
  const after = newMember?.roles?.cache ?? new Map();
  const everyone = newMember?.guild?.id;
  const keep = (role) => role && role.id !== everyone && !role.managed;
  return {
    added: [...after.values()].filter((role) => keep(role) && !before.has(role.id)),
    removed: [...before.values()].filter((role) => keep(role) && !after.has(role.id)),
  };
}

function entryRoleIds(entry, key) {
  const ids = new Set();
  for (const change of entry?.changes ?? []) {
    if (change.key !== key) continue;
    for (const role of change.new ?? []) if (role?.id) ids.add(role.id);
  }
  return ids;
}

const usedEntries = new Map(); // entry id → expiry, so one audit entry explains one change only

/**
 * Entrée du journal d'audit qui explique ce changement (null si absente). La direction
 * compte : un rôle ajouté doit figurer dans « $add », un rôle retiré dans « $remove ».
 * Sans cela, l'annulation du bot serait attribuée à l'auteur initial (boucle).
 */
export async function findRoleUpdateEntry(guild, targetId, { addedIds = [], removedIds = [] }, { waits = auditWaits, now = () => Date.now() } = {}) {
  for (const wait of waits) {
    if (wait) await new Promise((resolve) => { setTimeout(resolve, wait); });
    const logs = await guild.fetchAuditLogs?.({ type: AuditLogEvent.MemberRoleUpdate, limit: 10 }).catch(() => null);
    if (!logs) continue;
    const at = now();
    for (const [id, expiry] of usedEntries) if (expiry < at) usedEntries.delete(id);
    const entry = [...logs.entries.values()].find((item) => item?.target?.id === targetId
      && !usedEntries.has(item.id)
      && at - Number(item.createdTimestamp ?? 0) < AUDIT_MAX_AGE_MS
      && (addedIds.some((id) => entryRoleIds(item, "$add").has(id))
        || removedIds.some((id) => entryRoleIds(item, "$remove").has(id))));
    if (entry) {
      if (entry.id) usedEntries.set(entry.id, at + AUDIT_MAX_AGE_MS * 3);
      return entry;
    }
  }
  return null;
}

/**
 * Décision pure : l'auteur peut-il changer ces rôles à la main ?
 * `actor` : { id, bot, canManageRoles } ou null si inconnu.
 */
export function manualRoleChangeAllowed({ actor, memberId, guildOwnerId, configuredOwnerId }) {
  if (!actor?.id) return { allowed: true, reason: "unknown" };
  if (actor.bot) return { allowed: true, reason: "bot" };
  if (configuredOwnerId && actor.id === configuredOwnerId) return { allowed: true, reason: "owner" };
  if (guildOwnerId && actor.id === guildOwnerId) return { allowed: true, reason: "guild-owner" };
  if (actor.id === memberId && !actor.canManageRoles) return { allowed: true, reason: "self-service" };
  return { allowed: false, reason: "manual" };
}

function takeSlot(key, now = Date.now()) {
  const recent = (history.get(key) ?? []).filter((at) => now - at < REVERT_WINDOW_MS);
  if (recent.length >= REVERT_MAX) { history.set(key, recent); return false; }
  recent.push(now);
  history.set(key, recent);
  return true;
}

async function report(audit, guild, title, lines, color) {
  try { await audit(guild, `🛡️ Rôles — ${title}`, lines.filter(Boolean).join("\n"), color); } catch { /* un journal ne bloque rien */ }
}

const mentionRoles = (roles) => roles.map((role) => `<@&${role.id}>`).join(", ");

/** guildMemberUpdate : annule les changements de rôle faits à la main par le staff. */
export async function handleManualRoleUpdate(oldMember, newMember, { audit = () => {}, record = () => {}, env = process.env } = {}) {
  const guild = newMember?.guild;
  if (!guild || newMember.user?.bot || !manualRoleGuardEnabled(env)) return { reverted: false };
  const { added, removed } = roleDiff(oldMember, newMember);
  if (!added.length && !removed.length) return { reverted: false };

  const entry = await findRoleUpdateEntry(guild, newMember.id, { addedIds: added.map((role) => role.id), removedIds: removed.map((role) => role.id) });
  const executor = entry?.executor ?? null;
  const executorId = executor?.id ?? entry?.executorId ?? null;
  let canManageRoles = false;
  if (executorId && !executor?.bot) {
    const actorMember = await guild.members.fetch({ user: executorId }).catch(() => null);
    canManageRoles = Boolean(actorMember?.permissions?.has?.(PermissionFlagsBits.ManageRoles));
  }
  const decision = manualRoleChangeAllowed({
    actor: executorId ? { id: executorId, bot: Boolean(executor?.bot), canManageRoles } : null,
    memberId: newMember.id,
    guildOwnerId: guild.ownerId,
    configuredOwnerId: ownerId(),
  });
  if (decision.allowed) return { reverted: false, reason: decision.reason };

  const details = [
    `Membre : <@${newMember.id}>`,
    `Auteur : <@${executorId}>`,
    added.length ? `Rôles ajoutés : ${mentionRoles(added)}` : null,
    removed.length ? `Rôles retirés : ${mentionRoles(removed)}` : null,
  ];
  if (!takeSlot(`${guild.id}:${executorId}`)) {
    record("manual_role_loop_stopped");
    await report(audit, guild, "annulations suspendues", [...details, "Plus de 8 annulations en 1 minute pour cet auteur : intervention humaine requise."], 0xdc2626);
    return { reverted: false, reason: "loop" };
  }
  try {
    await runAsActor(ownerId(), async () => {
      if (added.length) await newMember.roles.remove(added.map((role) => role.id), REASON);
      if (removed.length) await newMember.roles.add(removed.map((role) => role.id), REASON);
    });
  } catch (error) {
    record("manual_role_revert_error");
    await report(audit, guild, "annulation impossible", [...details, error?.code === 50013 ? "Permission manquante ou rôle du bot trop bas." : "Discord a refusé l'annulation."], 0xdc2626);
    return { reverted: false, reason: "error" };
  }
  record("manual_role_reverted");
  await report(audit, guild, "changement manuel annulé", [...details, "Les rangs et dérangs passent par les commandes du bot."], 0xf59e0b);
  return { reverted: true, reason: "manual" };
}
