import { describe, expect, it } from "vitest";
import { consumeDistributedBotAiRequestSlot } from "@/lib/bot-ai-rate-limit.server";

const input = {
  task: "reply" as const,
  guildId: "123456789012345678",
  userId: "234567890123456789",
  limit: 8,
};

describe("distributed bot AI request limiter", () => {
  it("accepts a slot only when the database RPC returns true", async () => {
    const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const client = {
      rpc: async (name: string, args: Record<string, unknown>) => {
        calls.push({ name, args });
        return { data: true, error: null };
      },
    };
    await expect(consumeDistributedBotAiRequestSlot(input, client)).resolves.toEqual({
      allowed: true,
      unavailable: false,
    });
    expect(calls).toEqual([{
      name: "consume_bot_ai_request_slot",
      args: {
        p_task: "reply",
        p_guild_id: input.guildId,
        p_user_id: input.userId,
        p_limit: input.limit,
      },
    }]);
  });

  it("returns a normal rate-limit denial when the database says the window is full", async () => {
    const client = { rpc: async () => ({ data: false, error: null }) };
    await expect(consumeDistributedBotAiRequestSlot(input, client)).resolves.toEqual({
      allowed: false,
      unavailable: false,
    });
  });

  it("fails closed and distinguishes database unavailability", async () => {
    const client = { rpc: async () => ({ data: null, error: { message: "migration missing" } }) };
    await expect(consumeDistributedBotAiRequestSlot(input, client)).resolves.toEqual({
      allowed: false,
      unavailable: true,
    });
  });

  it("rejects malformed identifiers without calling the database", async () => {
    let called = false;
    const client = {
      rpc: async () => {
        called = true;
        return { data: true, error: null };
      },
    };
    await expect(consumeDistributedBotAiRequestSlot({ ...input, userId: "not-a-snowflake" }, client)).resolves.toEqual({
      allowed: false,
      unavailable: false,
    });
    expect(called).toBe(false);
  });
});
