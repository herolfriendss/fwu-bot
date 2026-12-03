import { timingSafeEqual } from "node:crypto";
import { BOT_PROFILE_IDS, BOT_PROFILES, type BotProfileId } from "./bot-profiles";

type Env = Record<string, string | undefined>;

const PROFILE_SECRET_ENV: Record<BotProfileId, string> = {
  fwu: "BOT_SYNC_SECRET_FWU",
  guard: "BOT_SYNC_SECRET_GUARD",
  fdpdlavoc: "BOT_SYNC_SECRET_FDPDLAVOC",
  suckme: "BOT_SYNC_SECRET_SUCKME",
  fisc: "BOT_SYNC_SECRET_FISC",
  investplus: "BOT_SYNC_SECRET_INVESTPLUS",
  social: "BOT_SYNC_SECRET_SOCIAL",
  event: "BOT_SYNC_SECRET_EVENT",
  dispatch: "BOT_SYNC_SECRET_DISPATCH",
  arcade: "BOT_SYNC_SECRET_ARCADE",
  authority: "BOT_SYNC_SECRET_AUTHORITY",
};

const PROFILE_APPLICATION_ENV: Record<BotProfileId, string> = {
  fwu: "DISCORD_CLIENT_ID",
  guard: "BOT_APPLICATION_ID_GUARD",
  fdpdlavoc: "BOT_APPLICATION_ID_FDPDLAVOC",
  suckme: "BOT_APPLICATION_ID_SUCKME",
  fisc: "BOT_APPLICATION_ID_FISC",
  investplus: "BOT_APPLICATION_ID_INVESTPLUS",
  social: "BOT_APPLICATION_ID_SOCIAL",
  event: "BOT_APPLICATION_ID_EVENT",
  dispatch: "BOT_APPLICATION_ID_DISPATCH",
  arcade: "BOT_APPLICATION_ID_ARCADE",
  authority: "BOT_APPLICATION_ID_AUTHORITY",
};

const PROFILE_GUILD_ENV: Partial<Record<BotProfileId, string>> = {
  guard: "PND_GUARD_GUILD_IDS",
  fdpdlavoc: "PND_FDPDLAVOC_GUILD_IDS",
  suckme: "PND_SUCKME_GUILD_IDS",
  fisc: "PND_FISC_GUILD_IDS",
  investplus: "PND_INVESTPLUS_GUILD_IDS",
  social: "PND_SOCIAL_GUILD_IDS",
  event: "PND_EVENT_GUILD_IDS",
  dispatch: "PND_DISPATCH_GUILD_IDS",
  arcade: "PND_ARCADE_GUILD_IDS",
  authority: "PND_AUTHORITY_GUILD_IDS",
};

const SNOWFLAKE = /^\d{5,25}$/;

/** Returns the profile-specific server secret variable. */
export function botSyncSecretEnv(profile: BotProfileId): string {
  return PROFILE_SECRET_ENV[profile];
}

/**
 * Compatibility mode (OWNER decision 2026-12-03): a VPS installed before the per-profile
 * hardening only has the historical shared BOT_SYNC_SECRET. A shipped profile without its
 * own secret is then authenticated with that shared key, still bound to the profile named
 * in the bearer (`<profile>.<secret>`) — the same trust level as before the hardening.
 * A dedicated BOT_SYNC_SECRET_<PROFILE> always wins once configured. A bare legacy bearer
 * (no profile label) stays refused.
 */
export function profileSyncSecret(profile: BotProfileId, env: Env = process.env): string {
  const dedicated = String(env[PROFILE_SECRET_ENV[profile]] ?? "").trim();
  if (dedicated) return dedicated;
  return String(env["BOT_SYNC_SECRET"] ?? "").trim();
}

/** True when at least one shipped profile relies on the shared legacy key (diagnostics). */
export function usesLegacySharedSecret(env: Env = process.env): boolean {
  return BOT_PROFILE_IDS.some((profile) => !BOT_PROFILES[profile].planned
    && !String(env[PROFILE_SECRET_ENV[profile]] ?? "").trim()
    && String(env["BOT_SYNC_SECRET"] ?? "").trim().length >= 32);
}

/** Refuse credential reuse across profiles: changing the bearer profile label must not impersonate another bot. */
export function profileSecretsAreDistinct(env: Env = process.env): boolean {
  const configured = BOT_PROFILE_IDS
    .map((profile) => String(env[PROFILE_SECRET_ENV[profile]] ?? "").trim())
    .filter(Boolean);
  return new Set(configured).size === configured.length;
}

