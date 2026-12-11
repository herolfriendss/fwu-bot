import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { CoAdmin, OwnerTask } from "./console-qg";

// Co-gérants de la console et tâches du QG. Table console_access / owner_tasks (service_role uniquement).
// Lecture des co-gérants : à chaque requête de console, avec un cache court ; une erreur de base = aucun
// co-gérant (on refuse plutôt que d'ouvrir). Toute écriture vide le cache : un retrait coupe l'accès aussitôt.

const CACHE_MS = 10_000;
let cached: { ids: Set<string>; exp: number } | null = null;

export function invalidateCoAdminCache() {
  cached = null;
}

type AccessRow = { discord_id: string; label: string; added_at: string; last_login_at: string | null };
type TaskRow = { id: string; title: string; done: boolean; created_at: string; done_at: string | null };

const table = (name: "console_access" | "owner_tasks") => supabaseAdmin.from(name as never);

export async function isCoAdmin(discordId: string): Promise<boolean> {
  const now = Date.now();
  if (!cached || cached.exp <= now) {
    const { data, error } = await table("console_access").select("discord_id");
    const rows = (error ? [] : (data ?? [])) as unknown as Pick<AccessRow, "discord_id">[];
    cached = { ids: new Set(rows.map((r) => r.discord_id)), exp: now + (error ? 2_000 : CACHE_MS) };
  }
  return cached.ids.has(discordId);
}

export async function listCoAdmins(): Promise<CoAdmin[]> {
  const { data, error } = await table("console_access").select("discord_id,label,added_at,last_login_at").order("added_at");
  if (error) throw new Error("Lecture des accès impossible. Vérifie que la migration console_access est appliquée.");
  return ((data ?? []) as unknown as AccessRow[]).map((r) => ({ discordId: r.discord_id, label: r.label, addedAt: r.added_at, lastLoginAt: r.last_login_at }));
}

export async function coAdminLabel(discordId: string): Promise<string> {
  const { data } = await table("console_access").select("label").eq("discord_id", discordId).maybeSingle();
  return ((data as { label?: string } | null)?.label ?? "").trim();
}

export async function addCoAdmin(discordId: string, label: string) {
  const { error } = await table("console_access").insert({ discord_id: discordId, label } as never);
  invalidateCoAdminCache();
  if (error) throw new Error("Ajout impossible pour le moment.");
}

export async function removeCoAdmin(discordId: string) {
  const { error } = await table("console_access").delete().eq("discord_id", discordId);
  invalidateCoAdminCache();
  if (error) throw new Error("Retrait impossible pour le moment.");
}

export async function markCoAdminLogin(discordId: string) {
  await table("console_access").update({ last_login_at: new Date().toISOString() } as never).eq("discord_id", discordId);
}

export async function listTasks(): Promise<OwnerTask[]> {
  const { data, error } = await table("owner_tasks").select("id,title,done,created_at,done_at").order("done").order("created_at", { ascending: false }).limit(300);
  if (error) throw new Error("Lecture des tâches impossible. Vérifie que la migration owner_tasks est appliquée.");
  return ((data ?? []) as unknown as TaskRow[]).map((r) => ({ id: r.id, title: r.title, done: r.done, createdAt: r.created_at, doneAt: r.done_at }));
}

export async function countOpenTasks(): Promise<number> {
  const { count } = await table("owner_tasks").select("id", { count: "exact", head: true }).eq("done", false);
  return count ?? 0;
}

export async function addTask(title: string) {
  const { error } = await table("owner_tasks").insert({ title } as never);
  if (error) throw new Error("Ajout de la tâche impossible.");
}

export async function setTaskDone(id: string, done: boolean) {
  const { error } = await table("owner_tasks").update({ done, done_at: done ? new Date().toISOString() : null } as never).eq("id", id);
  if (error) throw new Error("Mise à jour impossible.");
}

export async function deleteTask(id: string) {
  const { error } = await table("owner_tasks").delete().eq("id", id);
  if (error) throw new Error("Suppression impossible.");
}
