import { describe, expect, it } from "vitest";
import { activitySnapshotSchema } from "@/lib/activity";
import { usageByBot } from "@/lib/command-usage";

const usage = { days: 30, total: 12, commands: [
  { bot: "guard", command: "ban", count: 9, users: 2 },
  { bot: "guard", command: "kick", count: 3, users: 1 },
] };

describe("command usage totals", () => {
  it("groups by bot, sorts by uses and lists the bot's commands never used", () => {
    const guard = usageByBot(usage).bots.find((bot) => bot.bot === "guard")!;
    expect(guard.total).toBe(12);
    expect(guard.top.map((row) => row.command)).toEqual(["ban", "kick"]);
    expect(guard.unused).toContain("antinuke");
    expect(guard.unused).not.toContain("ban");
    expect(guard.unused).not.toContain("menu");
  });

  it("hides the never-used list when the bounded sample is full", () => {
    const full = { days: 30, total: 200, commands: Array.from({ length: 200 }, (_, i) => ({ bot: "fisc", command: `c${i}`, count: 1, users: 1 })) };
    const result = usageByBot(full);
    expect(result.truncated).toBe(true);
    expect(result.bots.every((bot) => bot.unused === null)).toBe(true);
  });

  it("rejects identifiers or unexpected fields in the snapshot", () => {
    const base = { guildId: "100000000000000001", guildName: null, levelsEnabled: true, rankedMembers: 0, topXp: [], daily: [], animation: null, capturedAt: new Date().toISOString() };
    const ok = activitySnapshotSchema.safeParse({ ...base, usage });
    const withUser = activitySnapshotSchema.safeParse({ ...base, usage: { ...usage, commands: [{ ...usage.commands[0], userId: "1" }] } });
    expect(withUser.success).toBe(false);
    expect(ok.success ? [] : ok.error.issues).toEqual([]);
  });
});
