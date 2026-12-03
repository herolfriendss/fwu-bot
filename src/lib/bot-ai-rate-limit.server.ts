export type BotAiRateLimitTask = "help" | "help-guild" | "action" | "reply" | "rules" | "summary" | "translate";

type RpcResult = { data: unknown; error: { message?: string } | null };
type RpcClient = {
  rpc: (name: string, args: Record<string, unknown>) => Promise<RpcResult>;
};

export type BotAiRateLimitDecision = {
  allowed: boolean;
  unavailable: boolean;
};

/**
 * Distributed sliding-window limit shared by all dashboard instances.
 * Fail closed when Supabase or the RPC migration is unavailable.
 */
export async function consumeDistributedBotAiRequestSlot(
  input: {
    task: BotAiRateLimitTask;
    guildId: string;
    userId: string;
    limit: number;
  },
  client?: RpcClient,
): Promise<BotAiRateLimitDecision> {
  if (
    !/^\d{5,25}$/.test(input.guildId) ||
    !/^\d{5,25}$/.test(input.userId) ||
    !Number.isInteger(input.limit) ||
    input.limit < 1 ||
    input.limit > 100
  ) {
    return { allowed: false, unavailable: false };
  }

  try {
    let rpcClient = client;
    if (!rpcClient) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      rpcClient = supabaseAdmin as unknown as RpcClient;
    }
    const { data, error } = await rpcClient.rpc("consume_bot_ai_request_slot", {
      p_task: input.task,
      p_guild_id: input.guildId,
      p_user_id: input.userId,
      p_limit: input.limit,
    });
    if (error) {
      console.error("[bot-ai] distributed rate limit unavailable:", error.message ?? "database error");
      return { allowed: false, unavailable: true };
    }
    return { allowed: data === true, unavailable: false };
  } catch (error) {
    console.error("[bot-ai] distributed rate limit unavailable:", error instanceof Error ? error.message : "unknown error");
    return { allowed: false, unavailable: true };
  }
}
