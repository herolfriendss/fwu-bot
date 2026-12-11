// FDPDLAVOC — compléments d'accès aux vocaux privés (décision 122, OWNER 06/12).
//
//  • Accès temporaire : `/access membre durée:1h` (ou `=access @membre 1h`). À l'échéance,
//    l'accès individuel est retiré automatiquement. Durée de 1 minute à 7 jours.
//  • Liste des accès : `/accesliste` montre qui a un accès individuel au vocal où l'on se trouve,
//    avec l'échéance éventuelle.
//  • Amis permanents : `/amis ajouter|retirer|liste`. Quand le membre privatise son vocal (=pv),
//    ses amis reçoivent l'accès individuel (voir et rejoindre). La liste est propre au membre
//    et au serveur (jamais partagée entre serveurs), 25 amis au plus.
// Rien ici n'ouvre un vocal à @everyone : seuls des accès individuels sont écrits ou retirés.
import { PermissionFlagsBits } from "discord.js";
import { db as defaultDb } from "./database.js";

export const MAX_ACCESS_DURATION_MS = 7 * 24 * 60 * 60_000;
export const MAX_VOICE_FRIENDS = 25;
const UNIT_MS = { m: 60_000, min: 60_000, h: 3_600_000, j: 86_400_000, d: 86_400_000 };

