// Récents et favoris du menu /menu, par serveur, membre et bot. Seuls des chemins de
// commandes (« malus/ /perroquet ») sont gardés : jamais de valeurs d'options.
import { db } from "./database.js";

export const MAX_FAVORITES = 10;
export const MAX_RECENTS = 5;

db.exec(`
  CREATE TABLE IF NOT EXISTS command_panel_shortcuts (
    guild_id TEXT NOT NULL, user_id TEXT NOT NULL, scope TEXT NOT NULL, kind TEXT NOT NULL, path TEXT NOT NULL,
    used_at INTEGER NOT NULL, PRIMARY KEY (guild_id, user_id, scope, kind, path)
  );
`);

export function encodePath({ command, group = null, sub = null }) {
  return [command, group ?? "", sub ?? ""].join("/");
}

export function decodePath(path) {
  const [command, group, sub] = String(path ?? "").split("/");
  return { command: command || null, group: group || null, sub: sub || null };
}

export function listShortcuts(guildId, userId, scope) {
  const rows = (kind, limit) => db.prepare("SELECT path FROM command_panel_shortcuts WHERE guild_id=? AND user_id=? AND scope=? AND kind=? ORDER BY used_at DESC LIMIT ?")
    .all(guildId, userId, scope, kind, limit).map((row) => row.path);
  const favorites = rows("fav", MAX_FAVORITES);
  return { favorites, recents: rows("recent", MAX_RECENTS + MAX_FAVORITES).filter((path) => !favorites.includes(path)).slice(0, MAX_RECENTS) };
}

export function recordRecent(guildId, userId, scope, path, now = Date.now()) {
  db.prepare(`INSERT INTO command_panel_shortcuts(guild_id,user_id,scope,kind,path,used_at) VALUES(?,?,?,'recent',?,?)
    ON CONFLICT(guild_id,user_id,scope,kind,path) DO UPDATE SET used_at=excluded.used_at`).run(guildId, userId, scope, path, now);
  // Seuls les plus récents sont utiles : le reste est purgé.
  db.prepare(`DELETE FROM command_panel_shortcuts WHERE guild_id=? AND user_id=? AND scope=? AND kind='recent' AND path NOT IN (
    SELECT path FROM command_panel_shortcuts WHERE guild_id=? AND user_id=? AND scope=? AND kind='recent' ORDER BY used_at DESC LIMIT ?)`)
    .run(guildId, userId, scope, guildId, userId, scope, MAX_RECENTS + MAX_FAVORITES);
}

export function isFavorite(guildId, userId, scope, path) {
  return Boolean(db.prepare("SELECT 1 FROM command_panel_shortcuts WHERE guild_id=? AND user_id=? AND scope=? AND kind='fav' AND path=?").get(guildId, userId, scope, path));
}

/** Épingle ou désépingle. Retourne true si l'action est maintenant en favori. */
export function toggleFavorite(guildId, userId, scope, path, now = Date.now()) {
  if (isFavorite(guildId, userId, scope, path)) {
    db.prepare("DELETE FROM command_panel_shortcuts WHERE guild_id=? AND user_id=? AND scope=? AND kind='fav' AND path=?").run(guildId, userId, scope, path);
    return false;
  }
  const count = Number(db.prepare("SELECT COUNT(*) AS n FROM command_panel_shortcuts WHERE guild_id=? AND user_id=? AND scope=? AND kind='fav'").get(guildId, userId, scope).n);
  if (count >= MAX_FAVORITES) throw new Error(`Tu as déjà ${MAX_FAVORITES} favoris : retires-en un d'abord.`);
  db.prepare("INSERT INTO command_panel_shortcuts(guild_id,user_id,scope,kind,path,used_at) VALUES(?,?,?,'fav',?,?)").run(guildId, userId, scope, path, now);
  return true;
}
