// Console (mission 10, B-25) : résumé des quotas d'un serveur pour l'écran du propriétaire.
// Uniquement des comptes et une date de fin de gel : aucun identifiant de membre ou de rôle,
// aucun nom, aucune raison. Envoyé dans le rapport de statut authentifié du bot principal,
// recalculé au plus toutes les 5 minutes par serveur, et absent si la base partagée est éteinte.
import { sharedDbConfigured, sharedDbInitialized, sharedQuery } from "./db.js";

export const QUOTA_SUMMARY_TTL_MS = 5 * 60_000;
const MAX_COUNT = 1_000_000;

const count = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.trunc(n), MAX_COUNT) : 0;
};

/** Pur : ligne SQL → résumé borné (entiers ≥ 0, date ISO ou null). */
export function toQuotaSummary(row) {
  const until = row?.frozen_until ? new Date(row.frozen_until) : null;
  return {
    mappedRoles: count(row?.mapped_roles),
    rules: count(row?.rules),
    exemptions: count(row?.exemptions),
    actions24h: count(row?.actions_24h),
    refunded24h: count(row?.refunded_24h),
    staff24h: count(row?.staff_24h),
    frozenUntil: until && !Number.isNaN(until.getTime()) ? until.toISOString() : null,
  };
}

export const QUOTA_SUMMARY_SQL = `SELECT
  (SELECT count(*) FROM role_tiers WHERE guild_id = $1) AS mapped_roles,
  (SELECT count(*) FROM quotas WHERE guild_id = $1) AS rules,
  (SELECT count(*) FROM quota_exemptions WHERE guild_id = $1) AS exemptions,
  (SELECT count(*) FILTER (WHERE NOT refunded) FROM quota_usage WHERE guild_id = $1 AND used_at > now() - interval '24 hours') AS actions_24h,
  (SELECT count(*) FILTER (WHERE refunded) FROM quota_usage WHERE guild_id = $1 AND used_at > now() - interval '24 hours') AS refunded_24h,
  (SELECT count(DISTINCT user_id) FROM quota_usage WHERE guild_id = $1 AND used_at > now() - interval '24 hours' AND NOT refunded) AS staff_24h,
  (SELECT max(until) FROM staff_freeze WHERE guild_id = $1 AND until > now()) AS frozen_until`;

const caches = { quotas: new Map(), sanctions: new Map() };

/** Requête bornée et mise en cache ; null si la base partagée n'est pas disponible ou en erreur. */
async function cachedSummary(kind, sql, convert, guildId, { now = Date.now(), query = sharedQuery, env = process.env, timeoutMs = 3_000, ready = () => sharedDbConfigured(env) && sharedDbInitialized() } = {}) {
  if (!/^\d{5,25}$/.test(String(guildId ?? "")) || !ready()) return null;
  const cache = caches[kind];
  const hit = cache.get(guildId);
  if (hit && now - hit.at < QUOTA_SUMMARY_TTL_MS) return hit.value;
  try {
    // Le rapport de statut ne doit jamais attendre la base : abandon après timeoutMs.
    let timer;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("console_summary_timeout")), timeoutMs); timer.unref?.(); });
    const { rows } = await Promise.race([query(sql, [guildId]), timeout]).finally(() => clearTimeout(timer));
    const value = convert(rows?.[0]);
    cache.set(guildId, { at: now, value });
    return value;
  } catch {
    // Dernière valeur connue plutôt que rien : la console indique son âge par celui du rapport.
    return hit?.value ?? null;
  }
}

/** Résumé des quotas d'un serveur (voir toQuotaSummary). */
export function quotaSummary(guildId, options = {}) {
  return cachedSummary("quotas", QUOTA_SUMMARY_SQL, toQuotaSummary, guildId, options);
}

// Console, deuxième écran : sanctions. Comptes par action sur 7 jours et total sur 24 h ;
// jamais de cible, de modérateur, de raison ni de libellé libre.
export const SANCTION_ACTIONS = Object.freeze(["warn", "tempmute", "unmute", "kick", "ban", "unban", "blacklist"]);
export const SANCTION_SUMMARY_SQL = `SELECT
  count(*) FILTER (WHERE created_at > now() - interval '24 hours') AS total_24h,
  count(*) AS total_7d,
  ${SANCTION_ACTIONS.map((action) => `count(*) FILTER (WHERE action = '${action}') AS ${action}_7d`).join(",\n  ")}
  FROM sanctions WHERE guild_id = $1 AND created_at > now() - interval '7 days'`;

/** Pur : ligne SQL → résumé borné des sanctions. */
export function toSanctionSummary(row) {
  return {
    total24h: count(row?.total_24h),
    total7d: count(row?.total_7d),
    byAction7d: Object.fromEntries(SANCTION_ACTIONS.map((action) => [action, count(row?.[`${action}_7d`])])),
  };
}

export function sanctionSummary(guildId, options = {}) {
  return cachedSummary("sanctions", SANCTION_SUMMARY_SQL, toSanctionSummary, guildId, options);
}

export function resetQuotaSummaryCacheForTests() { for (const cache of Object.values(caches)) cache.clear(); }

/**
 * Compatibilité de déploiement : un site pas encore à jour refuse (HTTP 400) un rapport qui
 * contient `quotas` (schéma strict). Le bot renvoie alors aussitôt le rapport sans quotas et
 * n'en remet plus pendant `retryMs`, pour ne jamais paraître hors ligne à cause de la console.
 */
export function createQuotaReportGate({ retryMs = 60 * 60_000 } = {}) {
  let pausedUntil = 0;
  return {
    include(now = Date.now()) { return now >= pausedUntil; },
    /** true = renvoyer tout de suite le même rapport sans quotas. */
    rejected(status, included, now = Date.now()) {
      if (status !== 400 || !included) return false;
      pausedUntil = now + retryMs;
      return true;
    },
  };
}