export function ensureVoiceAccessExtrasTables(db = defaultDb) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS voice_access_expiries (
      guild_id TEXT NOT NULL, channel_id TEXT NOT NULL, member_id TEXT NOT NULL,
      granted_by TEXT NOT NULL, expires_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, channel_id, member_id)
    );
    CREATE TABLE IF NOT EXISTS voice_friends (
      guild_id TEXT NOT NULL, owner_id TEXT NOT NULL, friend_id TEXT NOT NULL, added_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, owner_id, friend_id)
    );
  `);
}

/** Pur : "30m", "2h", "1j", "1d", "90min" → millisecondes ; vide → null ; invalide → Error. */
export function parseAccessDuration(raw) {
  const text = String(raw ?? "").trim().toLowerCase();
  if (!text) return null;
  const match = text.match(/^(\d{1,4})\s*(min|m|h|j|d)$/);
  if (!match) throw new Error("Durée invalide : écris par exemple `30m`, `2h` ou `1j` (7 jours au plus).");
  const ms = Number(match[1]) * UNIT_MS[match[2]];
  if (ms < 60_000 || ms > MAX_ACCESS_DURATION_MS) throw new Error("Durée hors limites : de 1 minute à 7 jours.");
  return ms;
}

// ------------------------------------------------------------------ accès temporaires
export function scheduleAccessExpiry({ guildId, channelId, memberId, grantedBy, expiresAt }, { db = defaultDb } = {}) {
  ensureVoiceAccessExtrasTables(db);
  db.prepare(`INSERT INTO voice_access_expiries(guild_id, channel_id, member_id, granted_by, expires_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(guild_id, channel_id, member_id) DO UPDATE SET granted_by=excluded.granted_by, expires_at=excluded.expires_at`)
    .run(String(guildId), String(channelId), String(memberId), String(grantedBy), Number(expiresAt));
}

export function clearAccessExpiry({ guildId, channelId, memberId }, { db = defaultDb } = {}) {
  ensureVoiceAccessExtrasTables(db);
  db.prepare("DELETE FROM voice_access_expiries WHERE guild_id=? AND channel_id=? AND member_id=?").run(String(guildId), String(channelId), String(memberId));
}

export function accessExpiriesFor(guildId, channelId, { db = defaultDb } = {}) {
  ensureVoiceAccessExtrasTables(db);
  return new Map(db.prepare("SELECT member_id, expires_at FROM voice_access_expiries WHERE guild_id=? AND channel_id=?")
    .all(String(guildId), String(channelId)).map((row) => [row.member_id, Number(row.expires_at)]));
}

export function dueAccessExpiries(now = Date.now(), { db = defaultDb, limit = 50 } = {}) {
  ensureVoiceAccessExtrasTables(db);
  return db.prepare("SELECT guild_id AS guildId, channel_id AS channelId, member_id AS memberId, expires_at AS expiresAt FROM voice_access_expiries WHERE expires_at <= ? ORDER BY expires_at LIMIT ?")
    .all(now, limit).map((row) => ({ ...row }));
}

/**
 * Retire les accès arrivés à échéance. Seul l'accès individuel du membre est remis à neutre
 * (voir / rejoindre) ; une ligne dont le serveur ou le salon a disparu est simplement oubliée.
 */
export async function sweepVoiceAccessExpiries(client, { now = Date.now(), db = defaultDb } = {}) {
  let removed = 0;
  for (const due of dueAccessExpiries(now, { db })) {
    const guild = client?.guilds?.cache?.get?.(due.guildId) ?? null;
    if (!guild) {
      // Serveur servi par un autre processus ou quitté : on ne touche à rien, la ligne reste
      // pour le processus concerné, sauf si elle est très ancienne (plus d'un jour de retard).
      if (due.expiresAt < now - 86_400_000) clearAccessExpiry(due, { db });
      continue;
    }
    const channel = await guild.channels.fetch(due.channelId).catch(() => null);
    if (channel?.permissionOverwrites?.edit) {
      const ok = await channel.permissionOverwrites.edit(due.memberId, { ViewChannel: null, Connect: null }, "Accès vocal temporaire terminé")
        .then(() => true).catch(() => false);
      if (ok) removed += 1;
    }
    clearAccessExpiry(due, { db });
  }
  return removed;
}

// ------------------------------------------------------------------ liste des accès
const CONNECT = PermissionFlagsBits.Connect;
const MEMBER_OVERWRITE = 1;

/** Pur : membres ayant un accès individuel (Connect autorisé) parmi les permissions du salon. */
export function individualAccessIds(overwrites, { exclude = [] } = {}) {
  const skip = new Set(exclude.filter(Boolean));
  const ids = [];
  for (const overwrite of overwrites ?? []) {
    if (Number(overwrite?.type) !== MEMBER_OVERWRITE || skip.has(overwrite.id)) continue;
    let allow;
    try { allow = BigInt(overwrite.allow?.bitfield ?? overwrite.allow ?? 0); } catch { continue; }
    if ((allow & CONNECT) === CONNECT) ids.push(overwrite.id);
  }
  return ids;
}

/**
 * Pur : membres dont `/access reset` retire l'accès individuel (décision 173). Ce sont les accès
 * individuels du salon, sauf le bot, l'auteur et le propriétaire du vocal privé : on ne retire que
 * « Voir » et « Se connecter », comme `/access remove`, sans toucher aux autres permissions.
 */
export function accessResetTargets(overwrites, { botId = null, actorId = null, ownerId = null } = {}) {
  return individualAccessIds(overwrites, { exclude: [botId, actorId, ownerId] });
}

/** Pur : texte de /accesliste. `expiries` : Map(memberId → échéance en ms). */
export function formatAccessList(channelName, ids, expiries = new Map()) {
  if (!ids.length) return `🔐 Personne n'a d'accès individuel à **${channelName}** pour l'instant. Donne-en un avec \`/access\`.`;
  const lines = ids.slice(0, 40).map((id) => {
    const until = expiries.get(id);
    return `• <@${id}>${until ? ` — jusqu'à <t:${Math.floor(until / 1000)}:R>` : " — permanent"}`;
  });
  return [`🔐 **Accès individuels à ${channelName}** (${ids.length})`, ...lines, ids.length > 40 ? `… et ${ids.length - 40} autre(s).` : null]
    .filter(Boolean).join("\n");
}

