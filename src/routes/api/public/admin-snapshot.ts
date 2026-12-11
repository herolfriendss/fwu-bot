import { createFileRoute } from "@tanstack/react-router";
import { readBoundedText } from "@/lib/http-body";
import { adminReportSchema } from "@/lib/admin-snapshot";
import { requireProfile, profileCanAccessGuild } from "@/lib/bot-sync-auth.server";

// Written by the bot process serving the fwu domain, every 15 minutes (BOT_SYNC_SECRET bearer).
export const Route = createFileRoute("/api/public/admin-snapshot")({ server: { handlers: {
  POST: async ({ request }) => {
    const headers = { "Cache-Control": "no-store" };
    const profile = requireProfile(request, ["fwu"]);
    if (!profile) return Response.json({ error: "unauthorized" }, { status: 401, headers });

    // Bounded payload: display names, counters and settings only (about 15 KB per guild).
    const text = await readBoundedText(request, 1_000_000);
    if (text === null) return Response.json({ error: "snapshot too large" }, { status: 413, headers });
    let input: unknown;
    try { input = JSON.parse(text); } catch { return Response.json({ error: "invalid json" }, { status: 400, headers }); }

    const result = adminReportSchema.safeParse(input);
    if (!result.success) return Response.json({ error: "invalid snapshot" }, { status: 400, headers });

    if (result.data.snapshots.some((snapshot) => !profileCanAccessGuild(profile, snapshot.guildId))) {
      return Response.json({ error: "guild_forbidden_for_profile" }, { status: 403, headers });
    }
    const future = Date.now() + 60_000;
    if (result.data.snapshots.some((s) => Date.parse(s.capturedAt) > future)) {
      return Response.json({ error: "invalid timestamp" }, { status: 400, headers });
    }

    const { writeAdminSnapshots } = await import("@/lib/admin-snapshot.server");
    const written = await writeAdminSnapshots(result.data);
    return Response.json({ ok: true, written }, { headers });
  },
} } });
