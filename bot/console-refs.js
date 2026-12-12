// Références opaques pour la console du site (décision 185).
// L'instantané envoyé au site ne contient aucun identifiant Discord. Pour qu'un bouton « Lever » vise
// la bonne ligne, chaque ligne porte une référence HMAC calculée avec une clé qui ne quitte jamais le
// VPS (table console_ref_key de la base SQLite commune à tous les bots). Le bot qui exécute l'ordre
// recalcule la référence de ses propres lignes et retrouve le membre ; une référence inconnue ou
// périmée ne correspond à rien et l'ordre est refusé.
import { createHmac, randomBytes } from "node:crypto";
import { db as defaultDb } from "./database.js";

export const REF_KINDS = Object.freeze(["blr", "tempban", "menotte", "leash"]);

const keys = new WeakMap();
export function consoleRefKey(db = defaultDb) {
  const cached = keys.get(db);
  if (cached) return cached;
  db.exec("CREATE TABLE IF NOT EXISTS console_ref_key (id INTEGER PRIMARY KEY CHECK (id = 1), secret TEXT NOT NULL)");
  db.prepare("INSERT OR IGNORE INTO console_ref_key (id, secret) VALUES (1, ?)").run(randomBytes(32).toString("base64url"));
  const secret = db.prepare("SELECT secret FROM console_ref_key WHERE id = 1").get().secret;
  keys.set(db, secret);
  return secret;
}

/** Référence d'une ligne : 22 caractères base64url (128 bits), propre au serveur et au type. */
export function consoleRef(guildId, kind, userId, db = defaultDb) {
  return createHmac("sha256", consoleRefKey(db)).update(`${guildId}:${kind}:${userId}`).digest("base64url").slice(0, 22);
}

/** Retrouve l'identifiant d'un membre parmi `candidates` (ses propres lignes) ; null si aucun ne correspond. */
export function resolveConsoleRef(guildId, kind, ref, candidates, db = defaultDb) {
  if (!REF_KINDS.includes(kind) || typeof ref !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(ref)) return null;
  for (const userId of candidates) if (consoleRef(guildId, kind, String(userId), db) === ref) return String(userId);
  return null;
}
