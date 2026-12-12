import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MZ_SOURCE_GUILD_ID,
  accessRoleIds,
  dashboardAllowedMentions,
  isConsoleGuildAllowed,
  memberHoldsProtectedRole,
  roleGrantBlocked,
  roleIsPrivileged,
} from "@/lib/console-discord-guard";

const GUILD = "1562643485981544559";
const OTHER = "123456789012345678";
const env = { FWU_ALLOWED_GUILD_IDS: `${GUILD},${MZ_SOURCE_GUILD_ID}` };

describe("console Discord guild scope", () => {
  it("keeps the reserved MZ id aligned with the bot", () => {
    expect(readFileSync("bot/logs-config.js", "utf8")).toContain(`guildId: "${MZ_SOURCE_GUILD_ID}"`);
  });

  it("fails closed outside the allowlist and while MZ is disabled", () => {
    expect(isConsoleGuildAllowed(GUILD, env)).toBe(true);
    expect(isConsoleGuildAllowed(OTHER, env)).toBe(false);
    expect(isConsoleGuildAllowed(GUILD, {})).toBe(false);
    expect(isConsoleGuildAllowed(MZ_SOURCE_GUILD_ID, env)).toBe(false);
    expect(isConsoleGuildAllowed(MZ_SOURCE_GUILD_ID, { ...env, PND_MZ_ENABLED: "true" })).toBe(true);
    expect(isConsoleGuildAllowed(MZ_SOURCE_GUILD_ID, { ...env, PND_MZ_ENABLED: "false" })).toBe(false);
  });
});

describe("dashboard mentions", () => {
  it("lets only the owner ping everyone, here or a role", () => {
    expect(dashboardAllowedMentions("bonjour @everyone", false)).toEqual({ parse: [] });
    expect(dashboardAllowedMentions("bonjour @here", false)).toEqual({ parse: [] });
    expect(dashboardAllowedMentions("bonjour @everyone", true)).toEqual({ parse: ["everyone"] });
    expect(dashboardAllowedMentions("<@&1562643485981544559> prêt", false)).toEqual({ parse: [] });
    expect(dashboardAllowedMentions("<@&1562643485981544559> prêt", true)).toEqual({ parse: ["roles"] });
    expect(dashboardAllowedMentions("salut <@123456789012345678>", false)).toEqual({ parse: ["users"] });
  });
});

describe("protected roles", () => {
  const admin = (1n << 3n).toString();
  const send = (1n << 11n).toString();

  it("treats sensitive Discord permissions and access roles as protected", () => {
    expect(roleIsPrivileged(send)).toBe(false);
    expect(roleIsPrivileged(admin)).toBe(true);
    expect(roleIsPrivileged((1n << 17n).toString())).toBe(true);
    expect(roleIsPrivileged("nope")).toBe(true);
    const access = accessRoleIds({ sysPlus: { roleId: "111111111111111111", whitelistRoleId: null }, adminPlus: { roleId: "222222222222222222" } });
    expect(roleGrantBlocked("111111111111111111", send, access)).toBe(true);
    expect(roleGrantBlocked("333333333333333333", admin, access)).toBe(true);
    expect(roleGrantBlocked("333333333333333333", send, access)).toBe(false);
    expect(memberHoldsProtectedRole(["333333333333333333"], [{ id: "333333333333333333", permissions: admin }], access)).toBe(true);
    expect(memberHoldsProtectedRole(["444444444444444444"], [{ id: "444444444444444444", permissions: send }], access)).toBe(false);
  });
});
