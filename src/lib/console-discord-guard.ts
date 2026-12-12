// Garde des actions Discord lancées depuis la console web.
// Le jeton du bot ne doit pas servir à sortir de l'allowlist, à réveiller MZ,
// à ping @everyone/@here pour un co-gérant, ni à toucher un rôle à pouvoir.
import { isAllowedDiscordGuild } from "./discord-guild-access";

/** Même identifiant que la source MZ réservée dans bot/logs-config.js. */
export const MZ_SOURCE_GUILD_ID = "1505904703563894814";

const PRIVILEGED_PERMISSIONS = [
  ["Administrator", 1n << 3n],
  ["ManageGuild", 1n << 5n],
  ["ManageRoles", 1n << 28n],
  ["ManageChannels", 1n << 4n],
  ["ManageWebhooks", 1n << 29n],
  ["BanMembers", 1n << 2n],
  ["KickMembers", 1n << 1n],
  ["ModerateMembers", 1n << 40n],
  ["ManageMessages", 1n << 13n],
  ["MentionEveryone", 1n << 17n],
  ["ManageNicknames", 1n << 27n],
  ["ManageGuildExpressions", 1n << 30n],
  ["ManageEvents", 1n << 33n],
  ["ManageThreads", 1n << 34n],
  ["MoveMembers", 1n << 24n],
  ["MuteMembers", 1n << 22n],
  ["DeafenMembers", 1n << 23n],
  ["ViewAuditLog", 1n << 7n],
] as const;

export const PRIVILEGED_PERMISSION_NAMES = PRIVILEGED_PERMISSIONS.map(([name]) => name);

type AccessSettings = {
  sysPlus?: { roleId?: string | null; whitelistRoleId?: string | null };
  adminPlus?: { roleId?: string | null };
};

const SNOWFLAKE = /^\d{5,25}$/;

/** Vrai seulement si l'hôte du site a une allowlist explicite. Vide = la console ne sert aucun serveur. */
export function consoleAllowlistConfigured(env: Record<string, string | undefined> = process.env): boolean {
  const configured = env["FWU_ALLOWED_GUILD_IDS"] ?? env["V4_ALLOWED_GUILD_IDS"];
  return typeof configured === "string" && configured.split(/[\s,;]+/).some((id) => SNOWFLAKE.test(id.trim()));
}

export const CONSOLE_ALLOWLIST_MISSING = "Allowlist absente sur l'hôte du site : définis FWU_ALLOWED_GUILD_IDS (les mêmes identifiants de serveurs que le bot). Sans elle, la console ne peut agir sur aucun serveur.";

/** Allowlist explicite, et MZ reste éteint tant que PND_MZ_ENABLED n'est pas "true". */
export function isConsoleGuildAllowed(
  guildId: unknown,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const configured = env["FWU_ALLOWED_GUILD_IDS"] ?? env["V4_ALLOWED_GUILD_IDS"];
  if (!isAllowedDiscordGuild(guildId, configured)) return false;
  if (guildId === MZ_SOURCE_GUILD_ID && env["PND_MZ_ENABLED"] !== "true") return false;
  return true;
}

/**
 * Mentions d'un message envoyé par le site. @everyone, @here et les rôles
 * ne partent que si l'OWNER les a écrits lui-même. Un co-gérant ne peut pas
 * s'en servir pour ping via le jeton du bot.
 */
export function dashboardAllowedMentions(content: string): { parse: Array<"users"> } {
  return /<@!?\d{5,25}>/.test(String(content ?? "")) ? { parse: ["users"] } : { parse: [] };
}

/** Permission illisible = protégée (échec fermé). */
export function roleIsPrivileged(permissions: unknown): boolean {
  if (typeof permissions !== "string" || !/^\d{1,30}$/.test(permissions)) return true;
  let bits: bigint;
  try {
    bits = BigInt(permissions);
  } catch {
    return true;
  }
  return PRIVILEGED_PERMISSIONS.some(([, bit]) => (bits & bit) === bit);
}

export function accessRoleIds(settings: AccessSettings | null | undefined): Set<string> {
  const ids = [settings?.sysPlus?.roleId, settings?.sysPlus?.whitelistRoleId, settings?.adminPlus?.roleId];
  return new Set(ids.filter((id): id is string => typeof id === "string" && /^\d{5,25}$/.test(id)));
}

export function roleGrantBlocked(roleId: string, permissions: unknown, accessIds: ReadonlySet<string>): boolean {
  return accessIds.has(roleId) || roleIsPrivileged(permissions);
}

export function memberHoldsProtectedRole(
  memberRoleIds: readonly string[],
  roles: readonly { id: string; permissions: string }[],
  accessIds: ReadonlySet<string>,
): boolean {
  const permissions = new Map(roles.map((role) => [role.id, role.permissions]));
  return memberRoleIds.some((id) => accessIds.has(id) || roleIsPrivileged(permissions.get(id)));
}
