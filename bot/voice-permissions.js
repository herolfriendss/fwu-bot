export const CONNECT = 1n << 20n;
export const MANAGE_CHANNELS = 1n << 4n;
export const ADMINISTRATOR = 1n << 3n;
export const MOVE_MEMBERS = 1n << 24n;

const VOICE_COMMANDS = new Set(["=panel", "=pv", "=access", "=unaccess"]);

export function canManageVoice(permissions) {
  try {
    const bits = BigInt(permissions);
    return (bits & (MANAGE_CHANNELS | ADMINISTRATOR)) !== 0n;
  } catch { return false; }
}

export function canUseVoiceCommand(rawCommand, permissions, memberRoleIds, access, isOwner = false, adminPlusRoleId = null, sysPlusRoleId = null) {
  // =unpv restores what =pv changed: same authorization.
  const command = rawCommand === "=unpv" ? "=pv" : rawCommand;
  if (!VOICE_COMMANDS.has(command)) return false;
  let bits;
  try { bits = BigInt(permissions); } catch { return false; }
  if (isOwner || (bits & ADMINISTRATOR) !== 0n) return true;
  if (sysPlusRoleId && memberRoleIds.includes(sysPlusRoleId)) return true;
  if (command === "=access" || command === "=unaccess") return canManageVoice(bits);

  // ADMIN+ can use the general panel and private toggle, but not individual
  // access-grant commands (=access / =unaccess).
  if (adminPlusRoleId && memberRoleIds.includes(adminPlusRoleId)) return true;

  const allowed = access?.[command === "=panel" ? "panelRoleIds" : "pvRoleIds"];
  if (allowed == null) return canManageVoice(bits);
  if (!Array.isArray(allowed)) return false;
  return memberRoleIds.some((id) => allowed.includes(id));
}

export function connectState(allow, deny) {
  return (BigInt(deny) & CONNECT) !== 0n ? false : (BigInt(allow) & CONNECT) !== 0n ? true : null;
}

// Lock every existing role AND member overwrite: @everyone alone is insufficient.
// A private voice blocks everyone except: the SYS+ role, the OWNER, the channel owner
// (who locked it) and the bot. Individual /access grants can be added afterwards.
/**
 * Salon privatisé : tout le monde est refusé sauf le responsable, le bot et l'OWNER.
 * `bypassRoleIds` = rôles qui peuvent quand même entrer (hiérarchie, voir privateVoiceBypassRoles).
 */
export function privateVoicePlan(overwrites, everyoneId, actorId, botId, { sysPlusRoleId = null, whitelistRoleId = null, bypassRoleIds = null, pndOwnerId = null, strict = false } = {}) {
  const targets = new Map(overwrites.map((o) => [o.id, { id: o.id, type: o.type, Connect: false }]));
  targets.set(everyoneId, { id: everyoneId, type: 0, Connect: false });
  const allowed = strict ? [] : (bypassRoleIds ?? [sysPlusRoleId, whitelistRoleId]);
  for (const roleId of allowed) {
    if (roleId && roleId !== everyoneId) targets.set(roleId, { id: roleId, type: 0, Connect: true });
  }
  if (pndOwnerId) targets.set(pndOwnerId, { id: pndOwnerId, type: 1, Connect: true });
  if (actorId) targets.set(actorId, { id: actorId, type: 1, Connect: true });
  if (botId) targets.set(botId, { id: botId, type: 1, Connect: true });
  return [...targets.values()];
}

export function restoreVoicePlan(current, original) {
  const targets = new Map(original.map((o) => [o.id, o]));
  for (const o of current) if (!targets.has(o.id)) targets.set(o.id, { id: o.id, type: o.type, allow: "0", deny: "0" });
  return [...targets.values()].map((o) => ({ id: o.id, type: o.type, Connect: connectState(o.allow, o.deny) }));
}

export function voiceCommand(content) {
  const name = content.trim().split(/\s+/)[0]?.toLowerCase();
  return ["=panel", "=pv", "=unpv", "=access", "=unaccess", "=accesliste", "=accesreset", "=amis", "=demandevocal", "=menotte", "=unmenotte", "=menotteinfo", "=vocalpresence", "=anti-moove", "=anti-move", "=wakeup"].includes(name) ? (name === "=anti-move" ? "=anti-moove" : name) : null;
}

/**
 * Hiérarchie d'accès à un salon privatisé (décision OWNER du 05/12) :
 * - privatisé par un palier 0 % (ou l'OWNER) : personne ne passe (strict) ;
 * - privatisé par un SYS+ : seuls le rôle SYS+ et les rôles de palier égal ou supérieur au sien ;
 *   la WHITELIST ne suffit pas ;
 * - privatisé par un autre membre : SYS+ et WHITELIST passent.
 * `lockerTier` = palier du responsable (null = aucun), `roleTiers` = [{ roleId, tier }].
 */
export function privateVoiceBypassRoles({ lockerTier = null, lockerIsSysPlus = false, sysPlusRoleId = null, whitelistRoleId = null, roleTiers = [] } = {}) {
  if (lockerTier === 0) return { strict: true, roleIds: [] };
  if (lockerIsSysPlus) {
    const higher = lockerTier == null ? [] : roleTiers.filter((row) => Number(row.tier) <= lockerTier).map((row) => row.roleId);
    return { strict: false, roleIds: [...new Set([sysPlusRoleId, ...higher].filter(Boolean))] };
  }
  return { strict: false, roleIds: [...new Set([sysPlusRoleId, whitelistRoleId].filter(Boolean))] };
}
