// Volet « cœur » de l'instantané d'activité envoyé au site (lecture seule, borné).
//
// Compteurs seulement : missions des agents par statut, dernières missions (numéro,
// projet, statut, dates — jamais l'objectif libre ni l'auteur), file de tâches,
// intégrité du journal chaîné, dérogations AUTHORITY, missions staff et sanctions
// sur 7 jours. Aucune donnée d'un autre serveur, aucun identifiant de membre.
// Une source indisponible vaut null (jamais un zéro inventé).
import { db as defaultDb } from "./database.js";
import { CAPABILITIES, PROJECTS, ensureAgentTables } from "./core-agents.js";

export const CORE_RECENT_MISSIONS = 10;
const MISSION_STATUSES = ["pending", "running", "done", "partial", "failed", "cancelled"];
const SECURITY_FIELDS = { warned: "member.warned", muted: "member.muted", kicked: "member.kicked", banned: "member.banned", quarantined: "member.quarantined" };

const count = (value, max = 10_000_000) => {
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0;
};
const iso = (ms) => (Number.isFinite(Number(ms)) && Number(ms) > 0 ? new Date(Number(ms)).toISOString() : null);

function section(read) {
  try { return read(); } catch { return null; }
}

function capability(name, ctx) {
  const out = section(() => CAPABILITIES[name](ctx));
  return out && out.available ? out : null;
}

export function buildCoreSnapshot(guildId, { db = defaultDb, now = Date.now(), env = process.env } = {}) {
  const id = String(guildId);
  const ctx = { db, guildId: id, now, env };

  const agents = section(() => {
    ensureAgentTables(db);
    const rows = db.prepare("SELECT status, COUNT(*) AS n FROM core_agent_missions WHERE guild_id=? GROUP BY status").all(id);
    const counts = Object.fromEntries(MISSION_STATUSES.map((s) => [s, count(rows.find((r) => r.status === s)?.n)]));
    const recent = db.prepare("SELECT number, project, status, created_at, finished_at FROM core_agent_missions WHERE guild_id=? ORDER BY id DESC LIMIT ?")
      .all(id, CORE_RECENT_MISSIONS)
      .filter((m) => Object.hasOwn(PROJECTS, m.project) && MISSION_STATUSES.includes(m.status) && iso(m.created_at))
      .map((m) => ({ number: count(m.number, 1_000_000_000), project: m.project, status: m.status, createdAt: iso(m.created_at), finishedAt: iso(m.finished_at) }));
    return { counts, recent };
  });

  const queue = capability("queue.health", ctx);
  const audit = capability("audit.integrity", ctx);
  const authority = capability("authority.pending", ctx);
  const staff = capability("staff.missions", ctx);
  const security = capability("events.security", ctx);

  return {
    agents,
    queue: queue && { pending: count(queue.pending), running: count(queue.running), done: count(queue.done), dead: count(queue.dead) },
    audit: audit && { intact: Boolean(audit.intact), entries: count(audit.entries, 1_000_000_000) },
    authority: authority && { pending: count(authority.pending), active: count(authority.active) },
    staff: staff && { open: count(staff.open), overdue: count(staff.overdue), doneLast7Days: count(staff.doneLast7Days) },
    security7d: security && Object.fromEntries(Object.entries(SECURITY_FIELDS).map(([field, kind]) => [field, count(security.counts?.[kind])])),
  };
}
