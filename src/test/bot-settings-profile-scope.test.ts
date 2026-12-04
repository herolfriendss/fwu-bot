import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, sanitizeSettings, scopeBotSettingsForProfile } from "@/lib/bot-settings";
import { BOT_PROFILE_IDS, BOT_PROFILES } from "@/lib/bot-profiles";

const ROLE = "100000000000000001";
const CHANNEL = "200000000000000002";

const fullSettings = sanitizeSettings({
  ...DEFAULT_SETTINGS,
  logs: { channelId: CHANNEL },
  sysPlus: { roleId: ROLE, whitelistRoleId: ROLE, intelligenceEnabled: true, intelligenceChannelId: CHANNEL },
  adminPlus: { roleId: ROLE },
  filter: { enabled: true, words: ["insulte"], deleteMessage: true, warn: "Respecte le règlement." },
  spam: { enabled: true, maxMessages: 8, perSeconds: 6, timeoutMinutes: 7, maxMentions: 4 },
  welcome: { enabled: true, channelId: CHANNEL, message: "Bienvenue", leaveEnabled: true, leaveChannelId: CHANNEL, leaveMessage: "Au revoir" },
  ai: { enabled: true, memoryEnabled: true, instructions: "Instruction privée propre à ce serveur." },
  guildGuard: { ...DEFAULT_SETTINGS.guildGuard, enabled: true, lockdown: true },
  moderation: { logChannelId: CHANNEL, dmOnWarn: false, warnExpiryDays: 17 },
  verification: { ...DEFAULT_SETTINGS.verification, enabled: true, roleId: ROLE, channelId: CHANNEL },
  tickets: { enabled: true, categoryId: CHANNEL, supportRoleId: ROLE, logChannelId: CHANNEL, maxOpenPerUser: 3 },
  tempVoice: { ...DEFAULT_SETTINGS.tempVoice, enabled: true, hubChannelId: CHANNEL },
  automation: { autoRoleIds: [ROLE], welcomeDm: true, welcomeDmMessage: "Message privé" },
  liveAlerts: { enabled: true, channelId: CHANNEL, animated: false, mentionRoleId: ROLE, creators: [] },
  publicPage: { enabled: true, showLeaderboard: true },
  dog: { maxActiveLeashes: 7 },
  wakeup: { ownerChannelId: CHANNEL, waitingChannelId: ROLE, excludedChannelIds: [CHANNEL] },
});

