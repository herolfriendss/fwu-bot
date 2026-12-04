import { describe, expect, it } from "vitest";
import { BOT_PROFILES, BOT_PROFILE_IDS, FLEET_HOSTS, PREFIX_COMMAND_OWNERS, SLASH_COMMAND_OWNERS } from "@/lib/bot-profiles";

describe("FWU bot profiles", () => {
  it("keeps core bots required and the fleet applications optional and active (04/12)", () => {
    expect(BOT_PROFILE_IDS).toEqual([
      "fwu",
      "guard",
      "fdpdlavoc",
      "suckme",
      "fisc",
      "investplus",
      "social",
      "event",
      "dispatch",
      "arcade",
      "authority",
    ]);

    for (const id of ["fwu", "guard", "fdpdlavoc", "suckme", "fisc"] as const) {
      expect(BOT_PROFILES[id].optional ?? false).toBe(false);
    }

    expect(BOT_PROFILES.investplus.optional).toBe(true);
    expect(BOT_PROFILES.investplus.label).toBe("Invest +");

    for (const id of ["social", "event", "dispatch", "arcade", "authority"] as const) {
      expect(BOT_PROFILES[id].optional).toBe(true);
      expect(BOT_PROFILES[id].planned).toBeUndefined();
      expect(SLASH_COMMAND_OWNERS[id].length).toBeGreaterThan(0);
      expect(FLEET_HOSTS[id]).toMatch(/^(suckme|fisc)$/);
    }
  });
  it("reserves SYS+ and module setup commands to the central profile", () => {
    expect(SLASH_COMMAND_OWNERS.fwu).toEqual(expect.arrayContaining(["sysp", "setup"]));
    expect(SLASH_COMMAND_OWNERS.suckme).not.toContain("sysp");
    expect(SLASH_COMMAND_OWNERS.suckme).not.toContain("setup");
    expect(PREFIX_COMMAND_OWNERS.fwu).toContain("sysp");
    expect(PREFIX_COMMAND_OWNERS.suckme).not.toContain("sysp");
  });
});
