// Diagnostic public de la connexion Discord du site : uniquement des états (configuré ou non,
// adresse de retour cohérente, application trouvée, identifiants acceptés par Discord).
// Aucun secret ni identifiant de membre n'est renvoyé. Les appels Discord sont mis en cache
// 5 minutes pour tout le processus : l'hôte annoncé par le client ne peut pas les relancer.
import { createHash } from "node:crypto";
import { safeOAuthDetail } from "./oauth-errors";

export type OAuthCheck = { label: string; ok: boolean; detail: string };
let remoteCache: { at: number; fingerprint: string; checks: OAuthCheck[] } | null = null;
const remoteInflight = new Map<string, Promise<OAuthCheck[]>>();
const TTL_MS = 5 * 60_000;

/** Hôte réellement demandé. N'accepte pas X-Forwarded-Host : le client peut le forger. */
export function diagnosticRequestHost(requestUrl: string, hostHeader: string | null): string | null {
  let host: string | null;
  try { host = new URL(requestUrl).host; } catch { host = null; }
  if (!host || /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)) host = hostHeader?.split(",")[0]?.trim() || null;
  if (!host || !/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return null;
  return host.toLowerCase();
}

export function resetOAuthDiagnosticCache() {
  remoteCache = null;
  remoteInflight.clear();
}
export const CALLBACK_PATH = "/api/auth/discord/callback";

/** Pur : contrôle de l'adresse de retour par rapport à l'hôte réellement servi. */
export function checkRedirectUri(raw: string | undefined, host: string | null): OAuthCheck {
  const label = "Adresse de retour (DISCORD_OAUTH_REDIRECT_URI)";
  if (!raw) return { label, ok: false, detail: "absente sur Render" };
  let url: URL;
  try { url = new URL(raw); } catch { return { label, ok: false, detail: "adresse invalide" }; }
  const expected = host ? `https://${host}${CALLBACK_PATH}` : null;
  if (url.protocol !== "https:") return { label, ok: false, detail: `doit commencer par https:// (attendu : ${expected ?? `https://<site>${CALLBACK_PATH}`})` };
  if (url.pathname !== CALLBACK_PATH || url.search || url.hash) return { label, ok: false, detail: `chemin incorrect : ${url.pathname} (attendu : ${CALLBACK_PATH})` };
  if (host && url.host !== host) return { label, ok: false, detail: `pointe vers ${url.host}, mais le site est servi sur ${host} (attendu : ${expected})` };
  return { label, ok: true, detail: `${url.origin}${url.pathname} — elle doit figurer telle quelle dans le portail développeur, onglet OAuth2 › Redirects` };
}

async function checkApplication(clientId: string): Promise<OAuthCheck> {
  const label = "Application Discord (DISCORD_CLIENT_ID)";
  try {
    const response = await fetch(`https://discord.com/api/v10/applications/${clientId}/rpc`, { signal: AbortSignal.timeout(8_000) });
    if (response.status === 404) return { label, ok: false, detail: "aucune application Discord avec cet identifiant (ID copié depuis une autre application ou supprimée)" };
    if (!response.ok) return { label, ok: false, detail: `réponse Discord HTTP ${response.status}` };
    const app = await response.json() as { name?: unknown };
    const name = typeof app.name === "string" ? app.name.slice(0, 60) : "sans nom";
    return { label, ok: true, detail: `application « ${name} » — vérifie que c'est bien celle prévue pour le site (pas une application en quarantaine)` };
  } catch {
    return { label, ok: false, detail: "Discord injoignable depuis le serveur" };
  }
}

async function checkCredentials(clientId: string, clientSecret: string): Promise<OAuthCheck> {
  const label = "Identifiants OAuth (DISCORD_CLIENT_ID + DISCORD_CLIENT_SECRET)";
  try {
    const response = await fetch("https://discord.com/api/v10/oauth2/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams({ grant_type: "client_credentials", scope: "identify" }),
      signal: AbortSignal.timeout(8_000),
    });
    if (response.ok) return { label, ok: true, detail: "acceptés par Discord" };
    const body = await response.json().catch(() => ({})) as { error?: unknown };
    const code = response.status === 429 ? "rate_limited" : safeOAuthDetail(body.error);
    if (code === "invalid_client") return { label, ok: false, detail: "refusés (invalid_client) : le secret ne correspond pas à cette application. Régénère-le (OAuth2 › Reset Secret) sur la même application et mets-le dans DISCORD_CLIENT_SECRET sur Render" };
    return { label, ok: false, detail: `refusés par Discord${code ? ` (${code})` : ` (HTTP ${response.status})`}` };
  } catch {
    return { label, ok: false, detail: "Discord injoignable depuis le serveur" };
  }
}

