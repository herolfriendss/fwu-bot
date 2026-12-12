import { createServerFn } from "@tanstack/react-start";
import { requireConsoleAccess, discord, snowflake, cache, assertConsoleChannel, assertConsoleGuild, consoleViewer } from "./discord.server";
import { consoleAllowlistConfigured, dashboardAllowedMentions, isConsoleGuildAllowed } from "./console-discord-guard";
import { readRuntimeStatus } from "./bot-status.server";

// Dashboard owner authentication is exclusively Discord OAuth2 (identify + PKCE).
// The old shared-password endpoint is intentionally removed.
export const logout = createServerFn({ method: "POST" }).handler(async () => {
  const { clearOwnerSession } = await import("./discord.server");
  await clearOwnerSession();
  return { ok: true as const };
});


export type BotUser = { id: string; username: string; avatar: string | null };
export type Guild = { id: string; name: string; icon: string | null };
export type Channel = { id: string; name: string; type: number; position: number };
export type Message = {
  id: string;
  content: string;
  timestamp: string;
  author: { id: string; username: string; avatar: string | null; bot?: boolean };
};

export const getOverview = createServerFn({ method: "GET" }).handler(async () => {
  await requireConsoleAccess();
  const viewer = await consoleViewer();
  const [bot, runtime] = await Promise.all([
    discord<BotUser>("users/@me"),
    readRuntimeStatus(),
  ]);
  return {
    bot: { id: bot.id, username: bot.username, avatar: bot.avatar },
    viewerRole: viewer?.role ?? "coadmin",
    allowlistConfigured: consoleAllowlistConfigured(),
    guilds: (runtime?.guilds ?? []).filter((g) => isConsoleGuildAllowed(g.id)).map((g) => ({
      id: g.id,
      name: g.name,
      icon: g.icon,
    })),
  };
});

export const getChannels = createServerFn({ method: "GET" })
  .validator((d: { guildId: string }) => ({ guildId: snowflake(d.guildId) }))
  .handler(async ({ data }) => {
    await requireConsoleAccess();
    assertConsoleGuild(data.guildId);
    const chans = await discord<Channel[]>(`guilds/${data.guildId}/channels`);
    return chans
      .filter((c) => c.type === 0 || c.type === 5)
      .sort((a, b) => a.position - b.position)
      .map((c) => ({ id: c.id, name: c.name, type: c.type, position: c.position }));
  });

export const getMessages = createServerFn({ method: "GET" })
  .validator((d: { channelId: string }) => ({ channelId: snowflake(d.channelId) }))
  .handler(async ({ data }) => {
    await requireConsoleAccess();
    await assertConsoleChannel(data.channelId);
    const msgs = await discord<Message[]>(`channels/${data.channelId}/messages?limit=30`);
    return msgs.map((m) => ({
      id: m.id,
      content: m.content,
      timestamp: m.timestamp,
      author: { id: m.author.id, username: m.author.username, avatar: m.author.avatar, bot: !!m.author.bot },
    }));
  });

export const sendMessage = createServerFn({ method: "POST" })
  .validator((d: { channelId: string; content: string }) => {
    const content = String(d.content ?? "").trim();
    if (!content || content.length > 2000) throw new Error("Message must be 1–2000 characters");
    return { channelId: snowflake(d.channelId), content };
  })
  .handler(async ({ data }) => {
    await requireConsoleAccess();
    await assertConsoleChannel(data.channelId);
    const m = await discord<Message>(`channels/${data.channelId}/messages`, {
      method: "POST",
      body: JSON.stringify({
        content: data.content,
        allowed_mentions: dashboardAllowedMentions(data.content),
      }),
    });
    cache.delete(`channels/${data.channelId}/messages?limit=30`);
    return { id: m.id };
  });
