import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/auth/discord/diagnostic")({
  server: { handlers: {
    GET: async ({ request }) => {
      const { formatOAuthDiagnostic, runOAuthDiagnostic } = await import("@/lib/oauth-diagnostic.server");
      const forwarded = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
      const host = forwarded || request.headers.get("host") || null;
      const safeHost = host && /^[a-z0-9.-]+(:\d+)?$/i.test(host) ? host.toLowerCase() : null;
      const text = formatOAuthDiagnostic(await runOAuthDiagnostic(safeHost));
      return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
    },
  } },
});
