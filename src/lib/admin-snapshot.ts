// Instantané d'administration (modération, BLR, rôles, vocal, sécurité, embeds) envoyé par le bot
// principal toutes les 15 minutes pour /console/. Format fixé par bot/admin-snapshot.js (11/12/2026).
// Miroir d'affichage en lecture seule : les bases du VPS restent la source. Aucun identifiant Discord
// (sauf guildId), aucune raison de sanction, aucun texte d'embed : noms affichés, compteurs et réglages.
import { z } from "zod";

const snowflake = z.string().regex(/^\d{5,25}$/);
const n = (max: number) => z.number().int().min(0).max(max);
const name = (max: number) => z.string().min(1).max(max).nullable();
const at = z.string().datetime();
/** Un nom affiché ne doit jamais transporter d'identifiant Discord. */
const noId = <T extends z.ZodTypeAny>(schema: T) => schema.refine((v) => v === null || !/\d{17,20}/.test(String(v)), "identifiant interdit");
const label = (max: number) => noId(name(max));
/** Référence opaque d'une ligne (HMAC calculé sur le VPS, décision 185) : jamais un identifiant Discord. */
const ref = z.string().regex(/^[A-Za-z0-9_-]{22}$/).optional();

export const ADMIN_SANCTION_ACTIONS = ["tempmute", "unmute", "warn", "kick", "ban", "unban", "blacklist"] as const;
export const ADMIN_TIERS = [0, 1, 5, 10, 50, 70, 80, 100] as const;
export const ADMIN_STALE_MS = 45 * 60_000; // trois envois manqués

const moderationSchema = z.object({
  sanctionTypes: z.array(z.object({ name: z.string().min(1).max(80), durationSeconds: n(2_419_200) }).strict()).max(30),
  last24h: z.object(Object.fromEntries(ADMIN_SANCTION_ACTIONS.map((a) => [a, n(1_000_000)])) as Record<(typeof ADMIN_SANCTION_ACTIONS)[number], z.ZodNumber>).strict(),
  recent: z.array(z.object({
    caseNumber: n(1_000_000_000),
    action: z.enum(ADMIN_SANCTION_ACTIONS),
    label: label(80),
    durationSeconds: n(315_360_000).nullable(),
    member: label(80),
    moderator: label(80),
    bot: z.string().min(1).max(20),
    at,
  }).strict()).max(50),
  quotas: z.array(z.object({
    command: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
    tier: z.number().int().refine((t) => (ADMIN_TIERS as readonly number[]).includes(t)),
    maxUses: n(1_000_000).nullable(),
    windowSeconds: n(2_592_000),
  }).strict()).max(120),
}).strict();

const securitySchema = z.object({
  raid: z.object({
    active: z.boolean(), manual: z.boolean(), since: at.nullable(), invitesClosed: z.boolean(),
    threshold: n(10_000), windowSeconds: n(86_400), calmMinutes: n(10_000),
  }).strict().nullable(),
  antinuke: z.object({ enabled: z.boolean(), threshold: n(10_000), windowSeconds: n(86_400) }).strict().nullable(),
  lockdown: z.object({ active: z.boolean(), since: at.nullable() }).strict(),
  traps: z.array(noId(z.string().min(1).max(100))).max(20),
  quarantined: n(1_000_000),
  tempbans: z.array(z.object({ member: label(80), expiresAt: at.nullable(), ref }).strict()).max(40),
}).strict();

export const adminSnapshotSchema = z.object({
  guildId: snowflake,
  guildName: label(100),
  capturedAt: at,
  sharedDb: z.boolean(),
  moderation: moderationSchema.nullable(),
  blr: z.array(z.object({
    member: label(80), actor: label(80), since: at.nullable(), expiresAt: at.nullable(), savedRoles: n(1_000), caseNumber: n(1_000_000_000).nullable(), ref,
  }).strict()).max(50).nullable(),
  roles: z.object({
    tiers: z.array(z.object({ tier: z.number().int().refine((t) => (ADMIN_TIERS as readonly number[]).includes(t)), role: noId(z.string().min(1).max(100)) }).strict()).max(30).nullable(),
    botWhitelist: n(10_000).nullable(),
    whitelist: z.array(z.object({ member: label(80), expiresAt: at.nullable() }).strict()).max(40),
  }).strict(),
  voice: z.object({
    channels: z.array(z.object({ name: noId(z.string().min(1).max(100)), members: n(100_000), private: z.boolean() }).strict()).max(40),
    connected: n(1_000_000),
    privateChannels: n(100_000),
    leashes: z.array(z.object({ member: label(80), owner: label(80), ref }).strict()).max(40),
    menottes: z.array(z.object({ member: label(80), owner: label(80), expiresAt: at.nullable(), ref }).strict()).max(40),
  }).strict(),
  security: securitySchema,
  embeds: z.array(z.object({
    name: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/), title: label(256), channel: label(100), published: z.boolean(), updatedAt: at,
  }).strict()).max(50).nullable(),
}).strict();

export const adminReportSchema = z.object({ snapshots: z.array(adminSnapshotSchema).max(10) }).strict();

export type AdminSnapshot = z.infer<typeof adminSnapshotSchema>;
export type ConsoleAdmin = AdminSnapshot & { stale: boolean };

/** Pur : ce que la console reçoit (instantané + ancienneté). */
export function toConsoleAdmin(snapshots: AdminSnapshot[], now: number): ConsoleAdmin[] {
  return snapshots
    .map((s) => ({ ...s, stale: now - Date.parse(s.capturedAt) > ADMIN_STALE_MS }))
    .sort((a, b) => (a.guildName ?? "").localeCompare(b.guildName ?? ""));
}
