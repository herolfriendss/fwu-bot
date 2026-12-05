import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { logout } from "@/lib/discord.functions";
import { describeOAuthError, safeOAuthDetail } from "@/lib/oauth-errors";

export const Route = createFileRoute("/connexion")({
  head: () => ({
    meta: [
      { title: "Connexion — Console" },
      { name: "description", content: "Connexion sécurisée de l’OWNER FWU." },
      { property: "og:title", content: "Connexion — FWU V2" },
      { property: "og:description", content: "Espace réservé à l’OWNER FWU." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  // An optional key (not a key holding undefined) means links to /connexion need no search param.
  validateSearch: (search: Record<string, unknown>): { error?: string; detail?: string; logout?: true } => ({
    ...(typeof search["error"] === "string" ? { error: search["error"] } : {}),
    ...(safeOAuthDetail(search["detail"]) ? { detail: safeOAuthDetail(search["detail"])! } : {}),
    ...(search["logout"] === "1" ? { logout: true as const } : {}),
  }),
  component: Connexion,
});

function Connexion() {
  const { error, detail, logout: logoutRequested } = Route.useSearch();
  const logoutOwner = useServerFn(logout);
  const [logoutState, setLogoutState] = useState<"idle" | "pending" | "done" | "error">("idle");
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const message = describeOAuthError(error, detail);

  async function onLogout() {
    setLogoutState("pending");
    setLogoutError(null);
    try {
      await logoutOwner();
      setLogoutState("done");
    } catch (reason) {
      setLogoutError(reason instanceof Error ? reason.message : "Déconnexion impossible.");
      setLogoutState("error");
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-black px-6 text-white" style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}>
      <section className="w-full max-w-sm border border-white/80 p-8">
        <div className="mb-8 flex items-center gap-3">
          <span aria-hidden className="inline-block h-9 w-9 rounded-full border-2 border-white" />
          <span className="text-sm tracking-[0.3em] text-white/70">CONSOLE</span>
        </div>
        <h1 className="text-5xl font-bold leading-none tracking-tight">fwu</h1>
        {logoutRequested ? (
          <div className="mt-6 space-y-4">
            {logoutState === "done" ? (
              <>
                <p role="status" className="text-sm text-white/80">Session terminée. Tu es déconnecté de la console FWU.</p>
                <a
                  href="/connexion"
                  className="flex w-full items-center justify-center border border-white bg-white px-4 py-3 text-sm font-semibold text-black transition-colors hover:bg-black hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
                >
                  Retour à la connexion
                </a>
              </>
            ) : (
              <>
                <p className="text-sm text-white/60">Confirme la fermeture de ta session OWNER.</p>
                {logoutError && <p role="alert" className="border border-white/40 p-3 text-sm text-white">{logoutError}</p>}
                <button
                  type="button"
                  onClick={() => void onLogout()}
                  disabled={logoutState === "pending"}
                  className="flex w-full items-center justify-center border border-white bg-white px-4 py-3 text-sm font-semibold text-black transition-colors hover:bg-black hover:text-white disabled:cursor-wait disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
                >
                  {logoutState === "pending" ? "Déconnexion…" : "Confirmer la déconnexion"}
                </button>
                <a href="/console/" className="block text-center text-sm text-white/60 underline hover:text-white">
                  Annuler et retourner à la console
                </a>
              </>
            )}
          </div>
        ) : (
          <>
            <p className="mt-4 text-sm text-white/60">Accès réservé à l’OWNER. Connexion avec Discord.</p>
            {message && <p role="alert" className="mt-6 border border-white/40 p-3 text-sm text-white">{message}</p>}
            <a
              href="/api/auth/discord/start"
              className="mt-8 flex w-full items-center justify-center border border-white bg-white px-4 py-3 text-sm font-semibold text-black transition-colors hover:bg-black hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
            >
              Se connecter avec Discord
            </a>
            {message && <a href="/api/auth/discord/diagnostic" className="mt-4 block text-center text-xs text-white/60 underline">Diagnostic de la connexion (sans secret)</a>}
          </>
        )}
      </section>
    </main>
  );
}
