// SUCK ME — délégation de /rank par l'OWNER (décision 121, 06/12).
//
// L'OWNER configuré peut autoriser un membre précis à utiliser /rank sur un serveur
// (/rankacces donner|retirer|liste). Un délégué :
//   • ne donne que des rôles ordinaires : la garde centrale (role-grant-guard.js) refuse
//     toujours SYS+, ADMIN+, WHITELIST, les rôles de palier et les rôles à permissions ;
//   • reste soumis à la hiérarchie (rôle et membre sous son rôle le plus haut) ;
//   • est isolé par serveur : une délégation sur un serveur ne vaut rien ailleurs.
// Seul l'OWNER configuré (PND_OWNER_DISCORD_ID) gère la liste ; jamais la propriété du
// serveur, Administrateur, SYS+ ou ADMIN+.
import { db as defaultDb } from "./database.js";

export const MAX_RANK_DELEGATES = 10;

export function ensureRankDelegatesTable(db = defaultDb) {
  db.exec(`CREATE TABLE IF NOT EXISTS rank_delegates (
    guild_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    granted_by TEXT NOT NULL,
    granted_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, member_id)
  )`);
}

export function isRankDelegate(guildId, memberId, { db = defaultDb } = {}) {
  if (!guildId || !memberId) return false;
  ensureRankDelegatesTable(db);
  return Boolean(db.prepare("SELECT 1 FROM rank_delegates WHERE guild_id=? AND member_id=?").get(String(guildId), String(memberId)));
}

export function listRankDelegates(guildId, { db = defaultDb } = {}) {
  ensureRankDelegatesTable(db);
  return db.prepare("SELECT member_id AS memberId, granted_by AS grantedBy, granted_at AS grantedAt FROM rank_delegates WHERE guild_id=? ORDER BY granted_at")
    .all(String(guildId)).map((row) => ({ ...row }));
}

/** Ajoute un délégué. Retourne "added" | "already" | "full". */
export function addRankDelegate(guildId, memberId, actorId, { db = defaultDb, now = Date.now() } = {}) {
  ensureRankDelegatesTable(db);
  if (isRankDelegate(guildId, memberId, { db })) return "already";
  if (listRankDelegates(guildId, { db }).length >= MAX_RANK_DELEGATES) return "full";
  db.prepare("INSERT INTO rank_delegates(guild_id, member_id, granted_by, granted_at) VALUES (?, ?, ?, ?)")
    .run(String(guildId), String(memberId), String(actorId), now);
  return "added";
}

export function removeRankDelegate(guildId, memberId, { db = defaultDb } = {}) {
  ensureRankDelegatesTable(db);
  return Number(db.prepare("DELETE FROM rank_delegates WHERE guild_id=? AND member_id=?").run(String(guildId), String(memberId)).changes) > 0;
}
