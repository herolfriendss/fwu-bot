import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { applySectionPatch, mergeSettingsForWrite, sanitizeSettings, sectionConflicts, SECTION_LABELS, type BotSettings } from "./bot-settings";
import { authenticateBotProfile } from "./bot-sync-auth.server";

// Call only after requireOwner() or the BOT_SYNC_SECRET check.
export async function readBotSettings(guildId: string): Promise<BotSettings> {
  const { data, error } = await supabaseAdmin.from("bot_settings").select("settings").eq("guild_id", guildId).maybeSingle();
  if (error) {
    console.error("[bot-settings] Supabase read failed:", { code: error.code, message: error.message });
    throw new Error(`bot_settings_read_failed:${error.code ?? "unknown"}`);
  }
  return sanitizeSettings(data?.settings);
}

export async function readBotSettingsForGuilds(guildIds: readonly string[]): Promise<Record<string, BotSettings>> {
  const ids = [...new Set(guildIds.filter((id) => /^\\d{5,25}$/.test(id)))];
  if (!ids.length) return {};
  const { data, error } = await supabaseAdmin.from("bot_settings")
    .select("guild_id, settings")
    .in("guild_id", ids);
  if (error) {
    console.error("[bot-settings] scoped read failed:", { code: error.code, message: error.message });
    throw new Error(`bot_settings_read_failed:${error.code ?? "unknown"}`);
  }
  return Object.fromEntries((data ?? []).map((r) => [r.guild_id, sanitizeSettings(r.settings)]));
}

/** OWNER/dashboard-only bulk accessor; bot processes must use readBotSettingsForGuilds. */
export async function readAllBotSettings(): Promise<Record<string, BotSettings>> {
  const { data, error } = await supabaseAdmin.from("bot_settings").select("guild_id, settings");
  if (error) {
    console.error("[bot-settings] Supabase bulk read failed:", { code: error.code, message: error.message });
    throw new Error(`bot_settings_read_failed:${error.code ?? "unknown"}`);
  }
  return Object.fromEntries((data ?? []).map((r) => [r.guild_id, sanitizeSettings(r.settings)]));
}

export async function writeBotSettings(guildId: string, settings: BotSettings, updateCommands = false) {
  // General settings saves must not overwrite commands edited in another tab.
  const latest = await readBotSettings(guildId);
  const next = mergeSettingsForWrite(settings, latest, updateCommands);
  const { error } = await supabaseAdmin
    .from("bot_settings")
    .upsert({ guild_id: guildId, settings: next as never, updated_at: new Date().toISOString() });
  if (error) {
    console.error("[bot-settings] Supabase upsert failed:", { code: error.code, message: error.message, details: error.details, hint: error.hint });
    throw new Error(`bot_settings_write_failed:${error.code ?? "unknown"}`);
  }
  if (latest.ai.memoryEnabled === true && next.ai.memoryEnabled !== true) {
    const { error: purgeError } = await supabaseAdmin.from("bot_ai_memory").delete().eq("guild_id", guildId);
    if (purgeError) throw new Error("Les réglages sont enregistrés, mais la purge de la mémoire IA a échoué. Réessaie ou vérifie la table bot_ai_memory.");
  }
  return next;
}

/**
 * Shared write rule for every editor (dashboard, /setup, bot-sync): write only the sections that
 * changed, and refuse when one of them was modified elsewhere since the editor loaded it.
 * Call only after requireOwner() or the BOT_SYNC_SECRET check.
 */
export async function writeSettingsSections(guildId: string, patch: unknown, base: unknown) {
  const latest = await readBotSettings(guildId);
  const conflicts = sectionConflicts(latest, patch, base);
  if (conflicts.length) {
    const names = conflicts.map((key) => `« ${SECTION_LABELS[key]} »`).join(", ");
    throw new Error(`Modifié entre-temps depuis Discord ou un autre onglet : ${names}. Recharge la page pour voir la version actuelle, puis refais ta modification.`);
  }
  const saved = await writeBotSettings(guildId, applySectionPatch(latest, patch));
  if (patch && typeof patch === "object" && Object.hasOwn(patch, "publicPage")) {
    const { forgetPublicPage } = await import("./public-page.server");
    forgetPublicPage(guildId);
  }
  return saved;
}

/** Legacy boolean contract; now succeeds only for a profile-scoped credential. */
export function checkBotSecret(request: Request): boolean {
  return authenticateBotProfile(request) !== null;
}

/** Route handlers should use this when their authorization is profile-specific. */
export { authenticateBotProfile } from "./bot-sync-auth.server";
