import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/auth/discord/diagnostic")({
  server: { handlers: {
    GET: async ({ request }) => {
      const { diagnosticRequestHost, formatOAuthDiagnostic, runOAuthDiagnostic } = await import("@/lib/oauth-diagnostic.server");
      const text = formatOAuthDiagnostic(await runOAuthDiagnostic(diagnosticRequestHost(request.url, request.headers.get("host"))));
      return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
    },
  } },
});
