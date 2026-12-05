// WHITELIST temporaire (/wl temp, décision 109) : le rôle est retiré tout seul à l'échéance.
// Une WHITELIST donnée avec /wl add n'a pas de ligne ici : elle reste jusqu'à /wl remove.
// Le retrait automatique ne donne jamais de droit : seul le sens « moins de privilèges » est automatique.
import { db } from "../../database.js";
import { parseDurationToSeconds } from "../../shared/sanctions.js";
import { recordSysPlusAudit } from "./audit.js";

export const TEMP_WHITELIST = Object.freeze({ minSeconds: 600, maxSeconds: 90 * 86_400 });

db.exec(`CREATE TABLE IF NOT EXISTS whitelist_temporary (
  guild_id TEXT NOT NULL, user_id TEXT NOT NULL, role_id TEXT NOT NULL, granted_by TEXT NOT NULL,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, user_id)
)`);

/** Durée saisie → secondes, ou erreur claire (10 min à 90 jours). */
export function whitelistSpan(duree) {
  const seconds = parseDurationToSeconds(duree);
  if (!seconds || seconds < TEMP_WHITELIST.minSeconds || seconds > TEMP_WHITELIST.maxSeconds) {
    throw new Error("Durée : de 10 min à 90 jours (ex. 30m, 2h, 1h30, 3j).");
  }
  return seconds;
}

export function trackTemporaryWhitelist({ guildId, userId, roleId, grantedBy, seconds }, now = Date.now()) {
  db.prepare("INSERT OR REPLACE INTO whitelist_temporary(guild_id,user_id,role_id,granted_by,created_at,expires_at) VALUES(?,?,?,?,?,?)")
    .run(guildId, userId, roleId, grantedBy, now, now + seconds * 1000);
  return now + seconds * 1000;
}

/** Retrait manuel ou passage en permanent : plus d'échéance. */
export function forgetTemporaryWhitelist(guildId, userId) {
  db.prepare("DELETE FROM whitelist_temporary WHERE guild_id=? AND user_id=?").run(guildId, userId);
}

export function temporaryWhitelistOf(guildId, userId) {
  return db.prepare("SELECT * FROM whitelist_temporary WHERE guild_id=? AND user_id=?").get(guildId, userId) ?? null;
}

/** Échéances du serveur : Map userId → expires_at (ms). */
export function temporaryWhitelistMap(guildId) {
  return new Map(db.prepare("SELECT user_id, expires_at FROM whitelist_temporary WHERE guild_id=?").all(guildId).map((row) => [row.user_id, row.expires_at]));
}

/** Passage périodique : retire les WHITELIST échues. `notify(guild, title, text)` écrit dans les logs staff. */
export async function runTemporaryWhitelist(client, { isAllowedGuild = () => true, now = Date.now(), notify = async () => {} } = {}) {
  let removed = 0;
  for (const row of db.prepare("SELECT * FROM whitelist_temporary WHERE expires_at <= ?").all(now)) {
    const guild = isAllowedGuild(row.guild_id) ? client.guilds.cache.get(row.guild_id) : null;
    if (!guild) continue;
    const member = await guild.members.fetch(row.user_id).catch(() => null);
    if (member?.roles?.cache?.has(row.role_id)) {
      try {
        await member.roles.remove(row.role_id, "Fin de la WHITELIST temporaire");
      } catch {
        continue; // Discord refuse (rôle déplacé, permissions) : on réessaie au prochain passage.
      }
    }
    forgetTemporaryWhitelist(row.guild_id, row.user_id);
    try { recordSysPlusAudit(row.guild_id, client.user?.id ?? "bot", "whitelist.expire", row.user_id, { roleId: row.role_id }); } catch { /* journal best effort */ }
    await notify(guild, "WHITELIST — fin automatique", `<@${row.user_id}> n'a plus la WHITELIST (durée écoulée).`).catch(() => {});
    removed += 1;
  }
  return { removed };
}
