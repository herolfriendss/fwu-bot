// LE FISC — état de faillite (décision 159). Module minimal, sans dépendance vers les autres modules
// économiques, pour que le casino, les prêts, les duels et les factures puissent tous le consulter
// sans import circulaire.
import { db } from "../database.js";

export const BANKRUPTCY_RULES = Object.freeze({ durationDays: 7, cooldownDays: 30, debtDays: 14 });
const DAY = 86_400_000;

db.exec(`
  CREATE TABLE IF NOT EXISTS fisc_bankruptcies (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('auto','voluntary')), seized INTEGER NOT NULL DEFAULT 0 CHECK(seized >= 0),
    erased INTEGER NOT NULL DEFAULT 0 CHECK(erased >= 0), compensated INTEGER NOT NULL DEFAULT 0 CHECK(compensated >= 0),
    started_at INTEGER NOT NULL, ends_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS fisc_bankruptcies_member_idx ON fisc_bankruptcies(guild_id, user_id, started_at);
  CREATE TABLE IF NOT EXISTS fisc_bankruptcy_debts (
    bankruptcy_id INTEGER NOT NULL REFERENCES fisc_bankruptcies(id), source TEXT NOT NULL CHECK(source IN ('loan','invoice')),
    ref_id INTEGER NOT NULL, creditor_id TEXT, seized INTEGER NOT NULL DEFAULT 0, erased INTEGER NOT NULL DEFAULT 0,
    compensated INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (bankruptcy_id, source, ref_id)
  );
  CREATE TABLE IF NOT EXISTS fisc_bankruptcy_config (
    guild_id TEXT PRIMARY KEY, compensation INTEGER NOT NULL DEFAULT 0 CHECK(compensation IN (0,1)),
    updated_by TEXT, updated_at INTEGER NOT NULL
  );
`);

/** Faillite en cours (ou null). */
export function activeBankruptcy(guildId, userId, now = Date.now()) {
  return db.prepare("SELECT * FROM fisc_bankruptcies WHERE guild_id=? AND user_id=? AND ends_at>? ORDER BY id DESC LIMIT 1").get(String(guildId), String(userId), now) ?? null;
}

/** Dernière faillite, terminée ou non (ou null). */
export function lastBankruptcy(guildId, userId) {
  return db.prepare("SELECT * FROM fisc_bankruptcies WHERE guild_id=? AND user_id=? ORDER BY started_at DESC, id DESC LIMIT 1").get(String(guildId), String(userId)) ?? null;
}

/** Date à partir de laquelle une nouvelle faillite est possible (au plus une tous les 30 jours). */
export function nextBankruptcyAllowedAt(guildId, userId) {
  const last = lastBankruptcy(guildId, userId);
  return last ? Number(last.started_at) + BANKRUPTCY_RULES.cooldownDays * DAY : 0;
}

/** Message de refus si le membre est en faillite, sinon null. `action` complète la phrase. */
export function bankruptcyRefusal(guildId, userId, action, now = Date.now()) {
  const active = activeBankruptcy(guildId, userId, now);
  if (!active) return null;
  return `Tu es en faillite jusqu'au <t:${Math.floor(Number(active.ends_at) / 1000)}:F> : ${action} est impossible d'ici là.`;
}

export function assertNotBankrupt(guildId, userId, action, now = Date.now()) {
  const refusal = bankruptcyRefusal(guildId, userId, action, now);
  if (refusal) throw new Error(refusal);
}

export function compensationEnabled(guildId) {
  return Boolean(db.prepare("SELECT compensation FROM fisc_bankruptcy_config WHERE guild_id=?").get(String(guildId))?.compensation);
}

export function setCompensation(guildId, enabled, actorId, now = Date.now()) {
  db.prepare(`INSERT INTO fisc_bankruptcy_config(guild_id,compensation,updated_by,updated_at) VALUES(?,?,?,?)
    ON CONFLICT(guild_id) DO UPDATE SET compensation=excluded.compensation, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
    .run(String(guildId), enabled ? 1 : 0, actorId ? String(actorId) : null, now);
  return compensationEnabled(guildId);
}
