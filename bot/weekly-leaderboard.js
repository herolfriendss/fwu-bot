// FWU weekly community activity ledger.
// Counters are guild-scoped, UTC-weekly, bounded and contain no message content.
import { db, transaction } from "./database.js";

export const WEEKLY_ACTIVITY_CATEGORIES = Object.freeze(["written", "voice", "events", "contribution"]);
export const WEEKLY_MESSAGE_COOLDOWN_MS = 30_000;
export const WEEKLY_ACTIVITY_DAILY_LIMITS = Object.freeze({
  written: 120,
  voice: 720,
  events: 10,
  contribution: 20,
});

export const WEEKLY_COSMETIC_BADGE_DEFINITIONS = Object.freeze({
  written: Object.freeze({ label: "Plume de la semaine", icon: "✍️" }),
  voice: Object.freeze({ label: "Présence vocale", icon: "🎙️" }),
  events: Object.freeze({ label: "Habitué des événements", icon: "🎟️" }),
  contribution: Object.freeze({ label: "Pilier de la communauté", icon: "🤝" }),
});

const CATEGORY_SET = new Set(WEEKLY_ACTIVITY_CATEGORIES);
const SNOWFLAKE = /^\d{5,25}$/;
const REFERENCE = /^[A-Za-z0-9][A-Za-z0-9:_-]{0,119}$/;
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const RECEIPT_RETENTION_MS = 45 * DAY_MS;
const AGGREGATE_RETENTION_MS = 120 * DAY_MS;
const PRESENCE_GAP_MS = 90_000;
const MIN_VOICE_SESSION_MS = 60_000;

db.exec(
  "CREATE TABLE IF NOT EXISTS community_weekly_activity (" +
  "guild_id TEXT NOT NULL, user_id TEXT NOT NULL, week_key TEXT NOT NULL, " +
  "category TEXT NOT NULL CHECK(category IN ('written','voice','events','contribution')), " +
  "score INTEGER NOT NULL DEFAULT 0 CHECK(score >= 0), updated_at INTEGER NOT NULL, " +
  "PRIMARY KEY(guild_id,user_id,week_key,category));" +
  "CREATE INDEX IF NOT EXISTS community_weekly_activity_rank_idx " +
  "ON community_weekly_activity(guild_id,week_key,category,score DESC,user_id);" +
  "CREATE TABLE IF NOT EXISTS community_weekly_activity_receipts (" +
  "guild_id TEXT NOT NULL, event_key TEXT NOT NULL, user_id TEXT NOT NULL, " +
  "week_key TEXT NOT NULL, day_key TEXT NOT NULL, " +
  "category TEXT NOT NULL CHECK(category IN ('written','voice','events','contribution')), " +
  "units INTEGER NOT NULL CHECK(units > 0), recorded_at INTEGER NOT NULL, " +
  "PRIMARY KEY(guild_id,event_key));" +
  "CREATE INDEX IF NOT EXISTS community_weekly_receipts_member_idx " +
  "ON community_weekly_activity_receipts(guild_id,user_id,category,recorded_at DESC);" +
  "CREATE INDEX IF NOT EXISTS community_weekly_receipts_day_idx " +
  "ON community_weekly_activity_receipts(guild_id,user_id,category,day_key);" +
  "CREATE TABLE IF NOT EXISTS community_weekly_voice_presence (" +
  "guild_id TEXT NOT NULL, user_id TEXT NOT NULL, channel_id TEXT NOT NULL, " +
  "joined_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, " +
  "PRIMARY KEY(guild_id,user_id));" +
  "CREATE TABLE IF NOT EXISTS community_weekly_badges (" +
  "guild_id TEXT NOT NULL, user_id TEXT NOT NULL, week_key TEXT NOT NULL, " +
  "category TEXT NOT NULL CHECK(category IN ('written','voice','events','contribution')), " +
  "rank INTEGER NOT NULL CHECK(rank BETWEEN 1 AND 3), awarded_at INTEGER NOT NULL, " +
  "PRIMARY KEY(guild_id,user_id,week_key,category));" +
  "CREATE INDEX IF NOT EXISTS community_weekly_badges_member_idx " +
  "ON community_weekly_badges(guild_id,user_id,week_key DESC);" +
  "CREATE TABLE IF NOT EXISTS community_weekly_badge_finalizations (" +
  "guild_id TEXT NOT NULL, week_key TEXT NOT NULL, finalized_at INTEGER NOT NULL, " +
  "PRIMARY KEY(guild_id,week_key));" +
  "CREATE INDEX IF NOT EXISTS community_weekly_badge_finalizations_retention_idx " +
  "ON community_weekly_badge_finalizations(week_key);"
);

