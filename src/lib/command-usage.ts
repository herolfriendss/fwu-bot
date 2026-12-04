// Pure aggregation of the command usage totals sent by the bots (decision 76).
import { ACTIVE_BOT_PROFILE_IDS, BOT_PROFILES, SHARED_SLASH_COMMANDS, slashCommandNamesForProfile, type BotProfileId } from "@/lib/bot-profiles";
import type { UsageSnapshot } from "@/lib/activity";

export const USAGE_ROW_LIMIT = 200;

export type BotUsage = {
  bot: BotProfileId;
  label: string;
  total: number;
  top: { command: string; count: number; users: number }[];
  /** Commands of this bot with no recorded use; null when the bounded sample may hide some. */
  unused: string[] | null;
};

export function usageByBot(usage: UsageSnapshot): { truncated: boolean; bots: BotUsage[] } {
  const truncated = usage.commands.length >= USAGE_ROW_LIMIT;
  const bots = ACTIVE_BOT_PROFILE_IDS.map((bot) => {
    const rows = usage.commands.filter((row) => row.bot === bot).sort((a, b) => b.count - a.count);
    const used = new Set(rows.map((row) => row.command));
    const owned = slashCommandNamesForProfile(bot).filter((name) => !SHARED_SLASH_COMMANDS.includes(name));
    return {
      bot,
      label: BOT_PROFILES[bot].label,
      total: rows.reduce((sum, row) => sum + row.count, 0),
      top: rows.slice(0, 10).map(({ command, count, users }) => ({ command, count, users })),
      unused: truncated ? null : owned.filter((name) => !used.has(name)).sort(),
    };
  });
  return { truncated, bots };
}