/** Parse one profile-scoped bearer credential and compare its key in constant time. */
export function authenticateBotProfile(request: Request, env: Env = process.env): BotProfileId | null {
  if (!profileSecretsAreDistinct(env)) return null;
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(fwu|guard|fdpdlavoc|suckme|fisc|investplus|social|event|dispatch|arcade|authority)\.([A-Za-z0-9_-]{32,256})$/i.exec(header);
  if (!match) return null;
  const profileName = match[1]?.toLowerCase();
  const credential = match[2];
  if (!profileName || !credential) return null;
  const profile = profileName as BotProfileId;
  if (BOT_PROFILES[profile]?.planned) return null;
  if (!BOT_PROFILE_IDS.includes(profile)) return null;
  const expected = profileSyncSecret(profile, env);
  if (expected.length < 32 || expected.length > 256) return null;
  const received = Buffer.from(credential, "utf8");
  const wanted = Buffer.from(expected, "utf8");
  if (received.length !== wanted.length || !timingSafeEqual(received, wanted)) return null;
  return profile;
}

/**
 * A missing or malformed allowlist is a hard denial, never an allow-all default.
 * Compatibility mode: a shipped specialised profile without its own list uses the FWU list
 * (never broader than the servers FWU itself is allowed on).
 */
export function profileGuildAllowlist(profile: BotProfileId, env: Env = process.env): string[] {
  const specific = PROFILE_GUILD_ENV[profile];
  const fwuList = String(env["FWU_ALLOWED_GUILD_IDS"] ?? env["V4_ALLOWED_GUILD_IDS"] ?? "").trim();
  const own = specific ? String(env[specific] ?? "").trim() : "";
  const raw = profile === "fwu" ? fwuList : (own || (BOT_PROFILES[profile].planned ? "" : fwuList));
  const ids = [...new Set(String(raw).split(/[\s,;]+/).map((value) => value.trim()).filter(Boolean))];
  return ids.length && ids.every((id) => SNOWFLAKE.test(id)) ? ids : [];
}

/** Returns the configured application ID environment variable for a bot profile. */
export function profileApplicationIdEnv(profile: BotProfileId): string {
  return PROFILE_APPLICATION_ENV[profile];
}

/**
 * Discord application IDs must be unique across every profile that has been
 * configured. Missing IDs are allowed while future applications do not exist;
 * malformed or duplicated configured IDs make custom-command access fail closed.
 */
export function profileApplicationIdsAreDistinct(env: Env = process.env): boolean {
  const configured = BOT_PROFILE_IDS
    .map((profile) => String(env[PROFILE_APPLICATION_ENV[profile]] ?? "").trim())
    .filter(Boolean);
  return configured.every((id) => SNOWFLAKE.test(id))
    && new Set(configured).size === configured.length;
}

/** A bot credential may only read custom commands belonging to its own Discord application. */
export function profileCanAccessApplication(profile: BotProfileId, applicationId: unknown, env: Env = process.env): boolean {
  if (BOT_PROFILES[profile].planned) return false;
  if (!profileApplicationIdsAreDistinct(env)) return false;
  const requested = typeof applicationId === "string" ? applicationId.trim() : "";
  const configured = String(env[PROFILE_APPLICATION_ENV[profile]] ?? "").trim();
  return SNOWFLAKE.test(requested) && SNOWFLAKE.test(configured) && requested === configured;
}

export function profileCanAccessGuild(profile: BotProfileId, guildId: unknown, env: Env = process.env): boolean {
  if (BOT_PROFILES[profile].planned) return false;
  const id = typeof guildId === "string" ? guildId.trim() : "";
  return SNOWFLAKE.test(id) && profileGuildAllowlist(profile, env).includes(id);
}

/** A custom-command lookup is valid only for this application's own ID and an allowlisted guild. */
export function profileCanAccessCustomCommand(profile: BotProfileId, applicationId: unknown, guildId: unknown, env: Env = process.env): boolean {
  return profileCanAccessGuild(profile, guildId, env) && profileCanAccessApplication(profile, applicationId, env);
}

export function requireProfile(request: Request, allowed: readonly BotProfileId[], env: Env = process.env): BotProfileId | null {
  const profile = authenticateBotProfile(request, env);
  return profile && allowed.includes(profile) ? profile : null;
}
