// Vocales privées : mode détection, co-hôtes, révocation, historique (décision OWNER Q4, 155).
//
// Deux modes, choisis par le propriétaire de la vocale :
// - « attente » (historique) : Connect refusé à @everyone ; on demande l'accès par =demandevocal ou
//   par le bouton du chat de la vocale ;
// - « detection » : Discord doit laisser entrer pour que le bot voie l'arrivée. Toute personne non
//   autorisée est déconnectée aussitôt et une demande Accepter / Refuser part au propriétaire.
//   La vocale n'est jamais rendue publique : personne de non autorisé n'y reste, et un accès accepté
//   est individuel (rien à voir avec /access all).
// Seuls le propriétaire de la vocale, ses co-hôtes et l'OWNER configuré décident.
import { PermissionFlagsBits as P } from "discord.js";
import { db } from "./database.js";
import { parsePndOwnerId } from "./pnd-owner-policy.js";
import { isTier0Protected } from "./tier0-shield.js";

export const MAX_COHOSTS = 5;
export const DETECTION_NOTICE_MS = 2 * 60_000;
const SNOWFLAKE = /^\d{5,25}$/;

export function privateVoiceRow(guildId, channelId) {
  return db.prepare("SELECT guild_id,channel_id,owner_user_id,mode,source FROM voice_private_channels WHERE guild_id=? AND channel_id=? AND active=1")
    .get(String(guildId), String(channelId)) ?? null;
}

export function listCohosts(guildId, channelId) {
  return db.prepare("SELECT user_id,added_by,created_at FROM voice_private_cohosts WHERE guild_id=? AND channel_id=? ORDER BY created_at")
    .all(String(guildId), String(channelId));
}

export function isCohost(guildId, channelId, userId) {
  return Boolean(db.prepare("SELECT 1 FROM voice_private_cohosts WHERE guild_id=? AND channel_id=? AND user_id=?")
    .get(String(guildId), String(channelId), String(userId)));
}

/** Décider d'une demande, révoquer, voir l'historique : propriétaire, co-hôte ou OWNER configuré. */
export function canDecidePrivateVoice(actorId, row, env = process.env) {
  if (!actorId || !row) return false;
  if (actorId === row.owner_user_id || actorId === parsePndOwnerId(env.PND_OWNER_DISCORD_ID)) return true;
  return isCohost(row.guild_id, row.channel_id, actorId);
}

/** Changer le mode et nommer les co-hôtes : propriétaire ou OWNER configuré (un co-hôte n'en nomme pas). */
export function canConfigurePrivateVoice(actorId, row, env = process.env) {
  return Boolean(actorId && row && (actorId === row.owner_user_id || actorId === parsePndOwnerId(env.PND_OWNER_DISCORD_ID)));
}

export function addCohost({ row, actorId, target, now = Date.now(), env = process.env }) {
  if (!canConfigurePrivateVoice(actorId, row, env)) throw new Error("⛔ Seul le propriétaire de la vocale nomme ses co-hôtes.");
  if (!target || !SNOWFLAKE.test(String(target.id))) throw new Error("Membre introuvable.");
  if (target.user?.bot) throw new Error("Un bot ne peut pas être co-hôte.");
  if (target.id === row.owner_user_id) throw new Error("Le propriétaire est déjà responsable de sa vocale.");
  const count = listCohosts(row.guild_id, row.channel_id).length;
  if (!isCohost(row.guild_id, row.channel_id, target.id) && count >= MAX_COHOSTS) throw new Error(`Limite atteinte : ${MAX_COHOSTS} co-hôtes par vocale.`);
  db.prepare(`INSERT INTO voice_private_cohosts(guild_id,channel_id,user_id,added_by,created_at) VALUES(?,?,?,?,?)
    ON CONFLICT(guild_id,channel_id,user_id) DO NOTHING`).run(row.guild_id, row.channel_id, target.id, actorId, now);
}

export function removeCohost({ row, actorId, targetId, env = process.env }) {
  if (!canConfigurePrivateVoice(actorId, row, env)) throw new Error("⛔ Seul le propriétaire de la vocale retire ses co-hôtes.");
  return Number(db.prepare("DELETE FROM voice_private_cohosts WHERE guild_id=? AND channel_id=? AND user_id=?")
    .run(row.guild_id, row.channel_id, String(targetId)).changes) > 0;
}

export function clearCohosts(guildId, channelId) {
  db.prepare("DELETE FROM voice_private_cohosts WHERE guild_id=? AND channel_id=?").run(String(guildId), String(channelId));
}

function overwriteConnect(overwrite) {
  if (!overwrite) return null;
  if (overwrite.deny?.has?.(P.Connect)) return false;
  if (overwrite.allow?.has?.(P.Connect)) return true;
  return null;
}

/**
 * Personne autorisée à rester dans une vocale privée en mode détection. Un refus individuel (blocage)
 * l'emporte toujours, comme dans Discord. @everyone ne compte jamais : en mode détection il laisse
 * entrer, ce n'est pas une autorisation.
 */
/** Permission Discord native Administrator (jamais déduite d'un nom ou d'un rôle FWU). */
export function hasNativeAdministrator(member) {
  return Boolean(member?.permissions?.has?.(P.Administrator));
}

/** L'exemption Administrator change-t-elle le résultat ? (administrateur visé par un refus individuel) */
export function adminDetectionExemption({ channel, member }) {
  return hasNativeAdministrator(member) && overwriteConnect(channel?.permissionOverwrites?.cache?.get?.(member?.id)) === false;
}

