// Mise en forme pure de l'instantané d'administration (voir admin-snapshot.js pour la lecture des bases).
// Sans import : le site teste ce module directement contre son schéma strict (src/lib/admin-snapshot.ts).
// Entrées : lignes brutes des bases et cache discord.js. Sortie : noms affichés, compteurs, réglages, dates.
// Jamais de raison de sanction, de texte d'embed ni d'identifiant Discord (sauf guildId).

export const ADMIN_LIMITS = Object.freeze({
  sanctions: 50, sanctionTypes: 30, quotas: 120, tiers: 30, blr: 50, embeds: 50,
  voice: 40, leashes: 40, menottes: 40, whitelist: 40, traps: 20, tempbans: 40,
});
export const SANCTION_ACTIONS = Object.freeze(["tempmute", "unmute", "warn", "kick", "ban", "unban", "blacklist"]);
export const TIER_VALUES = Object.freeze([0, 1, 5, 10, 50, 70, 80, 100]);

const int = (value, max = 1_000_000_000) => {
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0;
};
/** Millisecondes (SQLite) ou Date/texte (base centrale) vers ISO ; null si absent ou invalide. */
const iso = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const ms = value instanceof Date ? value.getTime() : typeof value === "number" ? value : Number.isFinite(Number(value)) ? Number(value) : Date.parse(String(value));
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;
};
const ID_RE = /\d{17,20}/;
/** Texte court sans identifiant Discord (un pseudo peut en contenir un : il est alors écarté). */
const text = (value, max) => {
  if (typeof value !== "string" || !value.trim()) return null;
  const out = value.trim().slice(0, max);
  return ID_RE.test(out) ? null : out;
};
const safeJson = (value, fallback) => { try { return JSON.parse(value); } catch { return fallback; } };

/** Pur : noms lus dans le cache de discord.js (null si inconnu ou absent du cache). */
export function nameResolver(guild) {
  return {
    member: (id) => text(guild?.members?.cache?.get(String(id))?.displayName, 80),
    role: (id) => text(guild?.roles?.cache?.get(String(id))?.name, 100),
    channel: (id) => text(guild?.channels?.cache?.get(String(id))?.name, 100),
  };
}

/** Pur : sanctions, quotas, paliers et embeds de la base centrale (« * » s'efface devant la valeur du serveur). */
export function shapeShared(shared, names) {
  if (!shared) return { moderation: null, tiers: null, embeds: null, botWhitelist: null };
  const seen = new Set();
  const quotas = [];
  for (const q of shared.quotas ?? []) {
    const k = `${q.command}:${q.tier}`;
    if (seen.has(k) || !/^[a-z][a-z0-9-]{0,31}$/.test(String(q.command)) || !TIER_VALUES.includes(Number(q.tier))) continue;
    seen.add(k);
    quotas.push({ command: String(q.command), tier: Number(q.tier), maxUses: q.max_uses == null ? null : int(q.max_uses, 1_000_000), windowSeconds: int(q.window_seconds, 2_592_000) });
    if (quotas.length >= ADMIN_LIMITS.quotas) break;
  }
  const last24h = Object.fromEntries(SANCTION_ACTIONS.map((a) => [a, 0]));
  for (const row of shared.counts ?? []) if (SANCTION_ACTIONS.includes(row.action)) last24h[row.action] = int(row.n, 1_000_000);
  return {
    moderation: {
      sanctionTypes: (shared.types ?? []).slice(0, ADMIN_LIMITS.sanctionTypes).map((t) => ({ name: String(t.name ?? "").trim().slice(0, 80) || "sanction", durationSeconds: int(t.duration_seconds, 2_419_200) })),
      last24h,
      recent: (shared.recent ?? []).filter((s) => SANCTION_ACTIONS.includes(s.action)).slice(0, ADMIN_LIMITS.sanctions).map((s) => ({
        caseNumber: int(s.id),
        action: s.action,
        label: text(s.sanction_label, 80),
        durationSeconds: s.duration_seconds == null ? null : int(s.duration_seconds, 315_360_000),
        member: names.member(s.target_id),
        moderator: names.member(s.moderator_id),
        bot: String(s.bot ?? "").slice(0, 20) || "?",
        at: iso(s.created_at),
      })).filter((s) => s.at),
      quotas,
    },
    tiers: (shared.tiers ?? []).slice(0, ADMIN_LIMITS.tiers).filter((t) => TIER_VALUES.includes(Number(t.tier)))
      .map((t) => ({ tier: Number(t.tier), role: names.role(t.role_id) ?? "rôle supprimé" })),
    embeds: (shared.embeds ?? []).slice(0, ADMIN_LIMITS.embeds).filter((e) => /^[a-z0-9][a-z0-9_-]{0,31}$/.test(String(e.name))).map((e) => ({
      name: String(e.name), title: text(e.title, 256), channel: e.channel_id ? names.channel(e.channel_id) : null,
      published: Boolean(e.published), updatedAt: iso(e.updated_at),
    })).filter((e) => e.updatedAt),
    botWhitelist: int(shared.botWhitelist, 10_000),
  };
}

