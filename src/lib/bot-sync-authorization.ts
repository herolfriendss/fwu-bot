import { BOT_PROFILE_IDS, BOT_PROFILES, type BotProfileId } from "./bot-profiles";

const SNOWFLAKE = /^\d{5,25}$/;
const ADMINISTRATOR = 1n << 3n;
const MANAGE_GUILD = 1n << 5n;

export const OWNER_BOT_SYNC_ACTIONS: ReadonlySet<string> = new Set([
  "set-sysplus-role",
  "set-sysplus-intelligence",
  "set-whitelist-role",
]);

/** Only the central FWU PRIME credential may reach OWNER-only bot-sync mutations. */
export function canProfilePerformOwnerBotSyncAction(profile: unknown, action: unknown): boolean {
  return profile === "fwu" && typeof action === "string" && OWNER_BOT_SYNC_ACTIONS.has(action);
}

const BOT_SYNC_ACTIONS: ReadonlySet<string> = new Set([
  ...OWNER_BOT_SYNC_ACTIONS,
  "module-settings",
  "ai-memory-clear",
  "ai-reply",
  "custom-command",
  "ai-translate",
  "ai-summary",
  "ai-rules",
  "ai-help-answer",
  "ai-action-plan",
]);

/**
 * Default-deny action matrix for the public bot-sync API.
 * Domain-specific application checks (guild/application IDs) still run afterwards.
 */
export function canProfileInvokeBotSyncAction(profile: unknown, action: unknown): boolean {
  if (typeof profile !== "string" || !BOT_PROFILE_IDS.includes(profile as BotProfileId)) return false;
  const profileId = profile as BotProfileId;
  if (BOT_PROFILES[profileId].planned) return false;
  if (typeof action !== "string" || !BOT_SYNC_ACTIONS.has(action)) return false;
  if (OWNER_BOT_SYNC_ACTIONS.has(action) || action === "module-settings") return profile === "fwu";
  if (action === "ai-memory-clear") return profile === "suckme";
  if (action === "ai-reply" || action === "ai-summary" || action === "ai-rules") return profile === "fwu";
  if (action === "ai-translate" || action === "ai-help-answer" || action === "ai-action-plan") return profile === "suckme";
  // Custom commands are profile-scoped again by application ID and guild allowlist.
  if (action === "custom-command") return true;
  return false;
}

export function isConfiguredPndOwner(actorId: unknown, configuredOwner: unknown): boolean {
  const actor = typeof actorId === "string" ? actorId.trim() : "";
  const owner = typeof configuredOwner === "string" ? configuredOwner.trim() : "";
  return SNOWFLAKE.test(actor) && SNOWFLAKE.test(owner) && actor === owner;
}

/**
 * OWNER bot-sync writes require both the authenticated central profile and the
 * configured human actor. A specialised process cannot elevate itself by
 * copying the OWNER snowflake into its request body.
 */
export function canProfilePerformConfiguredOwnerAction(
  profile: unknown,
  action: unknown,
  actorId: unknown,
  configuredOwner: unknown,
): boolean {
  return canProfilePerformOwnerBotSyncAction(profile, action)
    && isConfiguredPndOwner(actorId, configuredOwner);
}

type GuildRolePermission = { id: string; permissions: string };
type GuildModuleSettingsActor = {
  guildId: string;
  actorId: string;
  guildOwnerId: string;
  memberRoleIds: string[];
  roles: GuildRolePermission[];
};

/**
 * Mirrors the setup panel's authorization rule using fresh Discord REST data:
 * guild owner, or a member whose guild roles grant ManageGuild/Administrator.
 * Channel overwrites cannot grant either guild-level permission.
 */
export function canConfigureGuildModuleSettings(input: GuildModuleSettingsActor): boolean {
  const { guildId, actorId, guildOwnerId, memberRoleIds, roles } = input;
  if (![guildId, actorId, guildOwnerId].every((id) => typeof id === "string" && SNOWFLAKE.test(id))) {
    return false;
  }
  if (actorId === guildOwnerId) return true;
  if (!Array.isArray(memberRoleIds) || !Array.isArray(roles)) return false;

  const heldRoleIds = new Set([guildId, ...memberRoleIds]);
  let permissions = 0n;
  for (const role of roles) {
    if (!role || !heldRoleIds.has(role.id)) continue;
    try {
      permissions |= BigInt(role.permissions);
    } catch {
      return false;
    }
  }
  return (permissions & (ADMINISTRATOR | MANAGE_GUILD)) !== 0n;
}

/** A member may erase only their own AI conversation memory. */
export function canClearAiMemory(actorId: unknown, targetUserId: unknown): boolean {
  return typeof actorId === "string" && typeof targetUserId === "string"
    && SNOWFLAKE.test(actorId) && SNOWFLAKE.test(targetUserId)
    && actorId === targetUserId;
}