describe("profile-scoped bot settings", () => {
  it("gives the fleet applications only their domain settings (04/12)", () => {
    expect(BOT_PROFILE_IDS.filter((profile) => BOT_PROFILES[profile].planned)).toEqual([]);
    expect(scopeBotSettingsForProfile("dispatch", fullSettings).tickets).toEqual(fullSettings.tickets);
    expect(scopeBotSettingsForProfile("event", fullSettings).tickets).toEqual(DEFAULT_SETTINGS.tickets);
    expect(scopeBotSettingsForProfile("arcade", fullSettings).ai).toEqual(DEFAULT_SETTINGS.ai);
    expect(scopeBotSettingsForProfile("social", fullSettings).guildGuard).toEqual(DEFAULT_SETTINGS.guildGuard);
  });

  it("keeps the complete guild configuration on FWU PRIME for documented failover", () => {
    expect(scopeBotSettingsForProfile("fwu", fullSettings)).toEqual(fullSettings);
  });

  it("gives GUARD only its security settings and the role IDs needed for local checks", () => {
    const scoped = scopeBotSettingsForProfile("guard", fullSettings);
    expect(scoped.logs).toEqual(fullSettings.logs);
    expect(scoped.sysPlus.roleId).toBe(ROLE);
    expect(scoped.sysPlus.whitelistRoleId).toBe(ROLE);
    expect(scoped.sysPlus.intelligenceEnabled).toBe(false);
    expect(scoped.sysPlus.intelligenceChannelId).toBeNull();
    expect(scoped.filter).toEqual(fullSettings.filter);
    expect(scoped.spam).toEqual(fullSettings.spam);
    expect(scoped.guildGuard).toEqual(fullSettings.guildGuard);
    expect(scoped.moderation).toEqual(fullSettings.moderation);
    expect(scoped.verification).toEqual(fullSettings.verification);
    expect(scoped.ai).toEqual(DEFAULT_SETTINGS.ai);
    expect(scoped.tickets).toEqual(DEFAULT_SETTINGS.tickets);
    expect(scoped.dog).toBeUndefined();
    expect(scoped.wakeup).toBeUndefined();
    expect(scoped.publicPage).toEqual(DEFAULT_SETTINGS.publicPage);
  });

  it("gives FDPDLAVOC only voice access and temporary voice configuration", () => {
    const scoped = scopeBotSettingsForProfile("fdpdlavoc", fullSettings);
    expect(scoped.voiceAccess).toEqual(fullSettings.voiceAccess);
    expect(scoped.tempVoice).toEqual(fullSettings.tempVoice);
    expect(scoped.sysPlus.roleId).toBe(ROLE);
    expect(scoped.adminPlus.roleId).toBe(ROLE);
    expect(scoped.tickets).toEqual(DEFAULT_SETTINGS.tickets);
    expect(scoped.ai).toEqual(DEFAULT_SETTINGS.ai);
    expect(scoped.dog).toBeUndefined();
  });

  it("gives SUCK ME the member/staff settings it owns, including AI and SYS+ Intelligence", () => {
    const scoped = scopeBotSettingsForProfile("suckme", fullSettings);
    expect(scoped.voiceAccess).toEqual(fullSettings.voiceAccess);
    expect(scoped.ai).toEqual(fullSettings.ai);
    expect(scoped.tickets).toEqual(fullSettings.tickets);
    expect(scoped.automation).toEqual(fullSettings.automation);
    expect(scoped.liveAlerts).toEqual(fullSettings.liveAlerts);
    expect(scoped.dog).toEqual(fullSettings.dog);
    expect(scoped.wakeup).toEqual(fullSettings.wakeup);
    expect(scoped.sysPlus).toEqual(fullSettings.sysPlus);
    expect(scoped.guildGuard).toEqual(DEFAULT_SETTINGS.guildGuard);
    expect(scoped.filter.enabled).toBe(false);
    expect(scoped.filter.words).toEqual([]);
    expect(scoped.filter.deleteMessage).toBe(true);
    expect(scoped.spam).toEqual(DEFAULT_SETTINGS.spam);
  });

  it("limits LE FISC to audit and whitelist role references", () => {
    const scoped = scopeBotSettingsForProfile("fisc", fullSettings);
    expect(scoped.logs).toEqual(fullSettings.logs);
    expect(scoped.sysPlus.roleId).toBeNull();
    expect(scoped.sysPlus.whitelistRoleId).toBe(ROLE);
    expect(scoped.sysPlus.intelligenceEnabled).toBe(false);
    expect(scoped.adminPlus).toEqual(DEFAULT_SETTINGS.adminPlus);
    expect(scoped.ai).toEqual(DEFAULT_SETTINGS.ai);
    expect(scoped.tickets).toEqual(DEFAULT_SETTINGS.tickets);
  });

  it("keeps Invest+ minimal while allowing its future application ID to remain unconfigured", () => {
    const scoped = scopeBotSettingsForProfile("investplus", fullSettings);
    expect(scoped.logs).toEqual(fullSettings.logs);
    expect(scoped.sysPlus).toEqual(DEFAULT_SETTINGS.sysPlus);
    expect(scoped.adminPlus).toEqual(DEFAULT_SETTINGS.adminPlus);
    expect(scoped.ai).toEqual(DEFAULT_SETTINGS.ai);
    expect(scoped.tickets).toEqual(DEFAULT_SETTINGS.tickets);
  });
});
