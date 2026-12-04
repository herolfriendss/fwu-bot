// FWU — base centrale partagée par les 5 bots (PostgreSQL sur le serveur distant).
//
// Quotas, sanctions, exemptions, whitelist de bots, configuration et journaux
// vivent ici : les 5 processus voient exactement les mêmes compteurs.
// L'économie et les autres modules historiques restent dans le SQLite local.
//
// Connexion : SHARED_DATABASE_URL (postgres://user:motdepasse@hote:5432/base).
// Aucun identifiant n'est écrit dans le code. Le pool se reconnecte tout seul ;
// tant que la base est injoignable, `sharedDbAvailable()` vaut false et les
// commandes de modération soumises à quota sont refusées (fail closed).
import pg from "pg";

const { Pool } = pg;

export class SharedDbUnavailableError extends Error {
  constructor(message = "Base centrale injoignable.") {
    super(message);
    this.name = "SharedDbUnavailableError";
    this.code = "SHARED_DB_UNAVAILABLE";
  }
}

// Codes réseau / serveur qui signifient « base injoignable », pas « requête fausse ».
const CONNECTION_ERROR_CODES = new Set([
  "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EHOSTUNREACH", "ENETUNREACH", "EPIPE", "EAI_AGAIN",
  "57P01", "57P02", "57P03", // admin_shutdown, crash_shutdown, cannot_connect_now
  "08000", "08003", "08006", "08001", "08004", // connection_exception family
  "53300", // too_many_connections
]);

export function isConnectionError(error) {
  if (!error) return false;
  if (error instanceof SharedDbUnavailableError) return true;
  if (CONNECTION_ERROR_CODES.has(error.code)) return true;
  const message = String(error.message ?? "");
  return /Connection terminated|timeout exceeded when trying to connect|connect ECONNREFUSED|Client has encountered a connection error/i.test(message);
}

let pool = null;
let initialized = false; // a central database was configured in this process (kept after close)
let available = false;
let lastError = null;
let reconnectTimer = null;
let reconnectDelayMs = 1_000;
const listeners = new Set();

export function sharedDbErrorLabel(error) {
  if (!error) return "inconnu";
  const code = typeof error.code === "string" ? error.code.trim() : "";
  // Driver messages may contain connection details. Keep only a bounded error code.
  return /^[A-Z0-9_]{1,32}$/.test(code) ? code : "SHARED_DB_ERROR";
}

/**
 * Describe the configured TLS policy without exposing connection-string data.
 * An empty value is inconclusive: connection-string options may still enable TLS.
 */
export function sharedDbTlsMode(env = process.env) {
  const mode = String(env.SHARED_DATABASE_SSL ?? "").trim().toLowerCase();
  if (!mode) return "connection-string-or-default";
  if (mode === "require") return "verified";
  if (mode === "no-verify") return "verification-disabled";
  return "invalid";
}

function setAvailable(value, error = null) {
  const changed = available !== value;
  available = value;
  lastError = value ? null : sharedDbErrorLabel(error);
  if (changed) for (const listener of listeners) { try { listener(value); } catch { /* listener errors never break the DB layer */ } }
}

