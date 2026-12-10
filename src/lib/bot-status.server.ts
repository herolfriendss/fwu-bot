import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { runtimeReportSchema, runtimeStatusRowId, type RuntimeReport, type RuntimeStatus } from "./bot-status";

// Call only after owner authentication or BOT_SYNC_SECRET verification.
export async function readRuntimeStatus(): Promise<RuntimeStatus | null> {
  const { data, error } = await supabaseAdmin
    .from("bot_runtime_status")
    .select("connected,last_seen,last_sync,started_at,events,guilds")
    .eq("id", "primary")
    .maybeSingle();

  if (error) throw new Error("Impossible de lire le statut du bot.");
  if (!data) return null;

  const report = runtimeReportSchema.parse({
    connected: data.connected,
    lastSync: data.last_sync ? new Date(data.last_sync).toISOString() : null,
    startedAt: new Date(data.started_at).toISOString(),
    events: data.events,
    guilds: data.guilds ?? [],
  });

  return { ...report, lastSeen: new Date(data.last_seen).toISOString() };
}

export async function writeRuntimeStatus(report: RuntimeReport) {
  const { error } = await supabaseAdmin.from("bot_runtime_status").upsert({
    id: runtimeStatusRowId(report.profile),
    connected: report.connected,
    last_seen: new Date().toISOString(),
    last_sync: report.lastSync,
    started_at: report.startedAt,
    events: report.events,
    guilds: report.guilds,
  });

  if (error) throw new Error("Impossible d’enregistrer le statut du bot.");
}

const DEDICATED_BOTS = ["guard", "fdpdlavoc", "suckme", "fisc", "investplus", "social", "event", "dispatch", "arcade", "authority"] as const;

/** Last report of each dedicated FWU bot (null when it never reported). */
export async function readDedicatedBotStatuses(): Promise<Record<(typeof DEDICATED_BOTS)[number], { connected: boolean; lastSeen: string; startedAt: string } | null>> {
  const { data, error } = await supabaseAdmin
    .from("bot_runtime_status")
    .select("id,connected,last_seen,started_at")
    .in("id", [...DEDICATED_BOTS]);
  if (error) throw new Error("Impossible de lire le statut des bots.");
  const out = Object.fromEntries(DEDICATED_BOTS.map((id) => [id, null])) as Record<(typeof DEDICATED_BOTS)[number], { connected: boolean; lastSeen: string; startedAt: string } | null>;
  for (const row of data ?? []) {
    if ((DEDICATED_BOTS as readonly string[]).includes(row.id)) {
      out[row.id as (typeof DEDICATED_BOTS)[number]] = { connected: row.connected, lastSeen: new Date(row.last_seen).toISOString(), startedAt: new Date(row.started_at).toISOString() };
    }
  }
  return out;
}

/** Every bot's full last report, keyed by profile (P1-01 registry). Owner-only callers. */
export async function readAllRuntimeStatuses(): Promise<Partial<Record<NonNullable<RuntimeReport["profile"]>, RuntimeStatus | null>>> {
  const { data, error } = await supabaseAdmin
    .from("bot_runtime_status")
    .select("id,connected,last_seen,last_sync,started_at,events,guilds");
  if (error) throw new Error("Impossible de lire le statut des bots.");
  const out: Partial<Record<NonNullable<RuntimeReport["profile"]>, RuntimeStatus | null>> = {};
  for (const row of data ?? []) {
    const profile = row.id === "primary" ? "fwu" : row.id;
    const parsed = runtimeReportSchema.safeParse({
      connected: row.connected,
      lastSync: row.last_sync ? new Date(row.last_sync).toISOString() : null,
      startedAt: new Date(row.started_at).toISOString(),
      events: row.events,
      guilds: row.guilds ?? [],
      profile,
    });
    if (!parsed.success) continue; // ligne inattendue : ignorée, jamais devinée
    out[parsed.data.profile ?? "fwu"] = { ...parsed.data, lastSeen: new Date(row.last_seen).toISOString() };
  }
  return out;
}

/**
 * Relais de SUCK ME (décision 146) : SUCK ME et FWU PRIME sont-ils en service ? Lu dans les
 * rapports authentifiés horodatés par le site (last_seen), jamais dans une requête de bot.
 * Lève en cas d'erreur de lecture : l'appelant refuse alors le relais.
 */
export async function readSuckmeRelayPresence(now = Date.now()): Promise<{ suckme: boolean; fwu: boolean }> {
  const { fleetPresenceFrom } = await import("./bot-sync-relay");
  const { data, error } = await supabaseAdmin
    .from("bot_runtime_status")
    .select("id,connected,last_seen,started_at")
    .in("id", ["primary", "suckme"]);
  if (error) throw new Error("Impossible de lire l'état de la flotte.");
  const statuses: Partial<Record<"fwu" | "suckme", RuntimeStatus>> = {};
  for (const row of data ?? []) {
    const profile = row.id === "primary" ? "fwu" : row.id === "suckme" ? "suckme" : null;
    if (!profile) continue;
    statuses[profile] = {
      connected: row.connected === true,
      lastSeen: new Date(row.last_seen).toISOString(),
      startedAt: new Date(row.started_at).toISOString(),
      lastSync: null,
      events: [],
      guilds: [],
    } as RuntimeStatus;
  }
  return fleetPresenceFrom(statuses, now);
}
