// Instantané d'administration envoyé au site (POST /api/public/admin-snapshot) toutes les 15 minutes
// par le bot principal, pour les sections Modération, Rôles, Vocal, Sécurité et Embeds de /console/.
//
// Lecture seule. Tous les bots partagent la même base SQLite (PND_DATA_DIR) et la même base centrale :
// un seul envoi suffit. Ce fichier ne fait que lire les lignes ; la mise en forme bornée, sans raison
// de sanction, texte d'embed ni identifiant Discord, est dans admin-snapshot-shape.js (pure, testée).
import { db } from "./database.js";
import { sharedQuery } from "./shared/db.js";
import { ADMIN_LIMITS, assembleAdminSnapshot } from "./admin-snapshot-shape.js";
import { consoleRef } from "./console-refs.js";

export { ADMIN_LIMITS, SANCTION_ACTIONS, shapeShared } from "./admin-snapshot-shape.js";

const tableExists = (name) =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
const all = (table, sql, ...args) => (tableExists(table) ? db.prepare(sql).all(...args) : []);
const get = (table, sql, ...args) => (tableExists(table) ? db.prepare(sql).get(...args) ?? null : null);

/** Lignes SQLite d'un serveur (aucune autre ne sort d'ici). */
export function readLocalAdmin(guildId, now = Date.now(), leashes = []) {
  const L = ADMIN_LIMITS;
  return {
    blr: tableExists("blr_state")
      ? db.prepare(`SELECT user_id, actor_id, created_at, expires_at, saved_roles, case_number FROM blr_state
          WHERE guild_id=? AND active=1 AND (expires_at IS NULL OR expires_at>?) ORDER BY created_at DESC LIMIT ?`).all(guildId, now, L.blr)
      : null,
    whitelist: all("whitelist_temporary", "SELECT user_id, expires_at FROM whitelist_temporary WHERE guild_id=? AND expires_at>? ORDER BY expires_at LIMIT ?", guildId, now, L.whitelist),
    privateChannels: all("voice_private_channels", "SELECT channel_id FROM voice_private_channels WHERE guild_id=? AND active=1", guildId).map((r) => r.channel_id),
    menottes: all("voice_menottes", "SELECT member_id, owner_id, expires_at FROM voice_menottes WHERE guild_id=? ORDER BY created_at DESC LIMIT ?", guildId, L.menottes),
    leashes,
    raid: get("guard_raid_state", "SELECT * FROM guard_raid_state WHERE guild_id=?", guildId),
    antinuke: get("antinuke_config", "SELECT enabled, threshold, window_seconds FROM antinuke_config WHERE guild_id=?", guildId),
    lockdown: get("guard_lockdown", "SELECT started_at FROM guard_lockdown WHERE guild_id=?", guildId),
    traps: all("guard_trap_channels", "SELECT channel_id FROM guard_trap_channels WHERE guild_id=? ORDER BY created_at LIMIT ?", guildId, L.traps),
    quarantined: get("guard_quarantine", "SELECT COUNT(*) AS n FROM guard_quarantine WHERE guild_id=?", guildId)?.n ?? 0,
    tempbans: all("guard_tempbans", "SELECT user_id, expires_at FROM guard_tempbans WHERE guild_id=? AND expires_at>? ORDER BY expires_at LIMIT ?", guildId, now, L.tempbans),
  };
}

/** Lit la base centrale ; null si elle ne répond pas (la console l'indique au lieu d'inventer). */
export async function loadSharedAdmin(guildId, query = sharedQuery) {
  const L = ADMIN_LIMITS;
  try {
    const [types, recent, counts, quotas, tiers, embeds, whitelist] = await Promise.all([
      query("SELECT name, duration_seconds FROM sanction_types WHERE guild_id=$1 ORDER BY duration_seconds, name LIMIT $2", [guildId, L.sanctionTypes]),
      query(`SELECT id, target_id, moderator_id, action, sanction_label, duration_seconds, bot, created_at FROM sanctions
        WHERE guild_id=$1 ORDER BY created_at DESC LIMIT $2`, [guildId, L.sanctions]),
      query("SELECT action, count(*)::int AS n FROM sanctions WHERE guild_id=$1 AND created_at > now() - interval '24 hours' GROUP BY action", [guildId]),
      query(`SELECT command, tier, max_uses, window_seconds FROM quotas WHERE guild_id IN ($1, '*')
        ORDER BY (guild_id = $1) DESC, command, tier LIMIT $2`, [guildId, L.quotas * 2]),
      query("SELECT role_id, tier FROM role_tiers WHERE guild_id=$1 ORDER BY tier, role_id LIMIT $2", [guildId, L.tiers]),
      query("SELECT name, data->>'title' AS title, channel_id, message_id IS NOT NULL AS published, updated_at FROM embeds WHERE guild_id=$1 ORDER BY updated_at DESC LIMIT $2", [guildId, L.embeds]),
      query("SELECT count(*)::int AS n FROM bot_whitelist WHERE guild_id=$1", [guildId]),
    ]);
    return { types: types.rows, recent: recent.rows, counts: counts.rows, quotas: quotas.rows, tiers: tiers.rows, embeds: embeds.rows, botWhitelist: whitelist.rows[0]?.n ?? 0 };
  } catch {
    return null;
  }
}

/** Instantané d'un serveur. `leashes` : [{ memberId, ownerId }] du fichier DOG. */
export function buildAdminSnapshot(guildId, guild, shared, { leashes = [], now = Date.now(), refFor = consoleRef } = {}) {
  return assembleAdminSnapshot(guildId, guild, shared, readLocalAdmin(guildId, now, leashes), now, refFor);
}
