import { createServerFn } from "@tanstack/react-start";
import { requireOwner } from "./discord.server";

export const getRuntimeStatus = createServerFn({ method: "GET" }).handler(async () => {
  await requireOwner();
  const { readRuntimeStatus } = await import("./bot-status.server");
  return readRuntimeStatus();
});
export const getDedicatedBotStatuses = createServerFn({ method: "GET" }).handler(async () => {
  await requireOwner();
  const { readDedicatedBotStatuses } = await import("./bot-status.server");
  return readDedicatedBotStatuses();
});
export const getFleetRegistry = createServerFn({ method: "GET" }).handler(async () => {
  await requireOwner();
  const { readAllRuntimeStatuses } = await import("./bot-status.server");
  const { buildFleetRegistry } = await import("./fleet-registry");
  return buildFleetRegistry({ statuses: await readAllRuntimeStatuses() });
});
