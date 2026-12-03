import { describe, expect, it } from "vitest";
import { activityReportSchema, activitySnapshotSchema, activityTotals, fillActivityDays } from "@/lib/activity";
import { buildPublicPage } from "@/lib/public-page";
import { sanitizeSettings } from "@/lib/bot-settings";

// Example from the agreed format (equipe/format-instantane-activite.md).
const example = {
  guildId: "123456789012345678", guildName: "PND", levelsEnabled: true, rankedMembers: 412,
  topXp: [{ userId: "223456789012345678", displayName: "Alice", xp: 15230, level: 17, messages: 2310, voiceMinutes: 840 }],
  daily: [{ day: "2026-11-24", messages: 1840, joins: 6, leaves: 2 }, { day: "2026-11-22", messages: 10, joins: 0, leaves: 1 }],
  animation: { countingRecord: 312, countingCurrent: 45, starboardPosts: 18, qotdPosted: 9 },
  capturedAt: "2026-11-25T05:00:00.000Z",
};

describe("activity snapshot", () => {
  it("accepts the agreed example and sorts the days", () => {
    const parsed = activityReportSchema.parse({ snapshots: [example] });
    expect(parsed.snapshots[0]!.daily.map((d) => d.day)).toEqual(["2026-11-22", "2026-11-24"]);
  });

  it("refuses duplicate days, unknown fields and usernames", () => {
    expect(activitySnapshotSchema.safeParse({ ...example, daily: [example.daily[0], example.daily[0]] }).success).toBe(false);
    expect(activitySnapshotSchema.safeParse({ ...example, topXp: [{ ...example.topXp[0], username: "alice#0001" }] }).success).toBe(false);
    expect(activitySnapshotSchema.safeParse({ ...example, topXp: Array(26).fill(example.topXp[0]) }).success).toBe(false);
  });

  it("fills the 30-day window for the chart", () => {
    const days = fillActivityDays(activitySnapshotSchema.parse(example).daily, "2026-11-25");
    expect(days).toHaveLength(30);
    expect(days.at(-1)).toEqual({ day: "2026-11-25", messages: 0, joins: 0, leaves: 0 });
    expect(days.at(-2)?.messages).toBe(1840);
    expect(days[0]!.day).toBe("2026-10-27");
    expect(activityTotals(days)).toEqual({ messages: 1850, joins: 6, leaves: 3 });
  });

  it("shows XP names on the public page only with the leaderboard option", () => {
    const activity = activitySnapshotSchema.parse(example);
    const guild = { name: "PND", icon: null, members: 1, online: 1, boosts: 0, boostTier: 0 };
    const now = Date.parse("2026-11-25T05:01:00Z");
    const hidden = buildPublicPage({ guildId: example.guildId, settings: sanitizeSettings({ publicPage: { enabled: true } }), guild, economy: null, activity, bots: {}, now })!;
    expect(hidden.activity).toEqual({ rankedMembers: 412, messages30: 1850, xpLeaderboard: null });
    expect(JSON.stringify(hidden)).not.toContain("Alice");
    const shown = buildPublicPage({ guildId: example.guildId, settings: sanitizeSettings({ publicPage: { enabled: true, showLeaderboard: true } }), guild, economy: null, activity, bots: {}, now })!;
    expect(shown.activity?.xpLeaderboard).toEqual([{ rank: 1, name: "Alice", level: 17 }]);
    expect(JSON.stringify(shown)).not.toContain("223456789012345678");
  });
});

describe("core figures in the activity snapshot", () => {
  const core = {
    agents: { counts: { pending: 1, running: 0, done: 3, partial: 1, failed: 0, cancelled: 0 }, recent: [{ number: 4, project: "sentinel", status: "done", createdAt: "2026-12-03T10:00:00.000Z", finishedAt: "2026-12-03T10:00:01.000Z" }] },
    queue: { pending: 0, running: 0, done: 12, dead: 0 },
    audit: { intact: true, entries: 40 },
    authority: { pending: 1, active: 2 },
    staff: null,
    security7d: { warned: 2, muted: 0, kicked: 0, banned: 1, quarantined: 0 },
  };

  it("stays optional for older bots and accepts the bounded shape", () => {
    expect(activitySnapshotSchema.safeParse(example).success).toBe(true);
    expect(activitySnapshotSchema.parse({ ...example, core }).core?.agents?.recent[0]?.project).toBe("sentinel");
  });

  it("accepts the second-batch sections and bounds them", () => {
    const full = {
      ...core,
      tickets: { open: 2, unclaimed: 1, opened7d: 3, closed7d: 1, ratings30d: 1, averageRating30d: 4 },
      guardian: { raidActive: false, lockdownActive: null, quarantined: 1, reviewPending: 1, reviewHigh: 1, incidentsOpen: 0, incidentsCritical: 0 },
      backups: { count: 1, lastAt: "2026-12-03T09:00:00.000Z" },
      flow: { hours: [{ hour: "2026-12-03T09:00:00.000Z", joins: 3, leaves: 1 }], alerts7d: null },
    };
    expect(activitySnapshotSchema.parse({ ...example, core: full }).core?.tickets?.open).toBe(2);
    expect(activitySnapshotSchema.safeParse({ ...example, core: { ...full, tickets: { ...full.tickets, subject: "privé" } } }).success).toBe(false);
    expect(activitySnapshotSchema.safeParse({ ...example, core: { ...full, flow: { ...full.flow, hours: Array(25).fill(full.flow.hours[0]) } } }).success).toBe(false);
  });

  it("rejects free text, unknown projects and extra fields", () => {
    const withObjective = { ...core, agents: { ...core.agents, recent: [{ ...core.agents.recent[0], objective: "texte libre" }] } };
    expect(activitySnapshotSchema.safeParse({ ...example, core: withObjective }).success).toBe(false);
    const unknownProject = { ...core, agents: { ...core.agents, recent: [{ ...core.agents.recent[0], project: "contact-everyone" }] } };
    expect(activitySnapshotSchema.safeParse({ ...example, core: unknownProject }).success).toBe(false);
    expect(activitySnapshotSchema.safeParse({ ...example, core: { ...core, memberIds: ["223456789012345678"] } }).success).toBe(false);
  });

  it("never reaches the public page", () => {
    const activity = activitySnapshotSchema.parse({ ...example, core });
    const shown = buildPublicPage({ guildId: example.guildId, settings: sanitizeSettings({ publicPage: { enabled: true, showLeaderboard: true } }), guild: { name: "PND", icon: null, members: 1, online: 1, boosts: 0, boostTier: 0 }, economy: null, activity, bots: {}, now: Date.parse("2026-11-25T05:01:00Z") });
    expect(shown?.activity).not.toBeNull();
    expect(JSON.stringify(shown)).not.toContain("sentinel");
  });
});