function credentialFingerprint(clientId: string, clientSecret: string) {
  return createHash("sha256").update(`${clientId}\n${clientSecret}`).digest("hex").slice(0, 16);
}

async function loadRemoteChecks(clientId: string, clientSecret: string): Promise<OAuthCheck[]> {
  const idOk = /^\d{17,20}$/.test(clientId);
  const checks: OAuthCheck[] = [];
  if (idOk) checks.push(await checkApplication(clientId));
  if (idOk && clientSecret) checks.push(await checkCredentials(clientId, clientSecret));
  return checks;
}

async function cachedRemoteChecks(clientId: string, clientSecret: string, now: number): Promise<OAuthCheck[]> {
  const idOk = /^\d{17,20}$/.test(clientId);
  if (!idOk && !clientSecret) return [];
  const fingerprint = credentialFingerprint(clientId, clientSecret);
  if (remoteCache && remoteCache.fingerprint === fingerprint && now - remoteCache.at < TTL_MS) return remoteCache.checks;
  const pending = remoteInflight.get(fingerprint);
  if (pending) return pending;
  const job = loadRemoteChecks(clientId, clientSecret).then((checks) => {
    if (checks.every((check) => check.ok)) remoteCache = { at: now, fingerprint, checks };
    return checks;
  });
  remoteInflight.set(fingerprint, job);
  try {
    return await job;
  } finally {
    remoteInflight.delete(fingerprint);
  }
}

export async function runOAuthDiagnostic(host: string | null, env: Record<string, string | undefined> = process.env, now = Date.now()): Promise<OAuthCheck[]> {
  const clientId = env["DISCORD_CLIENT_ID"]?.trim() ?? "";
  const clientSecret = env["DISCORD_CLIENT_SECRET"]?.trim() ?? "";
  const owner = env["PND_OWNER_DISCORD_ID"]?.trim() ?? "";
  const sessionSecret = env["SESSION_SECRET"] ?? "";
  const idOk = /^\d{17,20}$/.test(clientId);
  const checks: OAuthCheck[] = [
    { label: "DISCORD_CLIENT_ID", ok: idOk, detail: idOk ? "présent" : clientId ? "format invalide (un identifiant Discord est un nombre de 17 à 20 chiffres)" : "absent sur Render" },
    { label: "DISCORD_CLIENT_SECRET", ok: Boolean(clientSecret), detail: clientSecret ? "présent" : "absent sur Render" },
    checkRedirectUri(env["DISCORD_OAUTH_REDIRECT_URI"]?.trim(), host),
    { label: "Compte OWNER (PND_OWNER_DISCORD_ID)", ok: /^\d{5,25}$/.test(owner), detail: /^\d{5,25}$/.test(owner) ? "configuré" : "absent ou invalide sur Render" },
    { label: "SESSION_SECRET", ok: sessionSecret.length >= 32, detail: sessionSecret.length >= 32 ? "présent" : "absent ou trop court (32 caractères minimum)" },
    ...await cachedRemoteChecks(clientId, clientSecret, now),
  ];
  return checks;
}

/** Pur : texte lisible du diagnostic. */
export function formatOAuthDiagnostic(checks: OAuthCheck[]): string {
  const ok = checks.every((check) => check.ok);
  return [
    ok ? "Connexion Discord : configuration correcte côté serveur." : "Connexion Discord : problème détecté.",
    "",
    ...checks.map((check) => `${check.ok ? "OK " : "KO "} ${check.label} : ${check.detail}`),
    "",
    "Aucun secret n'est affiché ici. Un contrôle Discord réussi est gardé 5 minutes ; un échec est revérifié tout de suite.",
  ].join("\n");
}
