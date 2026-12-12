import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { ONLINE_WINDOW_MS } from "./bot-control";
import type { BotProfileId } from "./bot-profiles";
import { profileCanAccessGuild } from "./bot-sync-auth.server";
import { ACTION_RESULT_TIMEOUT_MS, ACTION_TTL_MS, actionLabel, MAX_ACTIONS_PER_MINUTE, type ConsoleActionView } from "./console-actions";
import type { ConsoleViewer } from "./console-qg";

// Ordres de la console (décision 184). Lecture et dépôt : seulement après consoleViewer().
// Livraison au bot : seulement après authenticateBotProfile(), et uniquement les ordres de CE profil.

type Row = { id: string; profile: string; guild_id: string; action: string; params: Record<string, unknown>; requested_by: string; requested_at: string; status: string; done_at: string | null; result: string | null };
const table = () => supabaseAdmin.from("bot_console_actions" as never);
const NOT_READY = "Ordres indisponibles : applique la migration 202612120002_bot_console_actions.sql dans Supabase.";

export type QueueResult = { ok: true; id: string } | { ok: false; status: number; error: string };

async function botOnline(profile: BotProfileId) {
  const { data } = await supabaseAdmin.from("bot_runtime_status").select("last_seen").eq("id", profile === "fwu" ? "primary" : profile).maybeSingle();
  return Boolean(data && Date.now() - Date.parse(data.last_seen) <= ONLINE_WINDOW_MS);
}

export async function queueConsoleAction(viewer: ConsoleViewer, input: { action: string; guildId: string; params: Record<string, unknown>; profile: BotProfileId }): Promise<QueueResult> {
  if (!profileCanAccessGuild(input.profile, input.guildId)) return { ok: false, status: 403, error: "Ce bot ne sert pas ce serveur." };
  if (!(await botOnline(input.profile))) return { ok: false, status: 409, error: "Le bot qui exécute cette action est hors ligne : rien n'a été envoyé." };
  await expireOld();
  const since = new Date(Date.now() - 60_000).toISOString();
  const { count, error: countError } = await table().select("id", { count: "exact", head: true }).eq("requested_by", viewer.id).gte("requested_at", since);
  if (countError) return { ok: false, status: 500, error: NOT_READY };
  if ((count ?? 0) >= MAX_ACTIONS_PER_MINUTE) return { ok: false, status: 429, error: "Trop d'ordres en une minute : patiente un peu." };
  const { data: same } = await table().select("id").eq("guild_id", input.guildId).eq("action", input.action).in("status", ["pending", "delivered"]).limit(1);
  if ((same as unknown[] | null)?.length) return { ok: false, status: 409, error: "Cet ordre est déjà en cours d'exécution." };
  const { data, error } = await table().insert({ profile: input.profile, guild_id: input.guildId, action: input.action, params: input.params, requested_by: viewer.id } as never).select("id").single();
  if (error || !data) return { ok: false, status: 500, error: NOT_READY };
  return { ok: true, id: (data as { id: string }).id };
}

/** Attend le résultat d'un ordre (le bot le lit environ toutes les 10 s). */
export async function waitForConsoleAction(id: string, timeoutMs = 25_000): Promise<{ status: string; result: string | null }> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const { data } = await table().select("status,result").eq("id", id).maybeSingle();
    const row = data as { status?: string; result?: string | null } | null;
    if (row?.status && row.status !== "pending" && row.status !== "delivered") {
      return { status: row.status, result: row.result ?? null };
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return { status: "failed", result: "Le bot n'a pas répondu à temps. Réessaie dans un instant." };
}

async function expireOld() {
  const now = Date.now();
  await table().update({ status: "expired", done_at: new Date(now).toISOString(), result: "Le bot n'a pas lu l'ordre à temps." } as never).eq("status", "pending").lt("requested_at", new Date(now - ACTION_TTL_MS).toISOString());
  await table().update({ status: "failed", done_at: new Date(now).toISOString(), result: "Pas de réponse du bot." } as never).eq("status", "delivered").lt("requested_at", new Date(now - ACTION_RESULT_TIMEOUT_MS).toISOString());
}

export async function readRecentActions(ownerIds: readonly string[], limit = 15): Promise<ConsoleActionView[] | null> {
  await expireOld().catch(() => {});
  const { data, error } = await table().select("id,action,params,status,result,requested_at,done_at,requested_by").order("requested_at", { ascending: false }).limit(limit);
  if (error) return null;
  return ((data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id, action: r.action, label: actionLabel(r.action, r.params), status: r.status, result: r.result,
    requestedAt: new Date(r.requested_at).toISOString(), doneAt: r.done_at ? new Date(r.done_at).toISOString() : null,
    byOwner: ownerIds.includes(r.requested_by),
  }));
}

/** Bot : remet les résultats (de SES ordres seulement) et, si `want`, reçoit les nouveaux ordres. */
export async function botRound(profile: BotProfileId, round: { want: boolean; results: { id: string; status: string; result: string }[] }) {
  for (const r of round.results) {
    const { data } = await table().update({ status: r.status, result: r.result.slice(0, 300), done_at: new Date().toISOString() } as never)
      .eq("id", r.id).eq("profile", profile).eq("status", "delivered").select("guild_id,action");
    const row = ((data ?? []) as unknown as Pick<Row, "guild_id" | "action">[])[0];
    if (row && r.status === "done" && row.action !== "admin.refresh") await requestRefresh(row.guild_id).catch(() => {});
  }
  if (!round.want) return [];
  await expireOld();
  const { data: pending } = await table().select("id,guild_id,action,params,requested_by,requested_at").eq("profile", profile).eq("status", "pending").order("requested_at").limit(10);
  const out = [];
  for (const row of (pending ?? []) as unknown as Row[]) {
    if (!profileCanAccessGuild(profile, row.guild_id)) continue;
    const { data } = await table().update({ status: "delivered", delivered_at: new Date().toISOString() } as never).eq("id", row.id).eq("status", "pending").select("id");
    if (!(data as unknown[] | null)?.length) continue; // déjà pris par une manche concurrente
    out.push({ id: row.id, guildId: row.guild_id, action: row.action, params: row.params ?? {}, requestedBy: row.requested_by });
  }
  return out;
}

/** Après une action réussie, le bot principal renvoie tout de suite l'instantané : la console se met à jour. */
async function requestRefresh(guildId: string) {
  if (!profileCanAccessGuild("fwu", guildId)) return;
  const { data: same } = await table().select("id").eq("guild_id", guildId).eq("action", "admin.refresh").in("status", ["pending", "delivered"]).limit(1);
  if ((same as unknown[] | null)?.length) return;
  const { configuredPndOwners } = await import("./discord.server");
  const actor = configuredPndOwners()[0];
  if (!actor) return;
  await table().insert({ profile: "fwu", guild_id: guildId, action: "admin.refresh", params: {}, requested_by: actor } as never);
}