/** Called with true/false when the central database becomes (un)available. */
export function onSharedDbAvailability(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const SHARED_DB_PROFILES = new Set(["fwu", "guard", "fdpdlavoc", "suckme", "fisc", "investplus", "social", "event", "dispatch", "arcade", "authority"]);

/** Return the other profile variable that reuses the exact same connection string. */
function findProfileCredentialConflict(profile, connectionString, env) {
  const otherProfile = [...SHARED_DB_PROFILES].find((candidate) => {
    if (candidate === profile) return false;
    return String(env[`SHARED_DATABASE_URL_${candidate.toUpperCase()}`] ?? "").trim() === connectionString;
  });
  if (otherProfile) return `SHARED_DATABASE_URL_${otherProfile.toUpperCase()}`;
  if (profile !== "fwu" && String(env.SHARED_DATABASE_URL ?? "").trim() === connectionString) {
    return "SHARED_DATABASE_URL";
  }
  return null;
}

/**
 * Resolve the least-privileged configured connection for this process.
 * Specialised profiles always require their own PostgreSQL credential.
 * The legacy shared URL is accepted only by FWU PRIME during its migration.
 */
export function resolveSharedDatabaseConfig(env = process.env) {
  const profile = String(env.PND_BOT_PROFILE ?? "fwu").trim().toLowerCase() || "fwu";
  if (!SHARED_DB_PROFILES.has(profile)) {
    return { profile, connectionString: "", credentialScope: "invalid-profile", envName: null };
  }

  const profileEnv = `SHARED_DATABASE_URL_${profile.toUpperCase()}`;
  const profileUrl = String(env[profileEnv] ?? "").trim();
  if (profileUrl) {
    const conflictWith = findProfileCredentialConflict(profile, profileUrl, env);
    if (conflictWith) {
      return { profile, connectionString: "", credentialScope: "duplicate-profile", envName: profileEnv, conflictWith };
    }
    return { profile, connectionString: profileUrl, credentialScope: "profile", envName: profileEnv };
  }

  // A specialised process must never fall back to PRIME's shared credential.
  if (profile !== "fwu") {
    return { profile, connectionString: "", credentialScope: "missing-profile", envName: profileEnv };
  }

  const legacyUrl = String(env.SHARED_DATABASE_URL ?? "").trim();
  if (legacyUrl) {
    const conflictWith = findProfileCredentialConflict(profile, legacyUrl, env);
    if (conflictWith) {
      return { profile, connectionString: "", credentialScope: "duplicate-profile", envName: "SHARED_DATABASE_URL", conflictWith };
    }
    return {
      profile,
      connectionString: legacyUrl,
      credentialScope: "legacy-primary",
      envName: "SHARED_DATABASE_URL",
    };
  }

  return {
    profile,
    connectionString: "",
    credentialScope: "missing",
    envName: profile === "fwu" ? "SHARED_DATABASE_URL" : profileEnv,
  };
}

export function sharedDbConfigured(env = process.env) {
  return Boolean(resolveSharedDatabaseConfig(env).connectionString);
}

export function sharedDbAvailable() {
  return available;
}

/** True once initSharedDb() was called with a URL: logs are then worth buffering during outages. */
export function sharedDbInitialized() {
  return initialized;
}

/**
 * Non-secret connection diagnostics. Never expose the URL, username or password:
 * only the selected profile, credential source and the variable to migrate to.
 */
export function sharedDbStatus(env = process.env) {
  const resolved = resolveSharedDatabaseConfig(env);
  return {
    configured: Boolean(resolved.connectionString),
    available,
    lastError,
    profile: resolved.profile,
    credentialScope: resolved.credentialScope,
    credentialEnv: resolved.envName,
    credentialConflictWith: resolved.conflictWith ?? null,
    recommendedEnv: "SHARED_DATABASE_URL_" + String(resolved.profile).toUpperCase(),
    strictProfileUrlsRequired: resolved.profile !== "fwu" && SHARED_DB_PROFILES.has(resolved.profile),
    tlsMode: sharedDbTlsMode(env),
  };
}

/** Resolve TLS options and fail closed on an unrecognised or unapproved insecure mode. */
export function sharedDbTlsConfig(env = process.env) {
  const mode = String(env.SHARED_DATABASE_SSL ?? "").trim().toLowerCase();
  if (!mode) return null;
  if (mode === "require") return { rejectUnauthorized: true };
  if (mode === "no-verify") {
    if (String(env.FWU_ALLOW_INSECURE_DATABASE_TLS ?? "").trim() !== "1") {
      throw new Error("SHARED_DATABASE_SSL=no-verify exige FWU_ALLOW_INSECURE_DATABASE_TLS=1.");
    }
    return { rejectUnauthorized: false };
  }
  throw new Error("SHARED_DATABASE_SSL invalide : utiliser require ou no-verify explicitement.");
}

function buildPoolConfig(env) {
  const database = resolveSharedDatabaseConfig(env);
  const tlsConfig = sharedDbTlsConfig(env);
  const connectionString = database.connectionString;
  if (!connectionString) {
    const variable = database.envName ?? "SHARED_DATABASE_URL";
    const detail = database.credentialScope === "missing-profile"
      ? `${variable} est obligatoire pour le profil ${database.profile} : aucun fallback vers SHARED_DATABASE_URL n'est autorisé.`
      : database.credentialScope === "duplicate-profile"
        ? `${variable} réutilise le même credential que ${database.conflictWith} ; chaque profil doit utiliser une URL PostgreSQL distincte.`
        : `${variable} n'est pas configurée pour le profil ${database.profile}.`;
    throw new SharedDbUnavailableError(detail);
  }
  const schema = String(env.SHARED_DATABASE_SCHEMA ?? "").trim();
  if (schema && !/^[a-z_][a-z0-9_]{0,62}$/.test(schema)) throw new Error("SHARED_DATABASE_SCHEMA invalide.");
  return {
    connectionString,
    max: Math.min(20, Math.max(2, Number(env.SHARED_DATABASE_POOL_MAX) || 5)),
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 10_000,
    query_timeout: 12_000,
    application_name: `fwu-${database.profile.slice(0, 20)}`,
    ...(tlsConfig ? { ssl: tlsConfig } : {}),
    ...(schema ? { options: `-c search_path=${schema}` } : {}),
  };
}

function scheduleReconnect() {
  if (reconnectTimer || !pool) return;
  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null;
    try {
      await pool.query("SELECT 1");
      reconnectDelayMs = 1_000;
      setAvailable(true);
    } catch (error) {
      setAvailable(false, error);
      reconnectDelayMs = Math.min(60_000, reconnectDelayMs * 2);
      scheduleReconnect();
    }
  }, reconnectDelayMs);
  reconnectTimer.unref?.();
}

