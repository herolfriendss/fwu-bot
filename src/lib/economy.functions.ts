import { createServerFn } from "@tanstack/react-start";
import { requireConsoleAccess } from "./discord.server";

export const getEconomySnapshots = createServerFn({ method: "GET" }).handler(async () => {
  await requireConsoleAccess();
  const { readEconomySnapshots } = await import("./economy.server");
  return readEconomySnapshots();
});
