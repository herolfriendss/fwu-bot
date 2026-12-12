import { describe, expect, it } from "vitest";
import { actionLabel, botRoundSchema, CONSOLE_ACTIONS, parseConsoleAction } from "@/lib/console-actions";
import { CONSOLE_ACTION_PROFILES } from "../../bot/console-actions.js";

const G = "222222222222222222";

describe("console actions", () => {
  it("accepts only listed actions with exact parameters", () => {
    expect(parseConsoleAction({ action: "security.raid", guildId: G, params: { on: true } })).toEqual({ action: "security.raid", guildId: G, params: { on: true }, profile: "guard" });
    expect(parseConsoleAction({ action: "security.panic", guildId: G })).toMatchObject({ profile: "guard", params: {} });
    expect(parseConsoleAction({ action: "admin.refresh", guildId: G, params: {} })).toMatchObject({ profile: "fwu" });
    expect(parseConsoleAction({ action: "security.raid", guildId: G, params: { on: "yes" } })).toBeNull();
    expect(parseConsoleAction({ action: "security.raid", guildId: G, params: { on: true, extra: 1 } })).toBeNull();
    expect(parseConsoleAction({ action: "security.panic", guildId: G, params: { target: "x" } })).toBeNull();
    expect(parseConsoleAction({ action: "roles.grant-admin", guildId: G, params: {} })).toBeNull();
    expect(parseConsoleAction({ action: "security.raid", guildId: "abc", params: { on: true } })).toBeNull();
    expect(parseConsoleAction({ action: "security.raid", guildId: G, params: { on: true }, requestedBy: "1" })).toBeNull();
  });

  it("targets a member only through an opaque reference, never a Discord ID", () => {
    const ref = "vQH9p_BDCBEiNFifOmH9Eg";
    expect(parseConsoleAction({ action: "member.blr-lift", guildId: G, params: { ref, restore: false } })).toMatchObject({ profile: "suckme" });
    expect(parseConsoleAction({ action: "member.tempban-lift", guildId: G, params: { ref } })).toMatchObject({ profile: "guard" });
    expect(parseConsoleAction({ action: "member.undog", guildId: G, params: { ref } })).toMatchObject({ profile: "suckme" });
    expect(parseConsoleAction({ action: "member.unmenotte", guildId: G, params: { ref } })).toMatchObject({ profile: "suckme" });
    expect(parseConsoleAction({ action: "member.undog", guildId: G, params: { ref: "666666666666666666" } })).toBeNull();
    expect(parseConsoleAction({ action: "member.undog", guildId: G, params: { ref, userId: "666666666666666666" } })).toBeNull();
    expect(parseConsoleAction({ action: "member.blr-lift", guildId: G, params: { ref } })).toBeNull();
  });

  it("routes every action to the same bot on the site and in the bot", () => {
    const site = Object.fromEntries(Object.entries(CONSOLE_ACTIONS).map(([k, v]) => [k, v.profile]));
    expect(site).toEqual({ ...CONSOLE_ACTION_PROFILES });
  });

  it("labels actions and bounds bot rounds", () => {
    expect(actionLabel("security.lockdown", { on: false })).toBe("Rouvrir le serveur");
    expect(actionLabel("unknown.thing", {})).toBe("unknown.thing");
    expect(botRoundSchema.safeParse({ want: true, results: [{ id: "00000000-0000-4000-8000-000000000001", status: "done", result: "ok" }] }).success).toBe(true);
    expect(botRoundSchema.safeParse({ want: true, results: [{ id: "x", status: "done", result: "ok" }] }).success).toBe(false);
    expect(botRoundSchema.safeParse({ want: true, results: [{ id: "00000000-0000-4000-8000-000000000001", status: "pending", result: "" }] }).success).toBe(false);
  });
});