/** Pur : lignes SQLite locales (BLR, sécurité, vocal, whitelist) mises en forme. `local` null-safe. */
export function shapeLocal(local, guild, names, refFor = null) {
  // Référence opaque (décision 185) : le site renvoie la référence, le bot retrouve la ligne. Jamais l'ID.
  const r = (kind, userId) => (refFor && userId ? { ref: refFor(kind, String(userId)) } : {});
  const raid = local.raid, nuke = local.antinuke;
  const priv = new Set(local.privateChannels ?? []);
  const channels = [...(guild?.channels?.cache?.values?.() ?? [])]
    .filter((c) => typeof c?.isVoiceBased === "function" && c.isVoiceBased() && (c.members?.size ?? 0) > 0)
    .sort((a, b) => (b.members?.size ?? 0) - (a.members?.size ?? 0))
    .slice(0, ADMIN_LIMITS.voice)
    .map((c) => ({ name: text(c.name, 100) ?? "salon", members: int(c.members?.size, 100_000), private: priv.has(c.id) }));
  return {
    blr: local.blr === null ? null : (local.blr ?? []).slice(0, ADMIN_LIMITS.blr).map((row) => ({
      member: names.member(row.user_id),
      actor: row.actor_id ? names.member(row.actor_id) : null,
      since: iso(row.created_at),
      expiresAt: iso(row.expires_at),
      savedRoles: int((safeJson(row.saved_roles, []) ?? []).length, 1_000),
      caseNumber: row.case_number == null ? null : int(row.case_number),
      ...r("blr", row.user_id),
    })),
    whitelist: (local.whitelist ?? []).slice(0, ADMIN_LIMITS.whitelist).map((row) => ({ member: names.member(row.user_id), expiresAt: iso(row.expires_at) })),
    voice: {
      channels,
      connected: channels.reduce((sum, c) => sum + c.members, 0),
      privateChannels: int(priv.size, 100_000),
      leashes: (local.leashes ?? []).slice(0, ADMIN_LIMITS.leashes).map((l) => ({ member: names.member(l.memberId), owner: names.member(l.ownerId), ...r("leash", l.memberId) })),
      menottes: (local.menottes ?? []).slice(0, ADMIN_LIMITS.menottes).map((m) => ({ member: names.member(m.member_id), owner: names.member(m.owner_id), expiresAt: iso(m.expires_at), ...r("menotte", m.member_id) })),
    },
    security: {
      raid: raid ? {
        active: Boolean(raid.active), manual: Boolean(raid.manual), since: iso(raid.since), invitesClosed: Boolean(raid.invites_closed),
        threshold: int(raid.threshold, 10_000), windowSeconds: int(raid.window_seconds, 86_400), calmMinutes: int(raid.calm_minutes, 10_000),
      } : null,
      antinuke: nuke ? { enabled: Boolean(nuke.enabled), threshold: int(nuke.threshold, 10_000), windowSeconds: int(nuke.window_seconds, 86_400) } : null,
      lockdown: local.lockdown ? { active: true, since: iso(local.lockdown.started_at) } : { active: false, since: null },
      traps: (local.traps ?? []).slice(0, ADMIN_LIMITS.traps).map((row) => names.channel(row.channel_id) ?? "salon supprimé"),
      quarantined: int(local.quarantined, 1_000_000),
      tempbans: (local.tempbans ?? []).slice(0, ADMIN_LIMITS.tempbans).map((row) => ({ member: names.member(row.user_id), expiresAt: iso(row.expires_at), ...r("tempban", row.user_id) })),
    },
  };
}

/** Pur : instantané complet d'un serveur. `shared` null = base centrale injoignable. */
export function assembleAdminSnapshot(guildId, guild, shared, local, now = Date.now(), refFor = null) {
  const names = nameResolver(guild);
  const s = shapeShared(shared, names);
  const l = shapeLocal(local ?? {}, guild, names, refFor ? (kind, userId) => refFor(guildId, kind, userId) : null);
  return {
    guildId,
    guildName: text(guild?.name, 100),
    capturedAt: new Date(now).toISOString(),
    sharedDb: shared !== null,
    moderation: s.moderation,
    blr: l.blr,
    roles: { tiers: s.tiers, botWhitelist: s.botWhitelist, whitelist: l.whitelist },
    voice: l.voice,
    security: l.security,
    embeds: s.embeds,
  };
}
