import { describe, expect, it } from "vitest";
import {
  authenticateBotProfile,
  botSyncSecretEnv,
  profileCanAccessApplication,
  profileCanAccessCustomCommand,
  profileApplicationIdEnv,
  profileApplicationIdsAreDistinct,
  profileCanAccessGuild,
  profileGuildAllowlist,
  profileSecretsAreDistinct,
  profileSyncSecret,
  requireProfile,
  usesLegacySharedSecret,
} from "../lib/bot-sync-auth.server";

const GUILD_A = "100000000000000001";
const GUILD_B = "200000000000000002";
const SECRET_A = "a".repeat(64);
const SECRET_B = "b".repeat(64);

function request(profile: string, secret: string) {
  return new Request("https://fwu.example/api/public/bot-sync", {
    headers: { Authorization: `Bearer ${profile}.${secret}` },
  });
}

describe("profile-scoped bot sync authentication", () => {
  it("assigns a dedicated environment variable to every shipped profile", () => {
    expect(botSyncSecretEnv("fwu")).toBe("BOT_SYNC_SECRET_FWU");
    expect(botSyncSecretEnv("guard")).toBe("BOT_SYNC_SECRET_GUARD");
    expect(botSyncSecretEnv("fdpdlavoc")).toBe("BOT_SYNC_SECRET_FDPDLAVOC");
    expect(botSyncSecretEnv("suckme")).toBe("BOT_SYNC_SECRET_SUCKME");
    expect(botSyncSecretEnv("fisc")).toBe("BOT_SYNC_SECRET_FISC");
    expect(botSyncSecretEnv("investplus")).toBe("BOT_SYNC_SECRET_INVESTPLUS");
    expect(botSyncSecretEnv("social")).toBe("BOT_SYNC_SECRET_SOCIAL");
    expect(botSyncSecretEnv("event")).toBe("BOT_SYNC_SECRET_EVENT");
    expect(botSyncSecretEnv("dispatch")).toBe("BOT_SYNC_SECRET_DISPATCH");
    expect(botSyncSecretEnv("arcade")).toBe("BOT_SYNC_SECRET_ARCADE");
    expect(botSyncSecretEnv("authority")).toBe("BOT_SYNC_SECRET_AUTHORITY");
  });

  it("authenticates the fleet applications with their own secret (04/12)", () => {
    const env = { BOT_SYNC_SECRET_SOCIAL: SECRET_A };
    expect(botSyncSecretEnv("social")).toBe("BOT_SYNC_SECRET_SOCIAL");
    expect(authenticateBotProfile(request("social", SECRET_A), env)).toBe("social");
    expect(authenticateBotProfile(request("event", SECRET_A), env)).toBeNull();
  });

  it("scopes fleet profiles to their own application and guild configuration", () => {
    const env = {
      BOT_APPLICATION_ID_SOCIAL: "500000000000000005",
      PND_SOCIAL_GUILD_IDS: GUILD_A,
    };
    expect(profileCanAccessApplication("social", "500000000000000005", env)).toBe(true);
    expect(profileCanAccessGuild("social", GUILD_A, env)).toBe(true);
    expect(profileCanAccessGuild("social", GUILD_B, env)).toBe(false);
    expect(profileCanAccessApplication("event", "500000000000000005", env)).toBe(false);
  });

  it("authenticates only the profile named by the matching private secret", () => {
    const env = { BOT_SYNC_SECRET_GUARD: SECRET_A, BOT_SYNC_SECRET_FISC: SECRET_B };
    expect(authenticateBotProfile(request("guard", SECRET_A), env)).toBe("guard");
    expect(authenticateBotProfile(request("fisc", SECRET_B), env)).toBe("fisc");
    expect(authenticateBotProfile(request("fisc", SECRET_A), env)).toBeNull();
    expect(authenticateBotProfile(request("guard", SECRET_B), env)).toBeNull();
  });

  it("fails closed when two bot profiles reuse the same credential", () => {
    const env = { BOT_SYNC_SECRET_FWU: SECRET_A, BOT_SYNC_SECRET_GUARD: SECRET_A };
    expect(profileSecretsAreDistinct(env)).toBe(false);
    expect(authenticateBotProfile(request("fwu", SECRET_A), env)).toBeNull();
    expect(authenticateBotProfile(request("guard", SECRET_A), env)).toBeNull();
    expect(profileSecretsAreDistinct({ BOT_SYNC_SECRET_FWU: SECRET_A, BOT_SYNC_SECRET_GUARD: SECRET_B })).toBe(true);
  });

  it("rejects a legacy shared bearer, unknown profile, missing key and malformed token", () => {
    const env = { BOT_SYNC_SECRET: SECRET_A, BOT_SYNC_SECRET_GUARD: SECRET_A };
    expect(authenticateBotProfile(new Request("https://fwu.example", {
      headers: { Authorization: `Bearer ${SECRET_A}` },
    }), env)).toBeNull();
    expect(authenticateBotProfile(request("unknown", SECRET_A), env)).toBeNull();
    expect(authenticateBotProfile(request("guard", SECRET_A), {})).toBeNull();
    expect(authenticateBotProfile(request("guard", "short"), env)).toBeNull();
  });

  it("binds custom-command reads to the authenticated profile's own Discord application", () => {
    const env = {
      DISCORD_CLIENT_ID: "500000000000000001",
      BOT_APPLICATION_ID_GUARD: "500000000000000002",
      BOT_APPLICATION_ID_FDPDLAVOC: "500000000000000003",
    };
    expect(profileApplicationIdEnv("fwu")).toBe("DISCORD_CLIENT_ID");
    expect(profileApplicationIdEnv("guard")).toBe("BOT_APPLICATION_ID_GUARD");
    expect(profileCanAccessApplication("fwu", "500000000000000001", env)).toBe(true);
    expect(profileCanAccessApplication("guard", "500000000000000002", env)).toBe(true);
    expect(profileCanAccessApplication("guard", "500000000000000001", env)).toBe(false);
    expect(profileCanAccessApplication("fdpdlavoc", "500000000000000002", env)).toBe(false);
    expect(profileCanAccessApplication("fisc", "500000000000000004", env)).toBe(false);
    expect(profileCanAccessApplication("guard", "invalid", env)).toBe(false);
  });

  it("fails closed when configured Discord application IDs are duplicated or malformed", () => {
    const duplicated = {
      DISCORD_CLIENT_ID: "500000000000000001",
      BOT_APPLICATION_ID_GUARD: "500000000000000001",
    };
    expect(profileApplicationIdsAreDistinct(duplicated)).toBe(false);
    expect(profileCanAccessApplication("fwu", "500000000000000001", duplicated)).toBe(false);
    expect(profileCanAccessApplication("guard", "500000000000000001", duplicated)).toBe(false);

    const malformed = {
      DISCORD_CLIENT_ID: "500000000000000001",
      BOT_APPLICATION_ID_GUARD: "not-a-snowflake",
    };
    expect(profileApplicationIdsAreDistinct(malformed)).toBe(false);
    expect(profileCanAccessApplication("fwu", "500000000000000001", malformed)).toBe(false);
  });

  it("allows not-yet-created future applications to remain unconfigured", () => {
    const env = { BOT_APPLICATION_ID_GUARD: "500000000000000002" };
    expect(profileApplicationIdsAreDistinct(env)).toBe(true);
    expect(profileCanAccessApplication("guard", "500000000000000002", env)).toBe(true);
  });

  it("requires both the profile's own application and an allowlisted guild for custom-command reads", () => {
    const env = {
      BOT_APPLICATION_ID_GUARD: "500000000000000002",
      PND_GUARD_GUILD_IDS: GUILD_A,
    };
    expect(profileCanAccessCustomCommand("guard", "500000000000000002", GUILD_A, env)).toBe(true);
    expect(profileCanAccessCustomCommand("guard", "500000000000000002", GUILD_B, env)).toBe(false);
    expect(profileCanAccessCustomCommand("guard", "500000000000000002", undefined, env)).toBe(false);
    expect(profileCanAccessCustomCommand("guard", "500000000000000001", GUILD_A, env)).toBe(false);
  });

  it("fails closed when a profile has no valid guild allowlist", () => {
    expect(profileGuildAllowlist("guard", {})).toEqual([]);
    expect(profileGuildAllowlist("guard", { PND_GUARD_GUILD_IDS: "not-a-snowflake" })).toEqual([]);
    expect(profileCanAccessGuild("guard", GUILD_A, {})).toBe(false);
    expect(profileCanAccessGuild("guard", "invalid", { PND_GUARD_GUILD_IDS: GUILD_A })).toBe(false);
  });

  it("isolates guild allowlists by profile and deduplicates valid IDs", () => {
    const env = {
      FWU_ALLOWED_GUILD_IDS: GUILD_A,
      PND_GUARD_GUILD_IDS: `${GUILD_B}, ${GUILD_B}`,
      PND_FISC_GUILD_IDS: GUILD_A,
    };
    expect(profileGuildAllowlist("guard", env)).toEqual([GUILD_B]);
    expect(profileCanAccessGuild("guard", GUILD_B, env)).toBe(true);
    expect(profileCanAccessGuild("guard", GUILD_A, env)).toBe(false);
    expect(profileCanAccessGuild("fwu", GUILD_A, env)).toBe(true);
    expect(profileCanAccessGuild("fisc", GUILD_A, env)).toBe(true);
    expect(profileCanAccessGuild("fisc", GUILD_B, env)).toBe(false);
  });

  it("can restrict an authenticated credential to an explicit set of profiles", () => {
    const env = { BOT_SYNC_SECRET_GUARD: SECRET_A };
    expect(requireProfile(request("guard", SECRET_A), ["guard"], env)).toBe("guard");
    expect(requireProfile(request("guard", SECRET_A), ["fwu"], env)).toBeNull();
  });

  describe("compatibility mode (legacy VPS configuration)", () => {
    it("authenticates a profile-labelled bearer with the shared key when no dedicated key exists", () => {
      const env = { BOT_SYNC_SECRET: SECRET_A };
      expect(profileSyncSecret("guard", env)).toBe(SECRET_A);
      expect(authenticateBotProfile(request("guard", SECRET_A), env)).toBe("guard");
      expect(authenticateBotProfile(request("fwu", SECRET_A), env)).toBe("fwu");
      expect(usesLegacySharedSecret(env)).toBe(true);
    });

    it("keeps refusing a bare shared bearer and short shared keys", () => {
      const env = { BOT_SYNC_SECRET: SECRET_A };
      expect(authenticateBotProfile(new Request("https://fwu.example", {
        headers: { Authorization: `Bearer ${SECRET_A}` },
      }), env)).toBeNull();
      expect(authenticateBotProfile(request("social", SECRET_A), env)).toBe("social");
      expect(authenticateBotProfile(request("guard", "c".repeat(20)), { BOT_SYNC_SECRET: "c".repeat(20) })).toBeNull();
    });

    it("lets a dedicated key take precedence over the shared one", () => {
      const env = { BOT_SYNC_SECRET: SECRET_A, BOT_SYNC_SECRET_GUARD: SECRET_B };
      expect(authenticateBotProfile(request("guard", SECRET_B), env)).toBe("guard");
      expect(authenticateBotProfile(request("guard", SECRET_A), env)).toBeNull();
      expect(authenticateBotProfile(request("fwu", SECRET_A), env)).toBe("fwu");
    });

    it("uses the FWU guild list for shipped profiles without their own list", () => {
      const env = { FWU_ALLOWED_GUILD_IDS: GUILD_A };
      expect(profileGuildAllowlist("guard", env)).toEqual([GUILD_A]);
      expect(profileGuildAllowlist("guard", { V4_ALLOWED_GUILD_IDS: GUILD_B })).toEqual([GUILD_B]);
      expect(profileGuildAllowlist("guard", { ...env, PND_GUARD_GUILD_IDS: GUILD_B })).toEqual([GUILD_B]);
      expect(profileGuildAllowlist("social", env)).toEqual([GUILD_A]);
    });
  });
});
