// Shared, client-safe shapes for the FWU XP and activity mirror.
// Format agreed with the bot team (project file equipe/format-instantane-activite.md, 2026-11-25).
// The bot's SQLite stays the source of truth; the site keeps one snapshot per guild.
import { z } from "zod";

const snowflake = z.string().regex(/^\d{5,25}$/);
const count = (max: number) => z.number().int().min(0).max(max);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/); // UTC day, as stored by the bot in analytics_daily

export const activityMemberSchema = z.object({
  userId: snowflake,
  displayName: z.string().min(1).max(80).nullable(),
  xp: count(1_000_000_000),
  level: count(1_000),
  messages: count(1_000_000_000),
  voiceMinutes: count(100_000_000),
}).strict();

export const activityDaySchema = z.object({
  day,
  messages: count(10_000_000),
  joins: count(1_000_000),
  leaves: count(1_000_000),
}).strict();

export const activityAnimationSchema = z.object({
  countingRecord: count(999_999_999),
  countingCurrent: count(999_999_999),
  starboardPosts: count(10_000_000),
  qotdPosted: count(1_000_000),
}).strict();

export const CORE_PROJECTS = ["growth-os", "insight", "staff-center", "flow", "authority", "sentinel", "recovery", "bilan"] as const;
export const CORE_MISSION_STATUSES = ["pending", "running", "done", "partial", "failed", "cancelled"] as const;
const big = count(1_000_000_000);
const small = count(10_000_000);

/** Read-only core figures (agents, queue, audit chain, AUTHORITY, staff, sanctions). null = source unavailable. */
/** Totals only: per bot and root command, uses and distinct members. Never an identifier. */
export const usageSnapshotSchema = z.object({
  days: z.number().int().min(1).max(90),
  total: z.number().int().min(0).max(100_000_000),
  commands: z.array(z.object({
    bot: z.string().min(1).max(20),
    command: z.string().min(1).max(32),
    count: z.number().int().min(0).max(100_000_000),
    users: z.number().int().min(0).max(10_000_000),
  }).strict()).max(200),
}).strict();

export const coreSnapshotSchema = z.object({
  agents: z.object({
    counts: z.object(Object.fromEntries(CORE_MISSION_STATUSES.map((s) => [s, small])) as Record<(typeof CORE_MISSION_STATUSES)[number], typeof small>).strict(),
    /** Latest missions: number, project and status only (no objective text, no author). */
    recent: z.array(z.object({
      number: big,
      project: z.enum(CORE_PROJECTS),
      status: z.enum(CORE_MISSION_STATUSES),
      createdAt: z.string().datetime(),
      finishedAt: z.string().datetime().nullable(),
    }).strict()).max(10),
  }).strict().nullable(),
  queue: z.object({ pending: small, running: small, done: small, dead: small }).strict().nullable(),
  audit: z.object({ intact: z.boolean(), entries: big }).strict().nullable(),
  authority: z.object({ pending: small, active: small }).strict().nullable(),
  staff: z.object({ open: small, overdue: small, doneLast7Days: small }).strict().nullable(),
  security7d: z.object({ warned: small, muted: small, kicked: small, banned: small, quarantined: small }).strict().nullable(),
  // Added 2026-12-03 (second batch): optional so bots from the first batch are still accepted.
  tickets: z.object({
    open: small, unclaimed: small, opened7d: small, closed7d: small, ratings30d: small,
    averageRating30d: z.number().min(1).max(5).nullable(),
  }).strict().nullable().optional(),
  /** Each field null when its table does not exist on the bot. */
  guardian: z.object({
    raidActive: z.boolean().nullable(), lockdownActive: z.boolean().nullable(), quarantined: small.nullable(),
    reviewPending: small.nullable(), reviewHigh: small.nullable(), incidentsOpen: small.nullable(), incidentsCritical: small.nullable(),
  }).strict().nullable().optional(),
  /** Structure snapshots (GUARD), not data backups. */
  backups: z.object({ count: small, lastAt: z.string().datetime().nullable() }).strict().nullable().optional(),
  /** Hourly joins/leaves over the last 24 hours, oldest first. */
  flow: z.object({
    hours: z.array(z.object({ hour: z.string().datetime(), joins: count(1_000_000), leaves: count(1_000_000) }).strict()).max(24),
    alerts7d: small.nullable(),
  }).strict().nullable().optional(),
}).strict();

export const activitySnapshotSchema = z.object({
  guildId: snowflake,
  guildName: z.string().min(1).max(100).nullable(),
  levelsEnabled: z.boolean(),
  /** Members with at least 1 XP. */
  rankedMembers: count(10_000_000),
  /** XP leaderboard, first to 25th. */
  topXp: z.array(activityMemberSchema).max(25),
  /** Last 30 days; a day without activity is absent. Days must be unique; the site sorts them. */
  daily: z.array(activityDaySchema).max(30)
    .refine((days) => new Set(days.map((d) => d.day)).size === days.length, { message: "duplicate day" })
    .transform((days) => [...days].sort((a, b) => a.day.localeCompare(b.day))),
  /** null until an animation is configured on this guild. */
  animation: activityAnimationSchema.nullable(),
  /** Absent from bots older than 2026-12-03. */
  core: coreSnapshotSchema.nullable().optional(),
  /** Command usage totals over the last days (decision 76); absent from older bots or without the central database. */
  usage: usageSnapshotSchema.optional(),
  capturedAt: z.string().datetime(),
}).strict();

export const activityReportSchema = z.object({
  snapshots: z.array(activitySnapshotSchema).max(500),
}).strict();

export type ActivityMember = z.infer<typeof activityMemberSchema>;
export type ActivityDay = z.infer<typeof activityDaySchema>;
export type CoreSnapshot = z.infer<typeof coreSnapshotSchema>;
export type UsageSnapshot = z.infer<typeof usageSnapshotSchema>;
export type ActivitySnapshot = z.infer<typeof activitySnapshotSchema>;

/** Beyond this, the site shows "old data" instead of live. */
export const ACTIVITY_STALE_MS = 45 * 60_000;

/** Fills the 30-day window ending on `lastDay` with zero days, oldest first, for the chart. */
export function fillActivityDays(daily: ActivityDay[], lastDay: string, length = 30): ActivityDay[] {
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const end = Date.parse(`${lastDay}T12:00:00Z`);
  return Array.from({ length }, (_, i) => {
    const key = new Date(end - (length - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    return byDay.get(key) ?? { day: key, messages: 0, joins: 0, leaves: 0 };
  });
}

/** Totals over the window, for the summary tiles. */
export function activityTotals(daily: ActivityDay[]) {
  return daily.reduce((t, d) => ({ messages: t.messages + d.messages, joins: t.joins + d.joins, leaves: t.leaves + d.leaves }), { messages: 0, joins: 0, leaves: 0 });
}
