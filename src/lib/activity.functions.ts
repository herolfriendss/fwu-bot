import { createServerFn } from "@tanstack/react-start";
import { assertConsoleGuild, requireConsoleAccess, snowflake } from "./discord.server";

export const getActivitySnapshot = createServerFn({ method: "GET" })
  .validator((d: { guildId: string }) => ({ guildId: snowflake(d.guildId) }))
  .handler(async ({ data }) => {
    await requireConsoleAccess();
    assertConsoleGuild(data.guildId);
    const { readActivitySnapshot } = await import("./activity.server");
    return readActivitySnapshot(data.guildId);
  });
