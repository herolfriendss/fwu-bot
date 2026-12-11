import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { adminReportSchema, adminSnapshotSchema, type AdminSnapshot } from "./admin-snapshot";

// Only reachable after isOwner() (console) or the BOT_SYNC_SECRET check (bot writes).
export async function readAdminSnapshots(): Promise<AdminSnapshot[]> {
  const { data, error } = await supabaseAdmin.from("bot_admin_snapshots").select("snapshot");
  if (error) return []; // migration absente : la console garde ses sections en aperçu
  const out: AdminSnapshot[] = [];
  for (const row of data ?? []) {
    const parsed = adminSnapshotSchema.safeParse(row.snapshot);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

export async function writeAdminSnapshots(input: unknown): Promise<number> {
  const report = adminReportSchema.parse(input);
  if (!report.snapshots.length) return 0;
  const updatedAt = new Date().toISOString();
  const rows = report.snapshots.map((snapshot) => ({ guild_id: snapshot.guildId, snapshot: snapshot as never, captured_at: snapshot.capturedAt, updated_at: updatedAt }));
  const { error } = await supabaseAdmin.from("bot_admin_snapshots").upsert(rows, { onConflict: "guild_id" });
  if (error) throw new Error("Impossible d’enregistrer l’instantané d’administration. Vérifie que la migration bot_admin_snapshots est appliquée.");
  return rows.length;
}
