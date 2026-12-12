import { createFileRoute } from "@tanstack/react-router";
import { readBoundedText } from "@/lib/http-body";
import { botRoundSchema } from "@/lib/console-actions";
import { authenticateBotProfile } from "@/lib/bot-sync-auth.server";

// Bot → site (décision 184) : chaque bot remet les résultats de SES ordres et reçoit les nouveaux.
// Porteur propre au profil : un bot ne voit jamais les ordres d'un autre.
export const Route = createFileRoute("/api/public/console-actions")({ server: { handlers: {
  POST: async ({ request }) => {
    const headers = { "Cache-Control": "no-store" };
    const profile = authenticateBotProfile(request);
    if (!profile) return Response.json({ error: "unauthorized" }, { status: 401, headers });
    const text = await readBoundedText(request, 12_000);
    if (text === null) return Response.json({ error: "too large" }, { status: 413, headers });
    let input: unknown;
    try { input = JSON.parse(text); } catch { return Response.json({ error: "invalid json" }, { status: 400, headers }); }
    const round = botRoundSchema.safeParse(input);
    if (!round.success) return Response.json({ error: "invalid round" }, { status: 400, headers });
    try {
      const { botRound } = await import("@/lib/console-actions.server");
      return Response.json({ ok: true, actions: await botRound(profile, round.data) }, { headers });
    } catch {
      return Response.json({ ok: true, actions: [] }, { headers }); // table absente avant la migration
    }
  },
} } });
