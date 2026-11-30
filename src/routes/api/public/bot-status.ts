import { createFileRoute } from "@tanstack/react-router";
import { readBoundedText } from "@/lib/http-body";
import { runtimeReportSchema } from "@/lib/bot-status";
import { authenticateBotProfile, profileCanAccessGuild } from "@/lib/bot-sync-auth.server";

export const Route = createFileRoute("/api/public/bot-status")({ server: { handlers: {
  POST: async ({ request }) => {
    const headers = { "Cache-Control": "no-store" };
    const profile = authenticateBotProfile(request);
    if (!profile) return Response.json({ error: "unauthorized" }, { status: 401, headers });
    // Only known event codes, never arbitrary logs, tokens or message contents.
    const text = await readBoundedText(request, 12_000);
    if (text === null) return Response.json({ error: "report too large" }, { status: 413, headers });
    let input: unknown;
    try { input = JSON.parse(text); } catch { return Response.json({ error: "invalid json" }, { status: 400, headers }); }
    const result = runtimeReportSchema.safeParse(input);
    if (!result.success) return Response.json({ error: "invalid report" }, { status: 400, headers });
    if ((result.data.profile ?? "fwu") !== profile) return Response.json({ error: "profile_mismatch" }, { status: 403, headers });
    if (result.data.guilds.some((guild) => !profileCanAccessGuild(profile, guild.id))) {
      return Response.json({ error: "guild_forbidden_for_profile" }, { status: 403, headers });
    }
    const report = { ...result.data, profile };
    const times = [report.startedAt, report.lastSync, ...report.events.map((e) => e.at)].filter((t): t is string => t !== null);
    if (times.some((t) => Date.parse(t) > Date.now() + 60_000)) return Response.json({ error: "invalid timestamp" }, { status: 400, headers });
    const { writeRuntimeStatus } = await import("@/lib/bot-status.server");
    await writeRuntimeStatus(report);
    // Console du site : un éventuel ordre de redémarrage pour CE bot part dans la réponse (livré une seule fois).
    // Une panne de cette étape ne doit jamais empêcher l'enregistrement du statut.
    let command = null;
    try {
      const { takePendingCommand } = await import("@/lib/bot-control.server");
      command = await takePendingCommand(profile);
    } catch { /* table absente avant la migration, ou base injoignable */ }
    return Response.json({ ok: true, command }, { headers });
  },
} } });