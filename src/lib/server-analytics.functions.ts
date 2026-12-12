import { createServerFn } from "@tanstack/react-start";
import { assertConsoleGuild, requireConsoleAccess } from "./discord.server";
import { readServerAnalytics } from "./server-analytics.server";
import { parseAnalyticsInput } from "./server-analytics";

export const getServerAnalytics = createServerFn({ method: "GET" })
  .validator(parseAnalyticsInput)
  .handler(async ({ data }) => {
    await requireConsoleAccess();
    assertConsoleGuild(data.guildId);
    return readServerAnalytics(data.guildId);
  });