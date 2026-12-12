import { createServerFn } from "@tanstack/react-start";
import { assertConsoleGuild, requireConsoleAccess, snowflake } from "./discord.server";
import { DASHBOARD_SECTION_KEYS, type DashboardSectionPatch } from "./bot-settings";
import { z } from "zod";
import { prefixCommandFormSchema } from "./prefix-commands";

export const getBotSettings = createServerFn({ method: "GET" })
  .validator((d: { guildId: string }) => ({ guildId: snowflake(d.guildId) }))
  .handler(async ({ data }) => {
    await requireConsoleAccess();
    assertConsoleGuild(data.guildId);
    const { readBotSettings } = await import("./bot-settings.server");
    return readBotSettings(data.guildId);
  });

// Dashboard saves: only the changed sections, refused if one was modified elsewhere meanwhile.
export const saveBotSettingsSections = createServerFn({ method: "POST" })
  .validator((d: { guildId: string; patch: DashboardSectionPatch; base: DashboardSectionPatch }) => {
    const object = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
    const pick = (v: unknown) => Object.fromEntries(Object.entries(object(v)).filter(([key]) => (DASHBOARD_SECTION_KEYS as readonly string[]).includes(key)));
    return { guildId: snowflake(d.guildId), patch: pick(d.patch), base: pick(d.base) };
  })
  .handler(async ({ data }) => {
    await requireConsoleAccess();
    assertConsoleGuild(data.guildId);
    const { writeSettingsSections } = await import("./bot-settings.server");
    return writeSettingsSections(data.guildId, data.patch, data.base);
  });

// Never return protected secret values to the browser.
export const getBotConnection = createServerFn({ method: "GET" }).handler(async () => {
  await requireConsoleAccess();
  return { configured: Boolean(process.env["BOT_SYNC_SECRET"]) };
});

export const savePrefixCommand = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ guildId: z.string().regex(/^\d{5,25}$/), originalName: z.string().optional(), command: prefixCommandFormSchema }).parse(input))
  .handler(async ({ data }) => {
    await requireConsoleAccess();
    assertConsoleGuild(data.guildId);
    const { readBotSettings, writeBotSettings } = await import("./bot-settings.server");
    const settings = await readBotSettings(data.guildId);
    if (data.originalName && !settings.prefixCommands.some((c) => c.name === data.originalName)) throw new Error("Cette commande n’existe plus. Actualise la liste.");
    if (settings.prefixCommands.some((c) => c.name === data.command.name && c.name !== data.originalName)) throw new Error("Ce nom de commande existe déjà.");
    const commands = data.originalName ? settings.prefixCommands.map((c) => c.name === data.originalName ? data.command : c) : [...settings.prefixCommands, data.command];
    return writeBotSettings(data.guildId, { ...settings, prefixCommands: commands }, true);
  });

export const deletePrefixCommand = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ guildId: z.string().regex(/^\d{5,25}$/), name: z.string().min(1).max(32) }).parse(input))
  .handler(async ({ data }) => {
    await requireConsoleAccess();
    assertConsoleGuild(data.guildId);
    const { readBotSettings, writeBotSettings } = await import("./bot-settings.server");
    const settings = await readBotSettings(data.guildId);
    return writeBotSettings(data.guildId, { ...settings, prefixCommands: settings.prefixCommands.filter((c) => c.name !== data.name) }, true);
  });
