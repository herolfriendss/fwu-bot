import { authorize } from "../../platform/policy/authorize.js";
import { parsePndOwnerId } from "../../pnd-owner-policy.js";

export const WHITELIST_ROLE_NAME = "WHITELIST";

// WHITELIST is a protected role (AGENTS.md: manual grants only by the configured owner). The single
// OWNER is PND_OWNER_DISCORD_ID; owning the Discord guild is not enough (mission globale, décision 150).
export function canManageWhitelist(actorId, guildOwnerId, guildId = guildOwnerId, { pndOwnerId = parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID) } = {}) {
  if (!actorId || !guildId || !pndOwnerId) return false;
  return authorize({
    guildId,
    actor: { id: actorId },
    actionPolicy: { key: "whitelist.manage", minTiers: ["PND_OWNER"] },
    resolved: {
      guildId,
      guildStatus: "active",
      moduleEnabled: true,
      tiers: actorId === pndOwnerId ? ["PND_OWNER"] : [],
    },
  }).allow;
}

/** WHITELIST lifts internal limits; its role carries only Discord's Stream (Vidéo) permission (decision 109). */
export function isWhitelistMember(member, whitelistRoleId) {
  if (!member?.guild || !whitelistRoleId) return false;
  return Boolean(member.roles?.cache?.has(whitelistRoleId));
}

export function isValidWhitelistRole(role, guildId, botHighestPosition) {
  return Boolean(
    role &&
    !role.managed &&
    role.id !== guildId &&
    role.name === WHITELIST_ROLE_NAME &&
    role.position < botHighestPosition,
  );
}
