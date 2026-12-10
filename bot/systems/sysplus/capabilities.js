// Capacités SYS+ individuelles (décision 131, mission 02).
//
// SYS+ n'est pas un rôle d'administration : chaque outil spécialisé est une capacité que
// l'OWNER peut RETIRER à un membre ou à un rôle (/sysp config capacites). Par défaut rien
// n'est retiré : le comportement d'avant est conservé tant que l'OWNER ne restreint rien.
// Une restriction s'applique à toute personne qui la porte (membre ou rôle), aux commandes
// slash comme aux commandes à préfixe. L'OWNER configuré n'est jamais restreint.
// Une capacité ne DONNE jamais rien : ce module ne fait que refuser.
import { db as defaultDb } from "../../database.js";

export const SYSPLUS_CAPABILITIES = Object.freeze({
  dog: { label: "DOG (laisse)", commands: ["dog", "dogall", "undog", "undogall", "doginfo"] },
  wouaf: { label: "WOUAF", commands: ["wouaf", "waouf"] },
  menotte: { label: "MENOTTE", commands: ["menotte", "unmenotte", "menotteinfo", "demenotte"] },
  wakeup: { label: "WAKEUP", commands: ["wakeup"] },
  lockname: { label: "LOCKNAME", commands: ["lockname", "unlockname"] },
  antimove: { label: "Anti-Move", commands: ["anti-moove", "antimove", "antimoove"] },
  garde: { label: "GARDE", commands: ["garde"] },
  tipeu: { label: "TIPEU", commands: ["tipeu", "untipeu"] },
  malus: { label: "Malus", commands: ["malus"] },
  webhooks: { label: "Webhooks", commands: ["webhook", "webhooks"] },
});

const COMMAND_TO_CAPABILITY = new Map(
  Object.entries(SYSPLUS_CAPABILITIES).flatMap(([key, { commands }]) => commands.map((name) => [name, key])),
);

export function capabilityForCommand(commandName) {
  return COMMAND_TO_CAPABILITY.get(String(commandName ?? "").toLowerCase()) ?? null;
}

export function isCapability(key) {
  return Object.hasOwn(SYSPLUS_CAPABILITIES, key);
}

const SCHEMA = `CREATE TABLE IF NOT EXISTS sysplus_capability_denials (
  guild_id TEXT NOT NULL, capability TEXT NOT NULL, subject_type TEXT NOT NULL CHECK (subject_type IN ('member','role')),
  subject_id TEXT NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, capability, subject_type, subject_id))`;

let database = null;
function store() {
  if (!database) { defaultDb.exec(SCHEMA); database = defaultDb; }
  return database;
}

/** Tests : base SQLite dédiée. */
export function setCapabilityDbForTests(db) {
  database = db;
  if (db) db.exec(SCHEMA);
}

function checkSubject(subjectType, subjectId) {
  if (subjectType !== "member" && subjectType !== "role") throw new Error("Cible invalide : membre ou rôle.");
  if (!/^\d{15,22}$/.test(String(subjectId ?? ""))) throw new Error("Identifiant Discord invalide.");
}

export function denyCapability({ guildId, capability, subjectType, subjectId, actorId, now = Date.now() }) {
  if (!isCapability(capability)) throw new Error("Capacité inconnue.");
  checkSubject(subjectType, subjectId);
  const result = store().prepare(`INSERT OR IGNORE INTO sysplus_capability_denials(guild_id, capability, subject_type, subject_id, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?)`).run(String(guildId), capability, subjectType, String(subjectId), String(actorId), now);
  return result.changes > 0;
}

export function restoreCapability({ guildId, capability, subjectType, subjectId }) {
  if (!isCapability(capability)) throw new Error("Capacité inconnue.");
  checkSubject(subjectType, subjectId);
  const result = store().prepare("DELETE FROM sysplus_capability_denials WHERE guild_id = ? AND capability = ? AND subject_type = ? AND subject_id = ?")
    .run(String(guildId), capability, subjectType, String(subjectId));
  return result.changes > 0;
}

export function listCapabilityDenials(guildId) {
  return store().prepare("SELECT capability, subject_type AS subjectType, subject_id AS subjectId, created_by AS createdBy, created_at AS createdAt FROM sysplus_capability_denials WHERE guild_id = ? ORDER BY capability, subject_type, subject_id")
    .all(String(guildId)).map((row) => ({ ...row }));
}

/** Pur : la capacité est-elle retirée à ce membre (directement ou par un de ses rôles) ? */
export function capabilityDenied(denials, { capability, memberId, roleIds = [] }) {
  const roles = new Set(roleIds.map(String));
  return denials.some((row) => row.capability === capability
    && ((row.subjectType === "member" && row.subjectId === String(memberId)) || (row.subjectType === "role" && roles.has(row.subjectId))));
}

/**
 * Refus à afficher, ou null. Ne lit la base que pour les commandes rattachées à une capacité.
 * Une base illisible ne bloque pas (le comportement d'avant ce module est conservé) : les autres
 * portes (paliers, hiérarchie, quotas, gel) restent en place et échouent de façon sûre.
 */
export function capabilityRefusal({ guildId, member, commandName, ownerId = null }) {
  const capability = capabilityForCommand(commandName);
  if (!capability || !guildId || !member?.id) return null;
  if (ownerId && member.id === ownerId) return null;
  let denials;
  try { denials = listCapabilityDenials(guildId); } catch { return null; }
  if (!denials.length) return null;
  const roleIds = Array.isArray(member.roles) ? member.roles.map(String) : [...(member.roles?.cache?.keys?.() ?? [])];
  if (!capabilityDenied(denials, { capability, memberId: member.id, roleIds })) return null;
  return `⛔ La capacité **${SYSPLUS_CAPABILITIES[capability].label}** t'a été retirée par l'OWNER sur ce serveur.`;
}

export function formatCapabilityDenials(denials) {
  if (!denials.length) return "Aucune capacité retirée : chaque SYS+ garde tous ses outils.";
  return denials.map((row) => `• **${SYSPLUS_CAPABILITIES[row.capability]?.label ?? row.capability}** retirée à ${row.subjectType === "role" ? `<@&${row.subjectId}>` : `<@${row.subjectId}>`}`).join("\n");
}
