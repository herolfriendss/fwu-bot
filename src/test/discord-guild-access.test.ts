import { describe, expect, it } from "vitest";
import { isAllowedDiscordGuild } from "@/lib/discord-guild-access";

describe("Discord HTTP interaction guild allowlist", () => {
  it("allows only explicitly configured guild snowflakes", () => {
    expect(isAllowedDiscordGuild("123456789012345678", "123456789012345678,234567890123456789")).toBe(true);
    expect(isAllowedDiscordGuild("234567890123456789", "123456789012345678,234567890123456789")).toBe(true);
    expect(isAllowedDiscordGuild("345678901234567890", "123456789012345678,234567890123456789")).toBe(false);
  });

  it("fails closed when no allowlist is configured", () => {
    expect(isAllowedDiscordGuild("123456789012345678", "")).toBe(false);
    expect(isAllowedDiscordGuild("123456789012345678", undefined)).toBe(false);
  });

  it("rejects invalid guild IDs and ignores malformed allowlist entries", () => {
    expect(isAllowedDiscordGuild("not-a-snowflake", "not-a-snowflake,123456789012345678")).toBe(false);
    expect(isAllowedDiscordGuild("123456789012345678", "not-a-snowflake,123456789012345678")).toBe(true);
  });
});


describe("Discord module authorization cache", () => {
  it("invalidates guild, actor membership and role resources before checking permissions", async () => {
    const { invalidateGuildModuleAuthorizationCache } = await import("@/lib/discord-guild-access");
    const invalidated: string[] = [];
    invalidateGuildModuleAuthorizationCache("123456789012345678", "234567890123456789", (path) => invalidated.push(path));
    expect(invalidated).toEqual([
      "guilds/123456789012345678",
      "guilds/123456789012345678/members/234567890123456789",
      "guilds/123456789012345678/roles",
    ]);
  });
});
