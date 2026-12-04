// LE FISC — équilibre de l'économie (décision OWNER 77). Lecture du grand livre
// (economy_ledger, append-only) : les virements entre membres s'annulent, la somme
// des mouvements sur 7 jours est donc la création nette de PND. Régulateur facultatif :
// au-delà du seuil, les gains de /daily et /work baissent (jamais sous le plancher)
// et reviennent à 100 % quand la croissance retombe. Alerte au staff une fois par jour.
import { db } from "../database.js";

export const DAY = 86_400_000;
export const WINDOW_DAYS = 7;
// En dessous, l'économie démarre : un pourcentage n'a pas de sens (ni frein ni alerte).
export const MIN_BASE = 10_000;
export const REGULATOR_LIMITS = Object.freeze({ threshold: [5, 200], floor: [10, 100] });
const CACHE_MS = 10 * 60_000;
const cache = new Map();

db.exec(`
  CREATE INDEX IF NOT EXISTS economy_ledger_guild_time_idx ON economy_ledger(guild_id, created_at);
  CREATE TABLE IF NOT EXISTS economy_regulator (
    guild_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0, threshold_pct INTEGER NOT NULL DEFAULT 25,
    floor_pct INTEGER NOT NULL DEFAULT 50, alerted_at INTEGER
  );
`);

export function regulatorConfig(guildId) {
  const row = db.prepare("SELECT * FROM economy_regulator WHERE guild_id=?").get(guildId);
  return { enabled: Boolean(row?.enabled), thresholdPct: Number(row?.threshold_pct ?? 25), floorPct: Number(row?.floor_pct ?? 50), alertedAt: row?.alerted_at == null ? null : Number(row.alerted_at) };
}

function bounded(value, [min, max], label) {
  if (value === undefined || value === null) return undefined;
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${label} : entre ${min} et ${max}.`);
  return value;
}

export function saveRegulatorConfig(guildId, patch = {}) {
  const next = regulatorConfig(guildId);
  if (patch.enabled !== undefined && patch.enabled !== null) next.enabled = Boolean(patch.enabled);
  next.thresholdPct = bounded(patch.thresholdPct, REGULATOR_LIMITS.threshold, "Seuil") ?? next.thresholdPct;
  next.floorPct = bounded(patch.floorPct, REGULATOR_LIMITS.floor, "Plancher") ?? next.floorPct;
  db.prepare(`INSERT INTO economy_regulator(guild_id,enabled,threshold_pct,floor_pct,alerted_at) VALUES(?,?,?,?,?)
    ON CONFLICT(guild_id) DO UPDATE SET enabled=excluded.enabled, threshold_pct=excluded.threshold_pct, floor_pct=excluded.floor_pct`)
    .run(guildId, next.enabled ? 1 : 0, next.thresholdPct, next.floorPct, next.alertedAt);
  cache.delete(guildId);
  return next;
}

/** Facteur pur : 1 sous le seuil, puis -1 point par point de croissance au-delà, borné au plancher. */
export function factorFor(growthPct, { thresholdPct, floorPct }) {
  if (Number.isNaN(growthPct) || growthPct <= thresholdPct) return 1;
  return Math.max(floorPct / 100, 1 - (growthPct - thresholdPct) / 100);
}

/** Santé de l'économie d'un serveur sur les 7 derniers jours. */
export function economyHealth(guildId, now = Date.now()) {
  const supply = Number(db.prepare("SELECT COALESCE(SUM(balance + bank),0) AS s FROM wallets WHERE guild_id=?").get(guildId).s);
  const since = now - WINDOW_DAYS * DAY;
  const net = Number(db.prepare("SELECT COALESCE(SUM(delta),0) AS s FROM economy_ledger WHERE guild_id=? AND created_at>=?").get(guildId, since).s);
  const flows = db.prepare(`SELECT reason, SUM(delta) AS net FROM economy_ledger WHERE guild_id=? AND created_at>=? GROUP BY reason HAVING SUM(delta) != 0`).all(guildId, since)
    .map((row) => ({ reason: String(row.reason), net: Number(row.net) }));
  const before = supply - net;
  const growthPct = before > 0 ? (net / before) * 100 : (net > 0 ? Infinity : 0);
  const config = regulatorConfig(guildId);
  const meaningful = before >= MIN_BASE;
  return {
    supply, net, growthPct, config, meaningful,
    factor: config.enabled && meaningful ? factorFor(growthPct, config) : 1,
    sources: flows.filter((flow) => flow.net > 0).sort((a, b) => b.net - a.net).slice(0, 5),
    sinks: flows.filter((flow) => flow.net < 0).sort((a, b) => a.net - b.net).slice(0, 5),
  };
}

/** Gain régulé (daily, work). Calcul mis en cache 10 min par serveur ; jamais moins de 1 PND. */
export function regulatedReward(guildId, amount, now = Date.now()) {
  if (!regulatorConfig(guildId).enabled) return amount;
  let entry = cache.get(guildId);
  if (!entry || now - entry.at > CACHE_MS) { entry = { at: now, factor: economyHealth(guildId, now).factor }; cache.set(guildId, entry); }
  return Math.max(1, Math.round(amount * entry.factor));
}

/** Serveurs à alerter : croissance au-dessus du seuil, au plus une alerte par 24 h. */
export function takeInflationAlerts(guildIds, now = Date.now()) {
  const alerts = [];
  for (const guildId of guildIds) {
    const health = economyHealth(guildId, now);
    const { thresholdPct, alertedAt } = health.config;
    if (!health.meaningful || !(health.growthPct > thresholdPct) || health.net <= 0) continue;
    if (alertedAt !== null && now - alertedAt < DAY) continue;
    db.prepare(`INSERT INTO economy_regulator(guild_id,alerted_at) VALUES(?,?) ON CONFLICT(guild_id) DO UPDATE SET alerted_at=excluded.alerted_at`).run(guildId, now);
    alerts.push({ guildId, ...health });
  }
  return alerts;
}

export function _resetRegulatorCache() { cache.clear(); }
