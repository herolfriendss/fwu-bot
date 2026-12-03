// Volet « cœur » de l'instantané d'activité envoyé au site (lecture seule, borné).
//
// Compteurs seulement : missions des agents par statut, dernières missions (numéro,
// projet, statut, dates — jamais l'objectif libre ni l'auteur), file de tâches,
// intégrité du journal chaîné, dérogations AUTHORITY, missions staff et sanctions
// sur 7 jours, tickets, état Guardian, sauvegardes de structure et flux de membres (24 h).
// Aucune donnée d'un autre serveur, aucun identifiant de membre.
// Une source indisponible vaut null (jamais un zéro inventé).
import { db as defaultDb } from "./database.js";
import { CAPABILITIES, PROJECTS, ensureAgentTables } from "./core-agents.js";
import { verifyAuditChainIncremental } from "./core-audit.js";

export const CORE_RECENT_MISSIONS = 10;
const MISSION_STATUSES = ["pending", "running", "done", "partial", "failed", "cancelled"];
const SECURITY_FIELDS = { warned: "member.warned", muted: "member.muted", kicked: "member.kicked", banned: "member.banned", quarantined: "member.quarantined" };

const count = (value, max = 10_000_000) => {
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0;
};
const iso = (ms) => (Number.isFinite(Number(ms)) && Number(ms) > 0 ? new Date(Number(ms)).toISOString() : null);

const DAY = 86_400_000;
const HOUR = 3_600_000;
export const CORE_FLOW_HOURS = 24;

const hasTable = (db, name) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
const scalar = (db, sql, ...args) => count(db.prepare(sql).get(...args)?.n);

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
  // Periodic report: incremental verification (full pass at least daily), see core-audit.js.
  const audit = section(() => (hasTable(db, "core_audit") ? verifyAuditChainIncremental(id, { db, secret: env?.PND_AUDIT_SECRET, now }) : null));
  const authority = capability("authority.pending", ctx);
  const staff = capability("staff.missions", ctx);
  const security = capability("events.security", ctx);

  const tickets = section(() => {
    if (!hasTable(db, "tickets")) return null;
    const since = now - 7 * DAY;
    let averageRating = null;
    let ratings = 0;
    if (hasTable(db, "ticket_ratings")) {
      const row = db.prepare("SELECT COUNT(stars) AS n, AVG(stars) AS avg FROM ticket_ratings WHERE guild_id=? AND stars IS NOT NULL AND rated_at>=?").get(id, now - 30 * DAY);
      ratings = count(row?.n);
      averageRating = ratings ? Math.round(Math.min(5, Math.max(1, Number(row.avg))) * 10) / 10 : null;
    }
    return {
      open: scalar(db, "SELECT COUNT(*) AS n FROM tickets WHERE guild_id=? AND status='open'", id),
      unclaimed: scalar(db, "SELECT COUNT(*) AS n FROM tickets WHERE guild_id=? AND status='open' AND claimed_by IS NULL", id),
      opened7d: scalar(db, "SELECT COUNT(*) AS n FROM tickets WHERE guild_id=? AND created_at>=?", id, since),
      closed7d: scalar(db, "SELECT COUNT(*) AS n FROM tickets WHERE guild_id=? AND status='closed' AND closed_at>=?", id, since),
      ratings30d: ratings,
      averageRating30d: averageRating,
    };
  });

  const guardian = section(() => {
    const raid = hasTable(db, "guard_raid_state") ? db.prepare("SELECT active FROM guard_raid_state WHERE guild_id=?").get(id) : undefined;
    const out = {
      raidActive: hasTable(db, "guard_raid_state") ? Boolean(raid?.active) : null,
      lockdownActive: hasTable(db, "guard_lockdown") ? Boolean(db.prepare("SELECT 1 FROM guard_lockdown WHERE guild_id=?").get(id)) : null,
      quarantined: hasTable(db, "guard_quarantine") ? scalar(db, "SELECT COUNT(*) AS n FROM guard_quarantine WHERE guild_id=?", id) : null,
      reviewPending: hasTable(db, "guardian_review_queue") ? scalar(db, "SELECT COUNT(*) AS n FROM guardian_review_queue WHERE guild_id=? AND status='pending'", id) : null,
      reviewHigh: hasTable(db, "guardian_review_queue") ? scalar(db, "SELECT COUNT(*) AS n FROM guardian_review_queue WHERE guild_id=? AND status='pending' AND severity='high'", id) : null,
      incidentsOpen: hasTable(db, "sysplus_incidents") ? scalar(db, "SELECT COUNT(*) AS n FROM sysplus_incidents WHERE guild_id=? AND status IN ('open','in_progress')", id) : null,
      incidentsCritical: hasTable(db, "sysplus_incidents") ? scalar(db, "SELECT COUNT(*) AS n FROM sysplus_incidents WHERE guild_id=? AND status IN ('open','in_progress') AND severity='critical'", id) : null,
    };
    return Object.values(out).every((v) => v === null) ? null : out;
  });

  const backups = section(() => {
    if (!hasTable(db, "guard_snapshots")) return null;
    const row = db.prepare("SELECT COUNT(*) AS n, MAX(created_at) AS last FROM guard_snapshots WHERE guild_id=?").get(id);
    return { count: count(row?.n), lastAt: iso(row?.last) };
  });

  const flow = section(() => {
    if (!hasTable(db, "member_flow")) return null;
    const current = Math.floor(now / HOUR);
    const first = current - CORE_FLOW_HOURS + 1;
    const rows = db.prepare("SELECT hour, joins, leaves FROM member_flow WHERE guild_id=? AND hour>=? AND hour<=?").all(id, first, current);
    const byHour = new Map(rows.map((r) => [Number(r.hour), r]));
    const hours = Array.from({ length: CORE_FLOW_HOURS }, (_, i) => {
      const r = byHour.get(first + i);
      return { hour: new Date((first + i) * HOUR).toISOString(), joins: count(r?.joins, 1_000_000), leaves: count(r?.leaves, 1_000_000) };
    });
    const alerts7d = hasTable(db, "member_flow_alerts")
      ? scalar(db, "SELECT COUNT(*) AS n FROM member_flow_alerts WHERE guild_id=? AND hour>=?", id, Math.floor((now - 7 * DAY) / HOUR))
      : null;
    return { hours, alerts7d };
  });

  return {
    agents,
    queue: queue && { pending: count(queue.pending), running: count(queue.running), done: count(queue.done), dead: count(queue.dead) },
    audit: audit && { intact: Boolean(audit.ok), entries: count(audit.count, 1_000_000_000) },
    authority: authority && { pending: count(authority.pending), active: count(authority.active) },
    staff: staff && { open: count(staff.open), overdue: count(staff.overdue), doneLast7Days: count(staff.doneLast7Days) },
    security7d: security && Object.fromEntries(Object.entries(SECURITY_FIELDS).map(([field, kind]) => [field, count(security.counts?.[kind])])),
    tickets,
    guardian,
    backups,
    flow,
  };
}