// ------------------------------------------------------------------ amis permanents
export function listVoiceFriends(guildId, ownerId, { db = defaultDb } = {}) {
  ensureVoiceAccessExtrasTables(db);
  return db.prepare("SELECT friend_id FROM voice_friends WHERE guild_id=? AND owner_id=? ORDER BY added_at")
    .all(String(guildId), String(ownerId)).map((row) => row.friend_id);
}

/** Retourne "added" | "already" | "full" | "self". */
export function addVoiceFriend(guildId, ownerId, friendId, { db = defaultDb, now = Date.now() } = {}) {
  ensureVoiceAccessExtrasTables(db);
  if (String(ownerId) === String(friendId)) return "self";
  const friends = listVoiceFriends(guildId, ownerId, { db });
  if (friends.includes(String(friendId))) return "already";
  if (friends.length >= MAX_VOICE_FRIENDS) return "full";
  db.prepare("INSERT INTO voice_friends(guild_id, owner_id, friend_id, added_at) VALUES (?, ?, ?, ?)").run(String(guildId), String(ownerId), String(friendId), now);
  return "added";
}

export function removeVoiceFriend(guildId, ownerId, friendId, { db = defaultDb } = {}) {
  ensureVoiceAccessExtrasTables(db);
  return Number(db.prepare("DELETE FROM voice_friends WHERE guild_id=? AND owner_id=? AND friend_id=?").run(String(guildId), String(ownerId), String(friendId)).changes) > 0;
}

/** Après =pv : donne l'accès individuel (voir + rejoindre) aux amis du propriétaire encore sur le serveur. */
export async function applyVoiceFriends(channel, ownerId, { botId = null, db = defaultDb } = {}) {
  const friends = listVoiceFriends(channel.guild.id, ownerId, { db });
  let granted = 0;
  for (const friendId of friends) {
    if (friendId === botId) continue;
    const member = await channel.guild.members.fetch(friendId).catch(() => null);
    if (!member || member.user?.bot) continue;
    const ok = await channel.permissionOverwrites.edit(member, { ViewChannel: true, Connect: true }, `Ami permanent de ${ownerId} (vocal privé)`)
      .then(() => true).catch(() => false);
    if (ok) granted += 1;
  }
  return granted;
}

/** Texte de =amis / /amis. `action` : ajouter | retirer | liste. */
export function voiceFriendsReply({ guildId, ownerId, action, friendId = null, friendIsBot = false }, options = {}) {
  if (action === "liste") {
    const friends = listVoiceFriends(guildId, ownerId, options);
    return friends.length
      ? `🤝 **Tes amis vocaux** (${friends.length}/${MAX_VOICE_FRIENDS}) : ${friends.map((id) => `<@${id}>`).join(", ")}\nIls reçoivent l'accès à ton vocal dès que tu le passes en privé.`
      : "🤝 Ta liste d'amis vocaux est vide. Ajoute quelqu'un avec `/amis ajouter`.";
  }
  if (!friendId) return "Choisis un membre.";
  if (action === "ajouter") {
    if (friendIsBot) return "Un bot ne peut pas être ajouté.";
    const result = addVoiceFriend(guildId, ownerId, friendId, options);
    if (result === "self") return "Tu as toujours accès à tes propres vocaux.";
    if (result === "already") return `ℹ️ <@${friendId}> est déjà dans tes amis vocaux.`;
    if (result === "full") return `Limite atteinte (${MAX_VOICE_FRIENDS} amis). Retire d'abord quelqu'un.`;
    return `✅ <@${friendId}> recevra l'accès à ton vocal chaque fois que tu le passes en privé.`;
  }
  if (action === "retirer") {
    return removeVoiceFriend(guildId, ownerId, friendId, options)
      ? `✅ <@${friendId}> n'est plus dans tes amis vocaux (les accès déjà donnés restent jusqu'à \`/unaccess\`).`
      : `ℹ️ <@${friendId}> n'était pas dans tes amis vocaux.`;
  }
  return "Action inconnue : ajouter, retirer ou liste.";
}
