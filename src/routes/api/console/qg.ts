import { createFileRoute } from "@tanstack/react-router";
import { readBoundedText } from "@/lib/http-body";
import { checkCoAdminAdd, MAX_OPEN_TASKS, qgActionSchema } from "@/lib/console-qg";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

// QG de la console : OWNER seul (cookie de session). Un co-gérant reçoit 403, même s'il a accès au reste du site.
// Défense CSRF identique à /api/console/restart : SameSite=Lax, en-tête personnalisé, JSON obligatoire.
export const Route = createFileRoute("/api/console/qg")({
  server: {
    handlers: {
      GET: async () => {
        const { isOwner } = await import("@/lib/discord.server");
        if (!(await isOwner())) return json(403, { error: "Le QG est réservé à l'OWNER." });
        const access = await import("@/lib/console-access.server");
        const [tasks, coAdmins] = await Promise.allSettled([access.listTasks(), access.listCoAdmins()]);
        return json(200, {
          tasks: tasks.status === "fulfilled" ? tasks.value : null,
          coAdmins: coAdmins.status === "fulfilled" ? coAdmins.value : null,
          error: tasks.status === "rejected" || coAdmins.status === "rejected" ? "Migration 202612120001_console_access_and_qg.sql à appliquer dans Supabase." : null,
        });
      },
      POST: async ({ request }) => {
        const { isOwner, configuredPndOwners } = await import("@/lib/discord.server");
        if (!(await isOwner())) return json(403, { error: "Le QG est réservé à l'OWNER." });
        const site = request.headers.get("sec-fetch-site");
        if (site && site !== "same-origin" && site !== "none") return json(403, { error: "Requête refusée." });
        if (request.headers.get("x-console-action") !== "qg") return json(403, { error: "Requête refusée." });
        if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return json(415, { error: "Format attendu : JSON." });
        const text = await readBoundedText(request, 1024);
        if (text === null) return json(413, { error: "Requête trop grande." });
        let input: unknown;
        try { input = JSON.parse(text); } catch { return json(400, { error: "JSON invalide." }); }
        const parsed = qgActionSchema.safeParse(input);
        if (!parsed.success) return json(400, { error: parsed.error.issues[0]?.message ?? "Demande invalide." });

        const access = await import("@/lib/console-access.server");
        const a = parsed.data;
        try {
          switch (a.action) {
            case "access-add": {
              const refused = checkCoAdminAdd(a.discordId, configuredPndOwners(), await access.listCoAdmins());
              if (refused) return json(409, { error: refused });
              await access.addCoAdmin(a.discordId, a.label);
              const { postOpsAlert } = await import("@/lib/ops-alert.server");
              void postOpsAlert(`👥 Nouvel accès à la console : ${a.label || "co-gérant sans nom"} a été autorisé depuis le QG.`).catch(() => {});
              return json(200, { ok: true, message: "Accès donné. Il peut se connecter tout de suite avec Discord." });
            }
            case "access-remove":
              await access.removeCoAdmin(a.discordId);
              return json(200, { ok: true, message: "Accès retiré : sa session est coupée." });
            case "task-add":
              if ((await access.countOpenTasks()) >= MAX_OPEN_TASKS) return json(409, { error: `Déjà ${MAX_OPEN_TASKS} tâches ouvertes : coche ou supprime-en d'abord.` });
              await access.addTask(a.title);
              return json(200, { ok: true, message: "Tâche ajoutée." });
            case "task-toggle":
              await access.setTaskDone(a.id, a.done);
              return json(200, { ok: true });
            case "task-delete":
              await access.deleteTask(a.id);
              return json(200, { ok: true, message: "Tâche supprimée." });
          }
        } catch (error) {
          return json(500, { error: error instanceof Error ? error.message : "Action impossible pour le moment." });
        }
      },
    },
  },
});
