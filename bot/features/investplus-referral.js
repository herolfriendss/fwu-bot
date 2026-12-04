// Invest + — parrainage (décision OWNER du 04/12). Données et règles, sans Discord.
//
// Chaque membre a un code personnel. Un nouveau membre (jamais abonné, compte Discord
// d'au moins 30 jours) le saisit une fois ; le parrain est récompensé quand le filleul
// a gardé un abonnement actif pendant le délai réglé (7 jours par défaut) : PND et/ou
// jours ajoutés à sa propre formule active. Plafond par parrain, parrain définitif,
// pas d'auto-parrainage. Désactivé tant que l'administration ne l'active pas.
import { randomInt } from "node:crypto";
import { db, transaction } from "../database.js";
import { grantPnd } from "../economy.js";
import { DAY, addHistory, subscriptionOf } from "./investplus.js";

export const REFERRAL_LIMITS = Object.freeze({ rewardPnd: [0, 100_000], bonusDays: [0, 90], minDays: [1, 90], cap: [1, 1000] });
export const MIN_ACCOUNT_AGE_DAYS = 30;
export const PENDING_EXPIRES_DAYS = 90;
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sans 0/O, 1/I/L
const CODE_LENGTH = 6;

db.exec(`
  CREATE TABLE IF NOT EXISTS investplus_referral_config (
    guild_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0, reward_pnd INTEGER NOT NULL DEFAULT 500,
    bonus_days INTEGER NOT NULL DEFAULT 7, min_days INTEGER NOT NULL DEFAULT 7, cap INTEGER NOT NULL DEFAULT 20
  );
  CREATE TABLE IF NOT EXISTS investplus_referral_codes (
    guild_id TEXT NOT NULL, user_id TEXT NOT NULL, code TEXT NOT NULL, created_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS investplus_referral_codes_code ON investplus_referral_codes(guild_id, code);
  CREATE TABLE IF NOT EXISTS investplus_referrals (
    guild_id TEXT NOT NULL, referee_id TEXT NOT NULL, referrer_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
    reason TEXT, reward_pnd INTEGER NOT NULL DEFAULT 0, bonus_days INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, decided_at INTEGER, PRIMARY KEY (guild_id, referee_id)
  );
  CREATE INDEX IF NOT EXISTS investplus_referrals_referrer ON investplus_referrals(guild_id, referrer_id, status);
  CREATE INDEX IF NOT EXISTS investplus_referrals_pending ON investplus_referrals(status, created_at);
`);

export function referralConfig(guildId) {
  const row = db.prepare("SELECT * FROM investplus_referral_config WHERE guild_id=?").get(guildId);
  return {
    enabled: Boolean(row?.enabled),
    rewardPnd: Number(row?.reward_pnd ?? 500),
    bonusDays: Number(row?.bonus_days ?? 7),
    minDays: Number(row?.min_days ?? 7),
    cap: Number(row?.cap ?? 20),
  };
}

