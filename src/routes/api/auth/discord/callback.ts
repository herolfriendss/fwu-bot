import { createFileRoute } from "@tanstack/react-router";
import { clearOwnerSession, configuredPndOwners, consumeOAuthState } from "@/lib/discord.server";
import { safeOAuthDetail } from "@/lib/oauth-errors";

const clearPendingOAuth = clearOwnerSession;

const redirectToLogin = (reason: string, detail?: string | null) => new Response(null, {
  status: 303,
  headers: {
    Location: `/connexion?error=${encodeURIComponent(reason)}${detail ? `&detail=${encodeURIComponent(detail)}` : ""}`,
    "Cache-Control": "no-store",
  },
});

/** Journal serveur sans secret : étape, statut HTTP et code d'erreur Discord (liste fermée). */
function logOAuthFailure(step: string, status: number | null, detail: string | null) {
  console.error(`[connexion Discord] échec ${step}${status ? ` (HTTP ${status})` : ""}${detail ? ` : ${detail}` : ""}`);
}

type DiscordToken = { access_token?: string; token_type?: string; expires_in?: number; error?: string };
type DiscordUser = { id?: string; username?: string };

export const Route = createFileRoute("/api/auth/discord/callback")({
  server: { handlers: {
    GET: async ({ request }) => {
      const url = new URL(request.url);
      if (url.searchParams.has("error")) {
        await clearPendingOAuth().catch(() => {});
        const detail = safeOAuthDetail(url.searchParams.get("error"));
        logOAuthFailure("autorisation", null, detail);
        return detail && detail !== "access_denied" ? redirectToLogin("token_exchange_failed", detail) : redirectToLogin("discord_denied");
      }
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      if (!code || !state || code.length > 2048 || state.length > 256) {
        await clearPendingOAuth().catch(() => {});
        return redirectToLogin("invalid_callback");
      }

      let oauthSession: Awaited<ReturnType<typeof consumeOAuthState>>;
      try {
        oauthSession = await consumeOAuthState(state);
      } catch {
        logOAuthFailure("session", null, null);
        return redirectToLogin("session_unavailable");
      }
      if (!oauthSession) return redirectToLogin("invalid_state");
      const verifier = oauthSession.verifier;
      const clientId = process.env["DISCORD_CLIENT_ID"];
      const clientSecret = process.env["DISCORD_CLIENT_SECRET"];
      const redirectUri = process.env["DISCORD_OAUTH_REDIRECT_URI"];
      if (!clientId || !clientSecret || !redirectUri) return redirectToLogin("oauth_not_configured");

      try {
        const form = new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
          code_verifier: verifier,
        });
        const tokenResponse = await fetch("https://discord.com/api/v10/oauth2/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
          body: form,
          signal: AbortSignal.timeout(10_000),
        });
        if (!tokenResponse.ok) {
          const body = await tokenResponse.json().catch(() => ({})) as DiscordToken;
          const detail = tokenResponse.status === 429 ? "rate_limited" : safeOAuthDetail(body.error);
          logOAuthFailure("échange du code", tokenResponse.status, detail);
          return redirectToLogin("token_exchange_failed", detail);
        }
        const token = await tokenResponse.json() as DiscordToken;
        if (!token.access_token || token.token_type?.toLowerCase() !== "bearer") return redirectToLogin("invalid_token_response");

        const userResponse = await fetch("https://discord.com/api/v10/users/@me", {
          headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/json" },
          signal: AbortSignal.timeout(10_000),
        });
        if (!userResponse.ok) {
          logOAuthFailure("identité", userResponse.status, null);
          return redirectToLogin("identity_lookup_failed");
        }
        const user = await userResponse.json() as DiscordUser;
        if (!user.id || !/^\d{5,25}$/.test(user.id)) return redirectToLogin("invalid_identity");
        // Seuls l'OWNER configuré et les co-gérants qu'il a autorisés dans le QG ouvrent une session
        // (contrôle serveur, l'identifiant n'est jamais renvoyé).
        const at = new Date().toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris" });
        const device = () => import("@/lib/ops-alert.server").then(({ describeDevice }) => describeDevice(request.headers.get("user-agent")));
        if (configuredPndOwners().includes(user.id)) {
          await oauthSession.establish(user.id, "owner");
          // Alerte de connexion à la console (webhook des alertes, s'il est configuré). Jamais bloquant.
          void import("@/lib/ops-alert.server").then(async ({ postOpsAlert }) =>
            postOpsAlert(`🔐 Connexion à la console du site (${await device()}) à ${at}. Si ce n'est pas toi : change ton mot de passe Discord et régénère SESSION_SECRET.`),
          ).catch(() => {});
        } else {
          const access = await import("@/lib/console-access.server");
          if (!(await access.isCoAdmin(user.id))) {
            logOAuthFailure("compte non autorisé", null, null);
            return redirectToLogin("not_owner");
          }
          await oauthSession.establish(user.id, "coadmin");
          void access.markCoAdminLogin(user.id).catch(() => {});
          void Promise.all([import("@/lib/ops-alert.server"), access.coAdminLabel(user.id)]).then(async ([{ postOpsAlert }, label]) =>
            postOpsAlert(`👥 Connexion du co-gérant ${label || "sans nom"} à la console du site (${await device()}) à ${at}. Pour lui retirer l'accès : QG, section « Accès au site ».`),
          ).catch(() => {});
        }
        return new Response(null, { status: 303, headers: { Location: "/console/", "Cache-Control": "no-store" } });
      } catch (error) {
        console.error("Discord OAuth callback failed:", error instanceof Error ? error.message : "unknown error");
        return redirectToLogin("oauth_failed");
      }
    },
  } },
});
