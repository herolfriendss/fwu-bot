import { describe, expect, it } from "vitest";
import { canClearAiMemory, canConfigureGuildModuleSettings, canProfileInvokeBotSyncAction, canProfileWriteModuleSettings, moduleSettingsWriters, canProfilePerformConfiguredOwnerAction, canProfilePerformOwnerBotSyncAction, isConfiguredPndOwner, OWNER_BOT_SYNC_ACTIONS } from "../lib/bot-sync-authorization";
import { BOT_PROFILE_IDS, BOT_PROFILES } from "../lib/bot-profiles";

const GUILD = "100000000000000001";
const OWNER = "200000000000000002";
const MANAGER = "300000000000000003";
const MEMBER = "400000000000000004";

describe("bot-sync actor authorization", () => {
  it("uses a default-deny action matrix for every registered bot profile", () => {
    for (const profile of BOT_PROFILE_IDS) {
      const active = !BOT_PROFILES[profile].planned;
      for (const action of OWNER_BOT_SYNC_ACTIONS) {
        expect(canProfileInvokeBotSyncAction(profile, action)).toBe(profile === "fwu");
      }
      expect(canProfileInvokeBotSyncAction(profile, "module-settings")).toBe(["fwu", "guard", "suckme", "event"].includes(profile));
      expect(canProfileInvokeBotSyncAction(profile, "ai-rules")).toBe(profile === "fwu");
      expect(canProfileInvokeBotSyncAction(profile, "ai-memory-clear")).toBe(profile === "suckme");
      expect(canProfileInvokeBotSyncAction(profile, "ai-reply")).toBe(profile === "fwu");
      expect(canProfileInvokeBotSyncAction(profile, "custom-command")).toBe(active);
      expect(canProfileInvokeBotSyncAction(profile, "ai-translate")).toBe(profile === "suckme");
      expect(canProfileInvokeBotSyncAction(profile, "ai-summary")).toBe(profile === "fwu");
      expect(canProfileInvokeBotSyncAction(profile, "ai-help-answer")).toBe(profile === "suckme");
      expect(canProfileInvokeBotSyncAction(profile, "ai-action-plan")).toBe(profile === "suckme");
    }
    expect(canProfileInvokeBotSyncAction("future-unknown-profile", "ai-summary")).toBe(false);
    expect(canProfileInvokeBotSyncAction("fwu", "unregistered-action")).toBe(false);
    expect(canProfileInvokeBotSyncAction("guard", null)).toBe(false);
  });

  it("lets a dedicated bot save only the modules of its own commands, FWU every module", () => {
    expect(moduleSettingsWriters("guildGuard")).toEqual(["fwu", "guard"]);
    expect(moduleSettingsWriters("verification")).toEqual(["fwu", "guard"]);
    expect(moduleSettingsWriters("automation")).toEqual(["fwu", "suckme"]);
    expect(moduleSettingsWriters("liveAlerts")).toEqual(["fwu", "event", "suckme"]);
    expect(moduleSettingsWriters("tickets")).toEqual(["fwu"]);
    expect(moduleSettingsWriters("__proto__")).toEqual(["fwu"]);
    expect(canProfileWriteModuleSettings("guard", "guildGuard")).toBe(true);
    expect(canProfileWriteModuleSettings("guard", "automation")).toBe(false);
    expect(canProfileWriteModuleSettings("guard", "tickets")).toBe(false);
    expect(canProfileWriteModuleSettings("suckme", "liveAlerts")).toBe(true);
    expect(canProfileWriteModuleSettings("fisc", "liveAlerts")).toBe(false);
    expect(canProfileWriteModuleSettings("fwu", "tickets")).toBe(true);
    expect(canProfileWriteModuleSettings("unknown", "tickets")).toBe(false);
    expect(canProfileWriteModuleSettings("fwu", 42)).toBe(false);
  });

  it("reserves OWNER-only mutations to the central FWU profile", () => {
    expect([...OWNER_BOT_SYNC_ACTIONS]).toEqual(["set-sysplus-role", "set-sysplus-intelligence", "set-whitelist-role"]);
    for (const action of OWNER_BOT_SYNC_ACTIONS) {
      expect(canProfilePerformOwnerBotSyncAction("fwu", action)).toBe(true);
      for (const profile of ["guard", "fdpdlavoc", "suckme", "fisc", "investplus"]) {
        expect(canProfilePerformOwnerBotSyncAction(profile, action)).toBe(false);
      }
    }
    expect(canProfilePerformOwnerBotSyncAction("fwu", "module-settings")).toBe(false);
    expect(canProfilePerformOwnerBotSyncAction("suckme", "set-sysplus-role")).toBe(false);
  });
  it("requires FWU PRIME and the configured human OWNER for every OWNER mutation", () => {
    for (const action of OWNER_BOT_SYNC_ACTIONS) {
      expect(canProfilePerformConfiguredOwnerAction("fwu", action, OWNER, OWNER)).toBe(true);
      expect(canProfilePerformConfiguredOwnerAction("fwu", action, MANAGER, OWNER)).toBe(false);
      expect(canProfilePerformConfiguredOwnerAction("fwu", action, OWNER, MANAGER)).toBe(false);
      for (const profile of BOT_PROFILE_IDS.filter((id) => id !== "fwu")) {
        expect(canProfilePerformConfiguredOwnerAction(profile, action, OWNER, OWNER)).toBe(false);
      }
    }
    expect(canProfilePerformConfiguredOwnerAction("fwu", "module-settings", OWNER, OWNER)).toBe(false);
    expect(canProfilePerformConfiguredOwnerAction("unknown-profile", "set-sysplus-role", OWNER, OWNER)).toBe(false);
  });

  it("recognizes only the configured PND Owner for owner-only actions", () => {
    expect(isConfiguredPndOwner(OWNER, OWNER)).toBe(true);
    expect(isConfiguredPndOwner(MANAGER, OWNER)).toBe(false);
    expect(isConfiguredPndOwner(OWNER, "invalid")).toBe(false);
    expect(isConfiguredPndOwner(" ", OWNER)).toBe(false);
  });

  it("allows the guild owner to configure modules", () => {
    expect(canConfigureGuildModuleSettings({
      guildId: GUILD,
      actorId: OWNER,
      guildOwnerId: OWNER,
      memberRoleIds: [],
      roles: [],
    })).toBe(true);
  });

  it("allows members with ManageGuild or Administrator from their actual roles", () => {
    expect(canConfigureGuildModuleSettings({
      guildId: GUILD,
      actorId: MANAGER,
      guildOwnerId: OWNER,
      memberRoleIds: ["manager-role"],
      roles: [
        { id: GUILD, permissions: "0" },
        { id: "manager-role", permissions: String(1n << 5n) },
      ],
    })).toBe(true);
    expect(canConfigureGuildModuleSettings({
      guildId: GUILD,
      actorId: MANAGER,
      guildOwnerId: OWNER,
      memberRoleIds: ["admin-role"],
      roles: [{ id: "admin-role", permissions: String(1n << 3n) }],
    })).toBe(true);
  });

  it("does not trust a claimed actor ID or permissions that are not on held roles", () => {
    expect(canConfigureGuildModuleSettings({
      guildId: GUILD,
      actorId: MEMBER,
      guildOwnerId: OWNER,
      memberRoleIds: ["member-role"],
      roles: [
        { id: "member-role", permissions: "0" },
        { id: "unheld-manager-role", permissions: String(1n << 5n) },
      ],
    })).toBe(false);
    expect(canConfigureGuildModuleSettings({
      guildId: GUILD,
      actorId: "not-a-snowflake",
      guildOwnerId: OWNER,
      memberRoleIds: ["manager-role"],
      roles: [{ id: "manager-role", permissions: String(1n << 5n) }],
    })).toBe(false);
  });
});

describe("AI memory deletion authorization", () => {
  it("allows a member to erase only their own memory", () => {
    expect(canClearAiMemory(MEMBER, MEMBER)).toBe(true);
    expect(canClearAiMemory(MEMBER, OWNER)).toBe(false);
    expect(canClearAiMemory("invalid", "invalid")).toBe(false);
    expect(canClearAiMemory(MEMBER, " ")).toBe(false);
    expect(canClearAiMemory(OWNER, MEMBER)).toBe(false);
  });
});
