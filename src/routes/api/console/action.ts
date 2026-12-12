import { createFileRoute } from "@tanstack/react-router";
import { readBoundedText } from "@/lib/http-body";
import { parseConsoleAction } from "@/lib/console-actions";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

// Ordres de la console vers les bots (décision 184). OWNER ou co-gérant autorisé (cookie de session).
// Le bot exécute au nom de l'auteur, avec ses droits Discord : le site ne donne aucun pouvoir en plus.
// Défense CSRF identique à /api/console/restart : SameSite=Lax, en-tête personnalisé, JSON obligatoire.
export const Route = createFileRoute("/api/console/action")({
  server: {
    handlers: {
      GET: async () => {
        const { consoleViewer, configuredPndOwners } = await import("@/lib/discord.server");
        if (!(await consoleViewer())) return json(401, { error: "Session expirée : reconnectez-vous." });
        const { readRecentActions } = await import("@/lib/console-actions.server");
        const actions = await readRecentActions(configuredPndOwners()).catch(() => null);
        return json(200, { actions, error: actions ? null : "Ordres indisponibles : migration 202612120002_bot_console_actions.sql à appliquer." });
      },
      POST: async ({ request }) => {
        const { consoleViewer } = await import("@/lib/discord.server");
        const viewer = await consoleViewer();
        if (!viewer) return json(401, { error: "Session expirée : reconnectez-vous." });
        const site = request.headers.get("sec-fetch-site");
        if (site && site !== "same-origin" && site !== "none") return json(403, { error: "Requête refusée." });
        if (request.headers.get("x-console-action") !== "bot-action") return json(403, { error: "Requête refusée." });
        if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return json(415, { error: "Format attendu : JSON." });
        const text = await readBoundedText(request, 1024);
        if (text === null) return json(413, { error: "Requête trop grande." });
        let input: unknown;
        try { input = JSON.parse(text); } catch { return json(400, { error: "JSON invalide." }); }
        const parsed = parseConsoleAction(input);
        if (!parsed) return json(400, { error: "Action inconnue ou paramètres invalides." });
        try {
          const { queueConsoleAction } = await import("@/lib/console-actions.server");
          const result = await queueConsoleAction(viewer, parsed);
          return result.ok ? json(202, { ok: true, id: result.id, message: "Ordre envoyé : le bot l'exécute dans quelques secondes." }) : json(result.status, { error: result.error });
        } catch {
          return json(500, { error: "Impossible d'enregistrer l'ordre pour le moment." });
        }
      },
    },
  },
});