function validNow(now) {
  return Number.isSafeInteger(now) && now >= 0 && Number.isFinite(new Date(now).getTime());
}

function validMemberScope(guildId, userId) {
  return typeof guildId === "string" && SNOWFLAKE.test(guildId)
    && typeof userId === "string" && SNOWFLAKE.test(userId);
}

/** Monday 00:00 UTC, returned as YYYY-MM-DD. */
export function weeklyPeriodKey(now = Date.now()) {
  if (!validNow(now)) throw new Error("Date de classement invalide.");
  const date = new Date(now);
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - daysSinceMonday);
  date.setUTCHours(0, 0, 0, 0);
  return date.toISOString().slice(0, 10);
}

function weeklyPeriodEnd(weekKey) {
  if (typeof weekKey !== "string" || !/^\\d{4}-\\d{2}-\\d{2}$/.test(weekKey)) return null;
  const start = Date.parse(weekKey + "T00:00:00.000Z");
  if (!Number.isSafeInteger(start) || weeklyPeriodKey(start) !== weekKey) return null;
  return start + 7 * DAY_MS;
}

function dayKey(now) {
  return new Date(now).toISOString().slice(0, 10);
}

function recordActivity({ guildId, userId, category, eventKey, units = 1, now, cooldownMs = 0 }) {
  if (!validMemberScope(guildId, userId) || !CATEGORY_SET.has(category)
    || typeof eventKey !== "string" || eventKey.length < 1 || eventKey.length > 180
    || !validNow(now) || !Number.isSafeInteger(units) || units < 1 || units > 100) return false;

  const week = weeklyPeriodKey(now);
  const day = dayKey(now);
  const dailyLimit = WEEKLY_ACTIVITY_DAILY_LIMITS[category];

  return transaction(() => {
    if (db.prepare("SELECT 1 FROM community_weekly_activity_receipts WHERE guild_id=? AND event_key=?")
      .get(guildId, eventKey)) return false;

    if (cooldownMs > 0) {
      const last = db.prepare(
        "SELECT recorded_at FROM community_weekly_activity_receipts " +
        "WHERE guild_id=? AND user_id=? AND category=? ORDER BY recorded_at DESC LIMIT 1"
      ).get(guildId, userId, category);
      if (last && now - Number(last.recorded_at) < cooldownMs) return false;
    }

    const daily = Number(db.prepare(
      "SELECT COALESCE(SUM(units),0) AS total FROM community_weekly_activity_receipts " +
      "WHERE guild_id=? AND user_id=? AND category=? AND day_key=?"
    ).get(guildId, userId, category, day)?.total ?? 0);
    if (daily + units > dailyLimit) return false;

    db.prepare(
      "INSERT INTO community_weekly_activity_receipts " +
      "(guild_id,event_key,user_id,week_key,day_key,category,units,recorded_at) VALUES(?,?,?,?,?,?,?,?)"
    ).run(guildId, eventKey, userId, week, day, category, units, now);

    db.prepare(
      "INSERT INTO community_weekly_activity " +
      "(guild_id,user_id,week_key,category,score,updated_at) VALUES(?,?,?,?,?,?) " +
      "ON CONFLICT(guild_id,user_id,week_key,category) DO UPDATE SET " +
      "score=MIN(1000000000,community_weekly_activity.score+excluded.score),updated_at=excluded.updated_at"
    ).run(guildId, userId, week, category, units, now);

    // Bounded cleanup keeps the idempotency ledger small without a destructive migration.
    db.prepare(
      "DELETE FROM community_weekly_activity_receipts WHERE rowid IN (" +
      "SELECT rowid FROM community_weekly_activity_receipts WHERE recorded_at<? ORDER BY recorded_at LIMIT 100)"
    ).run(now - RECEIPT_RETENTION_MS);
    const oldWeek = weeklyPeriodKey(Math.max(0, now - AGGREGATE_RETENTION_MS));
    db.prepare(
      "DELETE FROM community_weekly_activity WHERE rowid IN (" +
      "SELECT rowid FROM community_weekly_activity WHERE week_key<? LIMIT 100)"
    ).run(oldWeek);
    return true;
  });
}

/**
 * Count meaningful human-written messages only. The content is inspected in
 * memory and never persisted; commands, link-only posts and mention-only posts
 * do not earn weekly activity.
 */