function bounded(value, [min, max], label) {
  if (value === undefined || value === null) return undefined;
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${label} : entre ${min} et ${max}.`);
  return value;
}

export function saveReferralConfig(guildId, patch = {}) {
  const next = { ...referralConfig(guildId) };
  if (patch.enabled !== undefined && patch.enabled !== null) next.enabled = Boolean(patch.enabled);
  next.rewardPnd = bounded(patch.rewardPnd, REFERRAL_LIMITS.rewardPnd, "Récompense PND") ?? next.rewardPnd;
  next.bonusDays = bounded(patch.bonusDays, REFERRAL_LIMITS.bonusDays, "Jours bonus") ?? next.bonusDays;
  next.minDays = bounded(patch.minDays, REFERRAL_LIMITS.minDays, "Délai") ?? next.minDays;
  next.cap = bounded(patch.cap, REFERRAL_LIMITS.cap, "Plafond") ?? next.cap;
  if (next.rewardPnd === 0 && next.bonusDays === 0) throw new Error("Choisis au moins une récompense : PND ou jours bonus.");
  db.prepare(`INSERT INTO investplus_referral_config(guild_id,enabled,reward_pnd,bonus_days,min_days,cap) VALUES(?,?,?,?,?,?)
    ON CONFLICT(guild_id) DO UPDATE SET enabled=excluded.enabled, reward_pnd=excluded.reward_pnd, bonus_days=excluded.bonus_days,
    min_days=excluded.min_days, cap=excluded.cap`)
    .run(guildId, next.enabled ? 1 : 0, next.rewardPnd, next.bonusDays, next.minDays, next.cap);
  return next;
}

export function normalizeCode(raw) {
  return String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
}

/** Code personnel du membre, créé à la première demande. */
export function referralCodeOf(guildId, userId, now = Date.now(), pick = randomInt) {
  const existing = db.prepare("SELECT code FROM investplus_referral_codes WHERE guild_id=? AND user_id=?").get(guildId, userId);
  if (existing) return existing.code;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[pick(CODE_ALPHABET.length)]).join("");
    const taken = db.prepare("SELECT 1 FROM investplus_referral_codes WHERE guild_id=? AND code=?").get(guildId, code);
    if (taken) continue;
    db.prepare("INSERT INTO investplus_referral_codes(guild_id,user_id,code,created_at) VALUES(?,?,?,?)").run(guildId, userId, code, now);
    return code;
  }
  throw new Error("Impossible de créer un code pour le moment, réessaie.");
}

export function referrerByCode(guildId, code) {
  const row = db.prepare("SELECT user_id FROM investplus_referral_codes WHERE guild_id=? AND code=?").get(guildId, normalizeCode(code));
  return row?.user_id ?? null;
}

export function referralOf(guildId, refereeId) {
  const row = db.prepare("SELECT * FROM investplus_referrals WHERE guild_id=? AND referee_id=?").get(guildId, refereeId);
  return row ? { referrerId: row.referrer_id, status: row.status, reason: row.reason, createdAt: Number(row.created_at) } : null;
}

const countBy = (guildId, referrerId, statuses) => Number(db.prepare(
  `SELECT COUNT(*) AS n FROM investplus_referrals WHERE guild_id=? AND referrer_id=? AND status IN (${statuses.map(() => "?").join(",")})`,
).get(guildId, referrerId, ...statuses).n);

function everSubscribed(guildId, userId) {
  if (subscriptionOf(guildId, userId)) return true;
  return Boolean(db.prepare("SELECT 1 FROM investplus_history WHERE guild_id=? AND user_id=? LIMIT 1").get(guildId, userId));
}

/** Le filleul saisit un code. Toutes les règles anti-abus sont vérifiées ici. */
export function useReferralCode({ guildId, refereeId, code, accountCreatedAt, now = Date.now() }) {
  const config = referralConfig(guildId);
  if (!config.enabled) throw new Error("Le parrainage n'est pas activé sur ce serveur.");
  const referrerId = referrerByCode(guildId, code);
  if (!referrerId) throw new Error("Code de parrainage inconnu.");
  if (referrerId === refereeId) throw new Error("Tu ne peux pas utiliser ton propre code.");
  return transaction(() => {
    if (referralOf(guildId, refereeId)) throw new Error("Tu as déjà un parrain : il ne peut pas être changé.");
    if (everSubscribed(guildId, refereeId)) throw new Error("Le parrainage est réservé aux membres qui n'ont jamais été abonnés.");
    if (!Number.isFinite(accountCreatedAt) || now - accountCreatedAt < MIN_ACCOUNT_AGE_DAYS * DAY) throw new Error(`Ton compte Discord doit avoir au moins ${MIN_ACCOUNT_AGE_DAYS} jours.`);
    if (referralOf(guildId, referrerId)?.referrerId === refereeId) throw new Error("Vous ne pouvez pas vous parrainer mutuellement.");
    if (countBy(guildId, referrerId, ["pending", "rewarded"]) >= config.cap) throw new Error("Ce parrain a atteint son plafond de filleuls.");
    db.prepare("INSERT INTO investplus_referrals(guild_id,referee_id,referrer_id,status,created_at) VALUES(?,?,?,?,?)")
      .run(guildId, refereeId, referrerId, "pending", now);
    return { referrerId, config };
  });
}

export function referralStats(guildId, referrerId) {
  const row = db.prepare(`SELECT
      SUM(status='pending') AS pending, SUM(status='rewarded') AS rewarded, SUM(status='void') AS voided,
      COALESCE(SUM(CASE WHEN status='rewarded' THEN reward_pnd END),0) AS pnd, COALESCE(SUM(CASE WHEN status='rewarded' THEN bonus_days END),0) AS days
    FROM investplus_referrals WHERE guild_id=? AND referrer_id=?`).get(guildId, referrerId);
  return { pending: Number(row?.pending ?? 0), rewarded: Number(row?.rewarded ?? 0), voided: Number(row?.voided ?? 0), pnd: Number(row?.pnd ?? 0), days: Number(row?.days ?? 0) };
}

export function guildReferralStats(guildId) {
  const row = db.prepare(`SELECT SUM(status='pending') AS pending, SUM(status='rewarded') AS rewarded, SUM(status='void') AS voided,
      COALESCE(SUM(CASE WHEN status='rewarded' THEN reward_pnd END),0) AS pnd FROM investplus_referrals WHERE guild_id=?`).get(guildId);
  return { pending: Number(row?.pending ?? 0), rewarded: Number(row?.rewarded ?? 0), voided: Number(row?.voided ?? 0), pnd: Number(row?.pnd ?? 0) };
}

function decide(guildId, refereeId, status, reason, rewardPnd, bonusDays, now) {
  db.prepare("UPDATE investplus_referrals SET status=?, reason=?, reward_pnd=?, bonus_days=?, decided_at=? WHERE guild_id=? AND referee_id=? AND status='pending'")
    .run(status, reason, rewardPnd, bonusDays, now, guildId, refereeId);
}

/**
 * Tâche périodique : récompense les parrainages arrivés au délai, annule ceux dont
 * l'abonnement s'est arrêté avant ou qui n'ont jamais abouti (90 jours). Les serveurs
 * où le parrainage est coupé gardent leurs parrainages en attente.
 */
export function processReferrals(now = Date.now()) {
  const results = [];
  for (const row of db.prepare("SELECT * FROM investplus_referrals WHERE status='pending' ORDER BY created_at").all()) {
    const guildId = row.guild_id;
    const config = referralConfig(guildId);
    if (!config.enabled) continue;
    const sub = subscriptionOf(guildId, row.referee_id);
    const base = { guildId, referrerId: row.referrer_id, refereeId: row.referee_id };
    if (!sub) {
      if (now - Number(row.created_at) >= PENDING_EXPIRES_DAYS * DAY) { decide(guildId, row.referee_id, "void", "aucun abonnement", 0, 0, now); results.push({ ...base, outcome: "void", reason: "aucun abonnement" }); }
      continue;
    }
    if (sub.status === "expired" || sub.status === "cancelled") {
      decide(guildId, row.referee_id, "void", "abonnement arrêté avant le délai", 0, 0, now);
      results.push({ ...base, outcome: "void", reason: "abonnement arrêté avant le délai" });
      continue;
    }
    if (sub.status !== "active" || now - sub.startedAt < config.minDays * DAY) continue;
    const outcome = transaction(() => {
      if (countBy(guildId, row.referrer_id, ["rewarded"]) >= config.cap) {
        decide(guildId, row.referee_id, "void", "plafond atteint", 0, 0, now);
        return { ...base, outcome: "void", reason: "plafond atteint" };
      }
      if (config.rewardPnd > 0) grantPnd(guildId, row.referrer_id, config.rewardPnd, "investplus_parrainage");
      let days = 0;
      if (config.bonusDays > 0) {
        const changed = db.prepare("UPDATE investplus_subscriptions SET expires_at=expires_at+?, updated_at=? WHERE guild_id=? AND user_id=? AND status='active' AND expires_at IS NOT NULL")
          .run(config.bonusDays * DAY, now, guildId, row.referrer_id).changes;
        if (changed) days = config.bonusDays;
      }
      decide(guildId, row.referee_id, "rewarded", null, config.rewardPnd, days, now);
      addHistory({ guildId, userId: row.referrer_id, kind: "parrainage", amount: config.rewardPnd, detail: `filleul <@${row.referee_id}>${days ? `, +${days} j` : ""}` }, now);
      return { ...base, outcome: "rewarded", pnd: config.rewardPnd, days };
    });
    results.push(outcome);
  }
  return results;
}
