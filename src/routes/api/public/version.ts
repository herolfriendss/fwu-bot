import { createFileRoute } from "@tanstack/react-router";
import { siteVersion } from "@/lib/site-version";

export const Route = createFileRoute("/api/public/version")({ server: { handlers: {
  GET: async () => Response.json(siteVersion(process.env), { headers: { "Cache-Control": "no-store" } }),
} } });
