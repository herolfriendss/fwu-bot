import { createServerFn } from "@tanstack/react-start";
import { requireConsoleAccess } from "./discord.server";
import { isConsoleGuildAllowed } from "./console-discord-guard";

export const getEconomySnapshots = createServerFn({ method: "GET" }).handler(async () => {
  await requireConsoleAccess();
  const { readEconomySnapshots } = await import("./economy.server");
  return (await readEconomySnapshots()).filter((snapshot) => isConsoleGuildAllowed(snapshot.guildId));
});
