import { describe, expect, it, vi, afterEach } from "vitest";
import { describeOAuthError, safeOAuthDetail } from "@/lib/oauth-errors";
import { checkRedirectUri, formatOAuthDiagnostic, runOAuthDiagnostic } from "@/lib/oauth-diagnostic.server";

describe("messages de connexion", () => {
  it("n'accepte que des codes Discord connus", () => {
    expect(safeOAuthDetail("invalid_client")).toBe("invalid_client");
    expect(safeOAuthDetail("<script>")).toBeNull();
    expect(safeOAuthDetail(42)).toBeNull();
  });
  it("explique chaque cause", () => {
    expect(describeOAuthError(undefined)).toBeNull();
    expect(describeOAuthError("not_owner")).toContain("OWNER");
    expect(describeOAuthError("token_exchange_failed", "invalid_client")).toContain("DISCORD_CLIENT_SECRET");
    expect(describeOAuthError("token_exchange_failed", "invalid_grant")).toContain("Redirects");
    expect(describeOAuthError("token_exchange_failed", "texte libre")).toBe("Discord a refusé l'échange du code de connexion.");
    expect(describeOAuthError("inconnu")).toBe("Connexion impossible. Réessaie.");
    expect(describeOAuthError("token_exchange_failed", "consent_required")).toContain("écran d'autorisation");
  });
});

describe("adresse de retour", () => {
  const host = "her-v3-dashboard.onrender.com";
  it("valide l'adresse exacte", () => {
    expect(checkRedirectUri(`https://${host}/api/auth/discord/callback`, host).ok).toBe(true);
  });
  it("signale les écarts", () => {
    expect(checkRedirectUri(undefined, host).ok).toBe(false);
    expect(checkRedirectUri(`http://${host}/api/auth/discord/callback`, host).detail).toContain("https://");
    expect(checkRedirectUri(`https://${host}/api/auth/callback`, host).detail).toContain("chemin");
    expect(checkRedirectUri("https://ancien.onrender.com/api/auth/discord/callback", host).detail).toContain(host);
  });
});

describe("diagnostic", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("n'affiche aucun secret et détecte un secret refusé", async () => {
    const fetchMock = vi.fn(async (url: string) => url.includes("/rpc")
      ? new Response(JSON.stringify({ name: "Console" }), { status: 200 })
      : new Response(JSON.stringify({ error: "invalid_client" }), { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    const env = {
      DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "tres-secret-valeur",
      DISCORD_OAUTH_REDIRECT_URI: "https://site.example/api/auth/discord/callback",
      PND_OWNER_DISCORD_ID: "987654321098765432", SESSION_SECRET: "x".repeat(40),
    };
    const text = formatOAuthDiagnostic(await runOAuthDiagnostic("site.example", env, 1));
    expect(text).toContain("invalid_client");
    expect(text).toContain("« Console »");
    expect(text).not.toContain("tres-secret-valeur");
    expect(text).not.toContain("987654321098765432");
    expect(text).not.toContain("x".repeat(32));
  });
});

describe("démarrage de la connexion", () => {
  it("ne demande plus de connexion silencieuse (prompt=none)", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/routes/api/auth/discord/start.ts", "utf8")).not.toMatch(/prompt:\s*"none"/);
  });
});
