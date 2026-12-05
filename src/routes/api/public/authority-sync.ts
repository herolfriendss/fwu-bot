import { createFileRoute } from "@tanstack/react-router";
import { readBoundedText } from "@/lib/http-body";
import { authoritySyncSchema } from "@/lib/authority-console";
import { requireProfile, profileCanAccessGuild } from "@/lib/bot-sync-auth.server";

// Written by the bot carrying /authority (AUTHORITY, or SUCK ME while AUTHORITY is offline) every minute, BOT_SYNC_SECRET bearer.
// Answers with the console decisions waiting for this bot's guilds.
export const Route = createFileRoute("/api/public/authority-sync")({ server: { handlers: {
  POST: async ({ request }) => {
    const headers = { "Cache-Control": "no-store" };
    // AUTHORITY porte son domaine dès qu'il est en ligne ; SUCK ME seulement en relais (FLEET_HOSTS).
    const profile = requireProfile(request, ["authority", "suckme"]);
    if (!profile) return Response.json({ error: "unauthorized" }, { status: 401, headers });
    const text = await readBoundedText(request, 500_000);
    if (text === null) return Response.json({ error: "too large" }, { status: 413, headers });
    let input: unknown;
    try { input = JSON.parse(text); } catch { return Response.json({ error: "invalid json" }, { status: 400, headers }); }
    const parsed = authoritySyncSchema.safeParse(input);
    if (!parsed.success) return Response.json({ error: "invalid sync" }, { status: 400, headers });
    if (parsed.data.snapshots.some((snapshot) => !profileCanAccessGuild(profile, snapshot.guildId))) {
      return Response.json({ error: "guild_forbidden_for_profile" }, { status: 403, headers });
    }
    if (parsed.data.results.some((result) => result.guildId && !profileCanAccessGuild(profile, result.guildId))) {
      return Response.json({ error: "result_guild_forbidden_for_profile" }, { status: 403, headers });
    }
    try {
      const { syncAuthority } = await import("@/lib/authority-console.server");
      return Response.json({ ok: true, decisions: await syncAuthority(parsed.data) }, { headers });
    } catch {
      return Response.json({ error: "storage unavailable" }, { status: 503, headers });
    }
  },
} } });