export function isAuthorizedInPrivateVoice({ channel, member, row, env = process.env }) {
  if (!channel || !member || !row) return false;
  const cache = channel.permissionOverwrites?.cache;
  // L'OWNER configuré et le propriétaire du serveur sont intouchables (hiérarchie FWU) : ils passent
  // avant tout refus individuel, un Connect refusé ne doit jamais les faire déconnecter.
  if (member.id === parsePndOwnerId(env.PND_OWNER_DISCORD_ID) || member.id === channel.guild?.ownerId) return true;
  // Décision 170 : la permission Discord native Administrator passe aussi avant un refus individuel,
  // comme Discord le fait déjà en salle d'attente. Les rôles ADMIN / ADMIN+ de FWU n'en bénéficient pas.
  if (hasNativeAdministrator(member)) return true;
  const own = overwriteConnect(cache?.get?.(member.id));
  if (own === false) return false;
  if (member.user?.bot) return true;
  if (member.id === row.owner_user_id) return true;
  if (isCohost(row.guild_id, row.channel_id, member.id)) return true;
  if (own === true) return true;
  for (const roleId of member.roles?.cache?.keys?.() ?? []) {
    if (roleId === channel.guild?.id) continue;
    if (overwriteConnect(cache?.get?.(roleId)) === true) return true;
  }
  return false;
}

/** Bascule le mode : seul @everyone change (Connect autorisé en détection, refusé en attente). */
export async function setPrivateVoiceMode({ channel, row, mode, actorId, now = Date.now(), env = process.env }) {
  if (!["attente", "detection"].includes(mode)) throw new Error("Mode inconnu : `attente` ou `detection`.");
  if (!canConfigurePrivateVoice(actorId, row, env)) throw new Error("⛔ Seul le propriétaire de la vocale change son mode.");
  if (row.mode === mode) return false;
  await channel.permissionOverwrites.edit(channel.guild.id, { Connect: mode === "detection" }, `Vocale privée : mode ${mode} (${actorId})`);
  db.prepare("UPDATE voice_private_channels SET mode=?,updated_at=? WHERE guild_id=? AND channel_id=? AND active=1")
    .run(mode, now, row.guild_id, row.channel_id);
  return true;
}

export function privateVoiceHistory(guildId, channelId, limit = 10) {
  return db.prepare(`SELECT requester_id,status,decided_by,decision_note,created_at,decided_at FROM voice_access_requests
    WHERE guild_id=? AND channel_id=? ORDER BY created_at DESC LIMIT ?`).all(String(guildId), String(channelId), limit);
}

const lastNotice = new Map();

/**
 * Arrivée dans une vocale privée en mode détection. Renvoie true si la personne a été déconnectée.
 * `requestAccess(member, channel)` publie la demande (le flux existant, avec ses délais anti-spam) ;
 * il n'est appelé qu'une fois par personne et par vocale toutes les DETECTION_NOTICE_MS.
 */
export async function handlePrivateVoiceJoin(oldState, newState, { requestAccess, env = process.env, now = Date.now(), record = () => {}, audit = () => {}, isTier0 = isTier0Protected } = {}) {
  const channel = newState?.channel;
  const member = newState?.member;
  if (!channel || !member || oldState?.channelId === newState.channelId) return false;
  const row = privateVoiceRow(channel.guild.id, channel.id);
  if (!row || row.mode !== "detection") return false;
  if (isAuthorizedInPrivateVoice({ channel, member, row, env })) {
    if (adminDetectionExemption({ channel, member })) {
      // Journalisé : un refus individuel existe mais la permission Administrator l'emporte (décision 170).
      record("private_voice_detection_admin_exempt");
      await Promise.resolve().then(() => audit(channel.guild, "🛡️ Vocale privée : administrateur laissé en place",
        `Membre : <@${member.id}>\nVocale : <#${channel.id}>\nUn refus individuel « Se connecter » le vise, mais la permission Discord Administrator l'emporte (mode détection). Aucun autre droit n'est accordé, la hiérarchie du serveur est inchangée.`, 0xf59e0b)).catch(() => {});
    }
    return false;
  }
  // Palier 0 intouchable par les actions automatiques assimilables à une exclusion (décision 171) :
  // il n'est pas déconnecté, sans recevoir aucun droit ; seul ce cas (qui change le résultat) est journalisé.
  // Une erreur de lecture du palier laisse le comportement normal (déconnexion).
  if (await Promise.resolve().then(() => isTier0(member, env)).catch(() => false)) {
    record("private_voice_detection_tier0_exempt");
    await Promise.resolve().then(() => audit(channel.guild, "🛡️ Vocale privée : palier 0 laissé en place",
      `Membre : <@${member.id}>\nVocale : <#${channel.id}>\nNon autorisé dans cette vocale, mais le palier 0 n'est jamais exclu automatiquement (mode détection). Aucune permission n'est modifiée ni accordée, aucun accès aux autres vocales.`, 0xf59e0b)).catch(() => {});
    return false;
  }
  const disconnected = await member.voice?.disconnect?.("Vocale privée : accès non autorisé, demande envoyée au propriétaire")
    .then(() => true).catch(() => false);
  record(disconnected ? "private_voice_detection_disconnect" : "private_voice_detection_disconnect_failed");
  const key = `${channel.guild.id}:${channel.id}:${member.id}`;
  const last = lastNotice.get(key);
  if (last !== undefined && now - last < DETECTION_NOTICE_MS) return disconnected;
  lastNotice.set(key, now);
  if (lastNotice.size > 5000) for (const [k, at] of lastNotice) if (now - at > DETECTION_NOTICE_MS) lastNotice.delete(k);
  await Promise.resolve().then(() => requestAccess?.(member, channel)).catch(() => {});
  return disconnected;
}

export function resetDetectionNotices() {
  lastNotice.clear();
}