/** Open the pool (idempotent). Never throws on a network error: it retries in the background. */
export async function initSharedDb(env = process.env) {
  if (pool) return pool;
  let config;
  try {
    config = buildPoolConfig(env);
  } catch (error) {
    // A bad TLS policy disables PostgreSQL features without crashing the Discord bot.
    initialized = false;
    setAvailable(false, error);
    return null;
  }
  pool = new Pool(config);
  initialized = true;
  // An idle client losing its socket must not crash the process.
  pool.on("error", (error) => {
    setAvailable(false, error);
    scheduleReconnect();
  });
  try {
    await pool.query("SELECT 1");
    setAvailable(true);
  } catch (error) {
    setAvailable(false, error);
    scheduleReconnect();
  }
  return pool;
}

export async function closeSharedDb() {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  const current = pool;
  pool = null;
  setAvailable(false);
  if (current) await current.end().catch(() => {});
}

function wrapError(error) {
  if (isConnectionError(error)) {
    setAvailable(false, error);
    scheduleReconnect();
    return new SharedDbUnavailableError();
  }
  return error;
}

/** One query. Connection failures become SharedDbUnavailableError. */
export async function sharedQuery(text, params = []) {
  if (!pool) throw new SharedDbUnavailableError("Base centrale non initialisée.");
  try {
    const result = await pool.query(text, params);
    if (!available) setAvailable(true);
    return result;
  } catch (error) {
    throw wrapError(error);
  }
}

/** Run fn(client) inside BEGIN/COMMIT; ROLLBACK on any error. */
export async function sharedTransaction(fn) {
  if (!pool) throw new SharedDbUnavailableError("Base centrale non initialisée.");
  let client;
  try {
    client = await pool.connect();
  } catch (error) {
    throw wrapError(error);
  }
  let broken = false;
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    if (!available) setAvailable(true);
    return result;
  } catch (error) {
    broken = isConnectionError(error);
    await client.query("ROLLBACK").catch(() => { broken = true; });
    throw wrapError(error);
  } finally {
    client.release(broken ? true : undefined);
  }
}
