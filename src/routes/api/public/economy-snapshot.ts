import { createFileRoute } from "@tanstack/react-router";
import { readBoundedText } from "@/lib/http-body";
import { economyReportSchema } from "@/lib/economy";
import { requireProfile, profileCanAccessGuild } from "@/lib/bot-sync-auth.server";

export const Route = createFileRoute("/api/public/economy-snapshot")({ server: { handlers: {
  POST: async ({ request }) => {
    const headers = { "Cache-Control": "no-store" };
    const profile = requireProfile(request, ["fisc"]);
    if (!profile) return Response.json({ error: "unauthorized" }, { status: 401, headers });

    // Bounded payload: aggregates, display names and role names only.
    const text = await readBoundedText(request, 1_000_000);
    if (text === null) return Response.json({ error: "snapshot too large" }, { status: 413, headers });
    let input: unknown;
    try { input = JSON.parse(text); } catch { return Response.json({ error: "invalid json" }, { status: 400, headers }); }

    const result = economyReportSchema.safeParse(input);
    if (!result.success) return Response.json({ error: "invalid snapshot" }, { status: 400, headers });

    if (result.data.snapshots.some((snapshot) => !profileCanAccessGuild(profile, snapshot.guildId))) {
      return Response.json({ error: "guild_forbidden_for_profile" }, { status: 403, headers });
    }
    const future = Date.now() + 60_000;
    if (result.data.snapshots.some((s) => Date.parse(s.capturedAt) > future)) {
      return Response.json({ error: "invalid timestamp" }, { status: 400, headers });
    }

    const { writeEconomySnapshots } = await import("@/lib/economy.server");
    const written = await writeEconomySnapshots(result.data);
    return Response.json({ ok: true, written }, { headers });
  },
} } });
