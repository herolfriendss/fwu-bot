import { createFileRoute } from "@tanstack/react-router";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

// Lecture seule pour la console (/console/). OWNER ou co-gérant autorisé (cookie de session).
// « viewer.role » dit à la page s'il faut montrer le QG et AUTHORITY (le serveur les refuse de toute façon).
export const Route = createFileRoute("/api/console/state")({
  server: {
    handlers: {
      GET: async () => {
        const { consoleViewer } = await import("@/lib/discord.server");
        const viewer = await consoleViewer();
        if (!viewer) return json(401, { error: "Session expirée : reconnectez-vous." });
        try {
          const { readConsoleState } = await import("@/lib/console-state.server");
          return json(200, { ...(await readConsoleState()), viewer: { role: viewer.role } });
        } catch {
          return json(500, { error: "Lecture impossible pour le moment. Réessayez dans quelques secondes." });
        }
      },
    },
  },
});
