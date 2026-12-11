// Rôles perso : modèles prêts, durée (permanent ou temporaire) et expiration (décision OWNER Q6, 156).
//
// Un modèle ne change que la couleur et l'icône émoji : jamais le nom, jamais une permission.
// Durée : permanent par défaut. Le propriétaire peut rendre son rôle temporaire (7, 30 ou 90 jours) ;
// si un SYS+ ou l'OWNER a fixé la durée, seul le staff peut la changer. À l'échéance, le rôle est
// supprimé (il n'appartient qu'à ce membre et n'a aucune permission) et ses données effacées.
import { db } from "../../database.js";

export const ROLE_TEMPLATES = Object.freeze([
  { key: "royal", label: "Royal", emoji: "👑", color: "#FFC107" },
  { key: "flamme", label: "Flamme", emoji: "🔥", color: "#E53935" },
  { key: "glace", label: "Glace", emoji: "❄️", color: "#64B5F6" },
  { key: "nature", label: "Nature", emoji: "🌿", color: "#00A86B" },
  { key: "nuit", label: "Nuit", emoji: "🌙", color: "#1A237E" },
  { key: "bonbon", label: "Bonbon", emoji: "🍬", color: "#FF66CC" },
  { key: "mystique", label: "Mystique", emoji: "🔮", color: "#8E24AA" },
  { key: "eclair", label: "Éclair", emoji: "⚡", color: "#FFEB3B" },
  { key: "ocean", label: "Océan", emoji: "🌊", color: "#00BCD4" },
  { key: "sobre", label: "Sobre (sans icône)", emoji: null, color: "#9E9E9E" },
].map((template) => Object.freeze(template)));

export function templateByKey(key) {
  return ROLE_TEMPLATES.find((template) => template.key === key) ?? null;
}

/**
 * Pur : ce qu'un modèle change sur le rôle. Sans icônes de rôle (boost 2), seule la couleur change.
 * Aucune permission, jamais : `permissions: []` est toujours renvoyé.
 */
export function templateEdit(template, { roleIcons = false } = {}) {
  if (!template) throw new Error("Modèle inconnu.");
  const edit = { color: Number.parseInt(template.color.slice(1), 16), permissions: [] };
  if (roleIcons) { edit.unicodeEmoji = template.emoji; edit.icon = null; }
  return edit;
}

export const DURATION_CHOICES = Object.freeze([
  { value: "permanent", label: "Permanent", days: null },
  { value: "7j", label: "7 jours", days: 7 },
  { value: "30j", label: "30 jours", days: 30 },
  { value: "90j", label: "90 jours", days: 90 },
]);

/** Pur : « permanent » → null ; « 7j », « 30j », « 90j » → échéance en ms. */
export function expiryFor(value, now = Date.now()) {
  const choice = DURATION_CHOICES.find((entry) => entry.value === value);
  if (!choice) throw new Error("Durée inconnue : permanent, 7j, 30j ou 90j.");
  return choice.days === null ? null : now + choice.days * 86_400_000;
}

// Même schéma que member-roles.js et personal-role-panel.js (l'ordre d'import ne compte pas), puis
// deux colonnes additives : rien n'est supprimé ni réécrit.
db.exec(`
  CREATE TABLE IF NOT EXISTS sysplus_member_roles (
    guild_id TEXT NOT NULL, member_id TEXT NOT NULL, role_id TEXT NOT NULL, created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (guild_id, member_id)
  );
  CREATE TABLE IF NOT EXISTS personal_role_protection (
    guild_id TEXT NOT NULL, role_id TEXT NOT NULL, owner_id TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
    name TEXT NOT NULL, color INTEGER NOT NULL, icon TEXT, updated_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, role_id)
  );
`);
const columns = db.prepare("PRAGMA table_info(sysplus_member_roles)").all().map((column) => column.name);
if (!columns.includes("expires_at")) db.exec("ALTER TABLE sysplus_member_roles ADD COLUMN expires_at INTEGER");
if (!columns.includes("expiry_set_by")) db.exec("ALTER TABLE sysplus_member_roles ADD COLUMN expiry_set_by TEXT");

export function personalRoleExpiry(guildId, memberId) {
  const row = db.prepare("SELECT expires_at, expiry_set_by FROM sysplus_member_roles WHERE guild_id=? AND member_id=?").get(String(guildId), String(memberId));
  return row ? { expiresAt: row.expires_at === null ? null : Number(row.expires_at), setBy: row.expiry_set_by ?? null } : null;
}

/**
 * Fixe la durée du rôle perso d'un membre. `byStaff` : SYS+ ou OWNER (vérifié par l'appelant).
 * Le propriétaire ne peut pas changer une durée fixée par le staff.
 */
export function setPersonalRoleExpiry({ guildId, memberId, actorId, value, byStaff = false, now = Date.now() }) {
  const current = personalRoleExpiry(guildId, memberId);
  if (!current) throw new Error("Ce membre n'a pas de rôle perso.");
  if (!byStaff && current.setBy && current.setBy !== String(memberId)) throw new Error("La durée de ton rôle a été fixée par le staff : demande-lui de la changer.");
  const expiresAt = expiryFor(value, now);
  db.prepare("UPDATE sysplus_member_roles SET expires_at=?, expiry_set_by=?, updated_at=? WHERE guild_id=? AND member_id=?")
    .run(expiresAt, expiresAt === null ? null : String(actorId), now, String(guildId), String(memberId));
  return expiresAt;
}

export function dueExpiredPersonalRoles(now = Date.now(), limit = 25) {
  return db.prepare("SELECT guild_id, member_id, role_id FROM sysplus_member_roles WHERE expires_at IS NOT NULL AND expires_at<=? ORDER BY expires_at LIMIT ?").all(now, limit);
}

export function forgetPersonalRole(guildId, memberId, roleId) {
  db.prepare("DELETE FROM sysplus_member_roles WHERE guild_id=? AND member_id=?").run(String(guildId), String(memberId));
  db.prepare("DELETE FROM personal_role_protection WHERE guild_id=? AND role_id=?").run(String(guildId), String(roleId));
}

/**
 * Supprime les rôles perso arrivés à échéance. Un rôle que le bot ne peut plus gérer (placé au-dessus
 * de lui) n'est pas touché et l'erreur est signalée ; seules les guildes servies sont traitées.
 */
export async function sweepExpiredPersonalRoles(client, { now = Date.now(), allowedGuild = () => true, record = () => {} } = {}) {
  let removed = 0;
  for (const row of dueExpiredPersonalRoles(now)) {
    const guild = client.guilds?.cache?.get?.(row.guild_id);
    if (!guild || !allowedGuild(row.guild_id)) continue;
    const role = await guild.roles.fetch(row.role_id).catch(() => null);
    if (role && role.editable === false) { record("personal_role_expiry_error"); continue; }
    if (role) {
      const deleted = await role.delete("Rôle perso temporaire arrivé à échéance").then(() => true).catch(() => false);
      if (!deleted) { record("personal_role_expiry_error"); continue; }
    }
    forgetPersonalRole(row.guild_id, row.member_id, row.role_id);
    record("personal_role_expired");
    removed += 1;
  }
  return removed;
}
