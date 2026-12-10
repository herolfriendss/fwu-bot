// Version publique du site : seulement le commit déployé et l'hébergeur, rien d'autre (décision 149).
// Sert à /maj lancer pour dire honnêtement si Render a déployé la version installée sur le VPS.
const SHA = /^[0-9a-f]{40}$/;

export type SiteVersion = { commit: string | null; host: "render" | "self-hosted" };

export function siteVersion(env: Record<string, string | undefined>): SiteVersion {
  const commit = (env["RENDER_GIT_COMMIT"] ?? env["FWU_SITE_COMMIT"] ?? "").trim().toLowerCase();
  return { commit: SHA.test(commit) ? commit : null, host: env["RENDER"] === "true" ? "render" : "self-hosted" };
}
