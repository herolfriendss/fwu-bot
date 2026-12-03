import { describe, expect, it } from "vitest";
import { consumeBotAiRequestSlot } from "@/lib/bot-ai.server";

describe("bot AI request throttling", () => {
  it("limits a task per guild and user within a rolling minute", () => {
    const now = 1_800_000_000_000;
    expect(consumeBotAiRequestSlot("reply", "guild-rate-1", "user-rate-1", 2, now)).toBe(true);
    expect(consumeBotAiRequestSlot("reply", "guild-rate-1", "user-rate-1", 2, now + 1)).toBe(true);
    expect(consumeBotAiRequestSlot("reply", "guild-rate-1", "user-rate-1", 2, now + 2)).toBe(false);
  });

  it("isolates guilds, users and AI task classes", () => {
    const now = 1_800_000_100_000;
    expect(consumeBotAiRequestSlot("help", "guild-rate-2", "user-rate-2", 1, now)).toBe(true);
    expect(consumeBotAiRequestSlot("action", "guild-rate-2", "user-rate-2", 1, now)).toBe(true);
    expect(consumeBotAiRequestSlot("help", "guild-rate-2", "another-user-rate-2", 1, now)).toBe(true);
    expect(consumeBotAiRequestSlot("help", "another-guild-rate-2", "user-rate-2", 1, now)).toBe(true);
  });

  it("releases expired request slots after one minute", () => {
    const now = 1_800_000_200_000;
    expect(consumeBotAiRequestSlot("action", "guild-rate-3", "user-rate-3", 1, now)).toBe(true);
    expect(consumeBotAiRequestSlot("action", "guild-rate-3", "user-rate-3", 1, now + 60_001)).toBe(true);
  });
});