export function recordWeeklyMessageActivity({ guildId, userId, messageId, content, isCommand = false, now = Date.now() }) {
  if (isCommand || typeof messageId !== "string" || !SNOWFLAKE.test(messageId)
    || typeof content !== "string") return false;
  const text = content.trim();
  if (text.length < 8 || text.length > 4_000) return false;
  const meaningful = text
    .replace(/<@!?&?\d{5,25}>/g, " ")
    .replace(/<#[0-9]{5,25}>/g, " ")
    .replace(/<a?:[A-Za-z0-9_]+:[0-9]{5,25}>/g, " ")
    .replace(/https?:\/\/[^\s]+/gi, " ")
    .trim();
  if ([...meaningful.matchAll(/[\p{L}\p{N}]/gu)].length < 3) return false;
  return recordActivity({
    guildId, userId, category: "written", eventKey: "message:" + messageId,
    units: 1, now, cooldownMs: WEEKLY_MESSAGE_COOLDOWN_MS,
  });
}

/** Reset the current voice window immediately on a gateway voice-state transition. */
export function resetWeeklyVoicePresence(guildId, userId) {
  if (!validMemberScope(guildId, userId)) return false;
  return transaction(() => {
    const result = db.prepare("DELETE FROM community_weekly_voice_presence WHERE guild_id=? AND user_id=?")
      .run(guildId, userId);
    return Number(result.changes) > 0;
  });
}

/**
 * A voice minute is earned only after one continuous eligible minute in a
 * non-AFK channel with another human present. Muted/deafened, alone or stale
 * sessions reset the presence window. Discord does not expose reliable speech
 * activity to this gateway handler, so this is a presence gate, not voiceprint
 * or speech detection.
 */
export function recordWeeklyVoiceMinute({ guildId, userId, channelId, eligible, now = Date.now() }) {
  if (!validMemberScope(guildId, userId) || typeof channelId !== "string" || !SNOWFLAKE.test(channelId)
    || !validNow(now)) return false;

  return transaction(() => {
    if (eligible !== true) {
      db.prepare("DELETE FROM community_weekly_voice_presence WHERE guild_id=? AND user_id=?").run(guildId, userId);
      return false;
    }

    const previous = db.prepare(
      "SELECT channel_id,joined_at,last_seen_at FROM community_weekly_voice_presence WHERE guild_id=? AND user_id=?"
    ).get(guildId, userId);
    if (!previous || previous.channel_id !== channelId || now < Number(previous.last_seen_at)
      || now - Number(previous.last_seen_at) > PRESENCE_GAP_MS) {
      db.prepare(
        "INSERT INTO community_weekly_voice_presence(guild_id,user_id,channel_id,joined_at,last_seen_at) " +
        "VALUES(?,?,?,?,?) ON CONFLICT(guild_id,user_id) DO UPDATE SET " +
        "channel_id=excluded.channel_id,joined_at=excluded.joined_at,last_seen_at=excluded.last_seen_at"
      ).run(guildId, userId, channelId, now, now);
      return false;
    }

    db.prepare("UPDATE community_weekly_voice_presence SET last_seen_at=? WHERE guild_id=? AND user_id=?")
      .run(now, guildId, userId);
    if (now - Number(previous.joined_at) < MIN_VOICE_SESSION_MS) return false;

    const minuteBucket = Math.floor(now / MINUTE_MS);
    return recordActivity({
      guildId, userId, category: "voice",
      eventKey: "voice:" + userId + ":" + String(minuteBucket),
      units: 1, now,
    });
  });
}

/** EVENT integration: call only after the member's attendance is confirmed. */
export function recordWeeklyEventParticipation({ guildId, userId, eventId, confirmed = false, now = Date.now() }) {
  if (confirmed !== true || typeof eventId !== "string" || !REFERENCE.test(eventId)) return false;
  return recordActivity({
    guildId, userId, category: "events", eventKey: "event:" + eventId + ":" + userId,
    units: 1, now,
  });
}

/** Contribution integration: call only after a staff/system approval has completed. */
export function recordWeeklyContribution({ guildId, userId, referenceId, approved = false, now = Date.now() }) {
  if (approved !== true || typeof referenceId !== "string" || !REFERENCE.test(referenceId)) return false;
  return recordActivity({
    guildId, userId, category: "contribution", eventKey: "contribution:" + referenceId + ":" + userId,
    units: 1, now,
  });
}

/**
 * Finalize top-three cosmetic distinctions for completed UTC weeks.
 * A 24-hour grace period lets delayed event/contribution approvals arrive.
 * Awards are immutable/idempotent and never create Discord roles or permissions.
 */
export function finalizeWeeklyCosmeticAwards(guildId, now = Date.now(), graceMs = DAY_MS) {
  if (typeof guildId !== "string" || !SNOWFLAKE.test(guildId)) throw new Error("Serveur invalide.");
  if (!validNow(now) || !Number.isSafeInteger(graceMs) || graceMs < 0 || graceMs > 7 * DAY_MS) {
    throw new Error("Fenêtre de récompense invalide.");
  }

  const currentWeek = weeklyPeriodKey(now);
  return transaction(() => {
    const weeks = db.prepare(
      "SELECT DISTINCT week_key FROM community_weekly_activity " +
      "WHERE guild_id=? AND week_key<? AND NOT EXISTS (" +
      "SELECT 1 FROM community_weekly_badge_finalizations f " +
      "WHERE f.guild_id=community_weekly_activity.guild_id AND f.week_key=community_weekly_activity.week_key) " +
      "ORDER BY week_key DESC LIMIT 24"
    ).all(guildId, currentWeek);
    let awarded = 0;

    for (const row of weeks) {
      const weekKey = row.week_key;
      const endsAt = weeklyPeriodEnd(weekKey);
      if (endsAt === null || now < endsAt + graceMs) continue;

      for (const category of WEEKLY_ACTIVITY_CATEGORIES) {
        const leaders = db.prepare(
          "SELECT user_id,score FROM community_weekly_activity " +
          "WHERE guild_id=? AND week_key=? AND category=? AND score>0 " +
          "ORDER BY score DESC,user_id ASC LIMIT 3"
        ).all(guildId, weekKey, category);
        for (const [index, leader] of leaders.entries()) {
          const result = db.prepare(
            "INSERT OR IGNORE INTO community_weekly_badges " +
            "(guild_id,user_id,week_key,category,rank,awarded_at) VALUES(?,?,?,?,?,?)"
          ).run(guildId, leader.user_id, weekKey, category, index + 1, now);
          awarded += Number(result.changes ?? 0);
        }
      }
      db.prepare(
        "INSERT OR IGNORE INTO community_weekly_badge_finalizations(guild_id,week_key,finalized_at) VALUES(?,?,?)"
      ).run(guildId, weekKey, now);
    }
    const oldWeek = weeklyPeriodKey(Math.max(0, now - AGGREGATE_RETENTION_MS));
    db.prepare("DELETE FROM community_weekly_badges WHERE guild_id=? AND week_key<?").run(guildId, oldWeek);
    db.prepare("DELETE FROM community_weekly_badge_finalizations WHERE guild_id=? AND week_key<?").run(guildId, oldWeek);
    return awarded;
  });
}

/** Recent cosmetic distinctions for one member in one guild. */
export function getWeeklyCosmeticBadges(guildId, userId, limit = 6) {
  if (!validMemberScope(guildId, userId)) throw new Error("Membre ou serveur invalide.");
  const safeLimit = Number.isSafeInteger(limit) ? Math.min(12, Math.max(1, limit)) : 6;
  return db.prepare(
    "SELECT week_key,category,rank,awarded_at FROM community_weekly_badges " +
    "WHERE guild_id=? AND user_id=? ORDER BY week_key DESC,category ASC,rank ASC LIMIT ?"
  ).all(guildId, userId, safeLimit).map((row) => ({
    category: row.category,
    label: WEEKLY_COSMETIC_BADGE_DEFINITIONS[row.category].label,
    icon: WEEKLY_COSMETIC_BADGE_DEFINITIONS[row.category].icon,
    weekKey: row.week_key,
    rank: Number(row.rank),
    awardedAt: Number(row.awarded_at),
  }));
}

/** Current UTC-week top list, deterministic on ties and always scoped to one guild. */
export function getWeeklyLeaderboard(guildId, category, now = Date.now(), limit = 10) {
  if (typeof guildId !== "string" || !SNOWFLAKE.test(guildId)) throw new Error("Serveur invalide.");
  if (!CATEGORY_SET.has(category)) throw new Error("Catégorie de classement invalide.");
  const week = weeklyPeriodKey(now);
  const safeLimit = Number.isSafeInteger(limit) ? Math.min(10, Math.max(1, limit)) : 10;
  return db.prepare(
    "SELECT user_id,score FROM community_weekly_activity " +
    "WHERE guild_id=? AND week_key=? AND category=? ORDER BY score DESC,user_id ASC LIMIT ?"
  ).all(guildId, week, category, safeLimit).map((row, index) => ({
    rank: index + 1,
    userId: row.user_id,
    score: Number(row.score),
  }));
}
