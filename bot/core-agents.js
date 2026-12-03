// FWU CORE — entreprise virtuelle : départements, agents, missions et rapports.
//
// Règles de sécurité (docs/specs/CAHIER_DES_CHARGES_FWU_V2.md § 4 et AGENTS.md) :
//  • les agents vivent dans le processus FWU (aucun bot, token ou service supplémentaire) ;
//  • chaque agent a un jeu de capacités FIGÉ dans ce fichier. Rien n'est lu depuis la base,
//    une mission ou une demande : un agent ne peut jamais s'accorder une capacité ;
//  • toutes les capacités sont en LECTURE SEULE et bornées à un serveur (isolation stricte) ;
//    aucun agent ne modifie un rôle, une sanction, un solde ou un réglage. Les rapports ne
//    contiennent que des recommandations ; toute action passe par les commandes existantes
//    et leurs contrôles (AUTHORITY pour les dérogations, OWNER pour le sensible) ;
//  • livrables contrôlés avant le rapport : objet JSON borné, nombres finis, aucun identifiant
//    Discord, aucun jeton ni secret. Un livrable refusé est signalé, jamais publié ;
//  • métriques indisponibles = null (jamais un zéro inventé) ;
//  • GROWTH OS ne contacte personne : aucune capacité d'envoi n'existe (consentement requis
//    avant toute future capacité de contact, décision OWNER).

import { randomUUID } from "node:crypto";
import { db as defaultDb } from "./database.js";
import { queueStats } from "./core-queue.js";
import { appendAuditSafe, verifyAuditChain } from "./core-audit.js";

export const DEPARTMENTS = Object.freeze({
  direction: { label: "Direction", agent: "DIRECTION", mission: "Coordonne les missions, contrôle les livrables et rédige le rapport" },
  developpement: { label: "Développement", agent: "ATELIER", mission: "Santé de la file persistante et des traitements automatiques" },
  securite: { label: "Sécurité", agent: "SENTINEL", mission: "Événements de sécurité et intégrité du journal d'audit" },
  communaute: { label: "Communauté", agent: "ANIMATION", mission: "Vie du serveur et missions du staff" },
  commercial: { label: "Commercial", agent: "PARTENARIATS", mission: "Croissance et partenariats (analyse interne, aucun démarchage)" },
  marketing: { label: "Marketing", agent: "CAMPAGNES", mission: "Arrivées, rétention et engagement" },
  finance: { label: "Finance", agent: "TRÉSOR", mission: "Flux de l'économie PND (agrégats du registre)" },
  intelligence: { label: "Intelligence", agent: "INSIGHT", mission: "Synthèse transversale et signaux faibles" },
});

/** Capacités figées par département. Lecture seule, un serveur à la fois. */
export const AGENT_CAPABILITIES = Object.freeze({
  direction: Object.freeze(["authority.pending"]),
  developpement: Object.freeze(["queue.health"]),
  securite: Object.freeze(["events.security", "audit.integrity"]),
  communaute: Object.freeze(["community.activity", "staff.missions"]),
  commercial: Object.freeze(["community.activity"]),
  marketing: Object.freeze(["community.activity"]),
  finance: Object.freeze(["economy.flows"]),
  intelligence: Object.freeze(["events.security", "community.activity", "economy.flows"]),
});

export const PROJECTS = Object.freeze({
  "growth-os": { label: "GROWTH OS", departments: ["commercial", "marketing", "intelligence"] },
  insight: { label: "INSIGHT", departments: ["intelligence"] },
  "staff-center": { label: "STAFF CENTER", departments: ["communaute"] },
  flow: { label: "FLOW", departments: ["developpement"] },
  authority: { label: "AUTHORITY", departments: ["direction"] },
  sentinel: { label: "SENTINEL", departments: ["securite"] },
  recovery: { label: "RECOVERY", departments: ["securite", "developpement"] },
  bilan: { label: "Bilan général", departments: ["developpement", "securite", "communaute", "finance", "direction"] },
});

const DAY = 86_400_000;
const WINDOW_MS = 7 * DAY;
const MAX_DELIVERABLE_BYTES = 4_000;
const SECURITY_KINDS = ["member.warned", "member.muted", "member.kicked", "member.banned", "member.quarantined", "sanction.expired"];
const COMMUNITY_KINDS = ["member.joined", "member.left", "member.verified", "member.levelup", "voice.joined"];

export function ensureAgentTables(db = defaultDb) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS core_agent_missions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL UNIQUE,
      guild_id TEXT NOT NULL, number INTEGER NOT NULL,
      project TEXT NOT NULL, objective TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'partial', 'failed', 'cancelled')),
      created_by TEXT NOT NULL, created_at INTEGER NOT NULL, finished_at INTEGER,
      report_json TEXT,
      UNIQUE (guild_id, number)
    );
    CREATE TABLE IF NOT EXISTS core_agent_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, mission_id INTEGER NOT NULL,
      guild_id TEXT NOT NULL, department TEXT NOT NULL, capability TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'accepted', 'rejected', 'failed')),
      output_json TEXT, error TEXT, finished_at INTEGER,
      UNIQUE (mission_id, department, capability)
    );
    CREATE INDEX IF NOT EXISTS core_agent_missions_guild ON core_agent_missions(guild_id, id DESC);
  `);
}

// ------------------------------------------------------------------ capacités (lecture seule)

function tableExists(db, name) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
}

function countKinds(db, guildId, kinds, since) {
  if (!tableExists(db, "fwu_events")) return null;
  const marks = kinds.map(() => "?").join(",");
  const rows = db.prepare(`SELECT kind, COUNT(*) AS n FROM fwu_events WHERE guild_id=? AND created_at>=? AND kind IN (${marks}) GROUP BY kind`).all(guildId, since, ...kinds);
  return Object.fromEntries(kinds.map((kind) => [kind, Number(rows.find((row) => row.kind === kind)?.n ?? 0)]));
}

export const CAPABILITIES = Object.freeze({
  "queue.health": ({ db, guildId }) => {
    if (!tableExists(db, "core_jobs")) return { available: false, pending: null, running: null, dead: null };
    const sum = (status) => queueStats({ db, guildId }).filter((row) => row.status === status).reduce((total, row) => total + row.count, 0);
    return { available: true, pending: sum("pending"), running: sum("running"), done: sum("done"), dead: sum("dead") };
  },
  "audit.integrity": ({ db, guildId, env }) => {
    if (!tableExists(db, "core_audit")) return { available: false, intact: null, entries: null };
    const result = verifyAuditChain(guildId, { db, secret: env?.PND_AUDIT_SECRET });
    return { available: true, intact: Boolean(result.ok), entries: Number(result.count ?? 0) };
  },
  "events.security": ({ db, guildId, now }) => {
    const counts = countKinds(db, guildId, SECURITY_KINDS, now - WINDOW_MS);
    return { available: counts !== null, windowDays: 7, counts };
  },
  "community.activity": ({ db, guildId, now }) => {
    const counts = countKinds(db, guildId, COMMUNITY_KINDS, now - WINDOW_MS);
    const joined = counts?.["member.joined"] ?? null;
    const left = counts?.["member.left"] ?? null;
    return { available: counts !== null, windowDays: 7, counts, netGrowth: joined === null || left === null ? null : joined - left };
  },
  "economy.flows": ({ db, guildId, now }) => {
    if (!tableExists(db, "economy_ledger")) return { available: false };
    const row = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN delta>0 THEN delta END),0) AS credits,
      COALESCE(SUM(CASE WHEN delta<0 THEN -delta END),0) AS debits, COUNT(DISTINCT user_id) AS members
      FROM economy_ledger WHERE guild_id=? AND created_at>=?`).get(guildId, now - WINDOW_MS);
    const reasons = db.prepare("SELECT reason, COUNT(*) AS n FROM economy_ledger WHERE guild_id=? AND created_at>=? GROUP BY reason ORDER BY n DESC LIMIT 5").all(guildId, now - WINDOW_MS);
    return {
      available: true, windowDays: 7, transactions: Number(row.n), credits: Number(row.credits), debits: Number(row.debits),
      activeMembers: Number(row.members),
      topReasons: reasons.map((r) => ({ reason: String(r.reason).replace(/\d{15,}/g, "…").slice(0, 40), count: Number(r.n) })),
    };
  },
  "authority.pending": ({ db, guildId, now }) => {
    if (!tableExists(db, "authority_requests")) return { available: false, pending: null, active: null };
    const rows = db.prepare("SELECT status, expires_at FROM authority_requests WHERE guild_id=?").all(guildId);
    const active = rows.filter((r) => r.status === "active" && (!r.expires_at || Number(r.expires_at) > now)).length;
    return { available: true, pending: rows.filter((r) => r.status === "pending").length, active };
  },
  "staff.missions": ({ db, guildId, now }) => {
    if (!tableExists(db, "staff_missions")) return { available: false, open: null, overdue: null };
    const open = db.prepare("SELECT COUNT(*) AS n FROM staff_missions WHERE guild_id=? AND status='open'").get(guildId);
    const overdue = db.prepare("SELECT COUNT(*) AS n FROM staff_missions WHERE guild_id=? AND status='open' AND due_at IS NOT NULL AND due_at<?").get(guildId, now);
    const done = db.prepare("SELECT COUNT(*) AS n FROM staff_missions WHERE guild_id=? AND status='done' AND closed_at>=?").get(guildId, now - WINDOW_MS);
    return { available: true, open: Number(open.n), overdue: Number(overdue.n), doneLast7Days: Number(done.n) };
  },
});

/** Garde-fou central : un département n'exécute que ses capacités figées. */
export function assertAgentCapability(department, capability) {
  const allowed = AGENT_CAPABILITIES[department];
  if (!allowed || !allowed.includes(capability) || typeof CAPABILITIES[capability] !== "function") {
    throw new Error(`Capacité refusée : ${department} → ${capability}.`);
  }
}

// ------------------------------------------------------------------ contrôle des livrables

const SECRET_PATTERNS = [/\d{17,20}/, /[A-Za-z0-9_-]{23,28}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,}/, /sk-[A-Za-z0-9]{16,}/, /eyJ[A-Za-z0-9_-]{10,}\./, /https?:\/\//i];

/** Pur : { ok, reason }. */
export function reviewDeliverable(output) {
  if (!output || typeof output !== "object" || Array.isArray(output)) return { ok: false, reason: "livrable non structuré" };
  let text;
  try { text = JSON.stringify(output); } catch { return { ok: false, reason: "livrable illisible" }; }
  if (Buffer.byteLength(text) > MAX_DELIVERABLE_BYTES) return { ok: false, reason: "livrable trop volumineux" };
  const walk = (value) => {
    if (typeof value === "number") return Number.isFinite(value);
    if (typeof value === "string") return !SECRET_PATTERNS.some((pattern) => pattern.test(value));
    if (value && typeof value === "object") return Object.entries(value).every(([key, v]) => !SECRET_PATTERNS.some((p) => p.test(key)) && walk(v));
    return true;
  };
  return walk(output) ? { ok: true } : { ok: false, reason: "donnée interdite (identifiant, secret, lien ou nombre invalide)" };
}

// ------------------------------------------------------------------ missions

/** Pur : décompose un projet en tâches (département × capacité), sans doublon. */
export function planMission(project) {
  const definition = PROJECTS[project];
  if (!definition) throw new Error("Projet inconnu.");
  const tasks = [];
  for (const department of definition.departments) {
    for (const capability of AGENT_CAPABILITIES[department]) tasks.push({ department, capability });
  }
  // La Direction contrôle et compile toujours, même si le projet ne lui confie aucune capacité.
  return tasks;
}

export function createAgentMission({ guildId, actorId, project, objective }, { db = defaultDb, now = Date.now() } = {}) {
  ensureAgentTables(db);
  const text = String(objective ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!/^\d{5,25}$/.test(String(guildId)) || !/^\d{5,25}$/.test(String(actorId))) throw new Error("Identifiants invalides.");
  if (!text) throw new Error("Décris l'objectif de la mission.");
  const tasks = planMission(project);
  db.exec("BEGIN IMMEDIATE");
  try {
    const number = Number(db.prepare("SELECT COALESCE(MAX(number),0)+1 AS n FROM core_agent_missions WHERE guild_id=?").get(String(guildId)).n);
    const info = db.prepare("INSERT INTO core_agent_missions (uid, guild_id, number, project, objective, created_by, created_at) VALUES (?,?,?,?,?,?,?)")
      .run(randomUUID(), String(guildId), number, project, text, String(actorId), now);
    const insert = db.prepare("INSERT INTO core_agent_tasks (mission_id, guild_id, department, capability) VALUES (?,?,?,?)");
    for (const task of tasks) insert.run(info.lastInsertRowid, String(guildId), task.department, task.capability);
    db.exec("COMMIT");
    appendAuditSafe({ guildId: String(guildId), source: "core-agents", actorId: String(actorId), action: "agents.mission.create", target: `mission:${number}`, details: { project, tasks: tasks.length } }, { db, now });
    return getAgentMission(guildId, number, { db });
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function getAgentMission(guildId, number, { db = defaultDb } = {}) {
  ensureAgentTables(db);
  const mission = db.prepare("SELECT * FROM core_agent_missions WHERE guild_id=? AND number=?").get(String(guildId), Number(number));
  if (!mission) return null;
  const tasks = db.prepare("SELECT * FROM core_agent_tasks WHERE mission_id=? ORDER BY id").all(mission.id);
  return { ...mission, report: mission.report_json ? JSON.parse(mission.report_json) : null, tasks };
}

export function listAgentMissions(guildId, { db = defaultDb, limit = 10 } = {}) {
  ensureAgentTables(db);
  return db.prepare("SELECT number, project, objective, status, created_by, created_at, finished_at FROM core_agent_missions WHERE guild_id=? ORDER BY id DESC LIMIT ?")
    .all(String(guildId), Math.min(25, Math.max(1, Number(limit) || 10)));
}

/** Exécute les tâches en attente puis compile le rapport de la Direction. Idempotent. */
export function runAgentMission(guildId, number, { db = defaultDb, now = Date.now(), env = process.env } = {}) {
  const mission = getAgentMission(guildId, number, { db });
  if (!mission) throw new Error("Mission introuvable.");
  if (["done", "partial", "failed", "cancelled"].includes(mission.status)) return mission;
  db.prepare("UPDATE core_agent_missions SET status='running' WHERE id=?").run(mission.id);
  for (const task of mission.tasks.filter((t) => t.status === "pending" || t.status === "running")) {
    let status = "failed";
    let output = null;
    let error = null;
    try {
      assertAgentCapability(task.department, task.capability);
      output = CAPABILITIES[task.capability]({ db, guildId: String(guildId), now, env });
      const review = reviewDeliverable(output);
      status = review.ok ? "accepted" : "rejected";
      if (!review.ok) { error = review.reason; output = null; }
    } catch (failure) {
      error = String(failure?.message ?? "erreur").slice(0, 200);
    }
    db.prepare("UPDATE core_agent_tasks SET status=?, output_json=?, error=?, finished_at=? WHERE id=?")
      .run(status, output ? JSON.stringify(output) : null, error, now, task.id);
  }
  const tasks = db.prepare("SELECT * FROM core_agent_tasks WHERE mission_id=? ORDER BY id").all(mission.id);
  const report = compileReport(mission, tasks);
  const accepted = tasks.filter((t) => t.status === "accepted").length;
  const finalStatus = accepted === tasks.length ? "done" : accepted ? "partial" : "failed";
  db.prepare("UPDATE core_agent_missions SET status=?, finished_at=?, report_json=? WHERE id=?").run(finalStatus, now, JSON.stringify(report), mission.id);
  appendAuditSafe({ guildId: String(guildId), source: "core-agents", actorId: mission.created_by, action: "agents.mission.finish", target: `mission:${mission.number}`, details: { status: finalStatus, accepted, total: tasks.length } }, { db, now });
  return getAgentMission(guildId, number, { db });
}

/** Missions interrompues par un redémarrage : leurs tâches sont relancées (lecture seule, sans effet de bord). */
export function recoverAgentMissions({ db = defaultDb } = {}) {
  ensureAgentTables(db);
  db.prepare("UPDATE core_agent_tasks SET status='pending' WHERE status='running'").run();
  return db.prepare("UPDATE core_agent_missions SET status='pending' WHERE status='running'").run().changes;
}

export function cancelAgentMission(guildId, number, actorId, { db = defaultDb, now = Date.now() } = {}) {
  ensureAgentTables(db);
  const result = db.prepare("UPDATE core_agent_missions SET status='cancelled', finished_at=? WHERE guild_id=? AND number=? AND status IN ('pending','running')").run(now, String(guildId), Number(number));
  if (result.changes) appendAuditSafe({ guildId: String(guildId), source: "core-agents", actorId: String(actorId), action: "agents.mission.cancel", target: `mission:${number}` }, { db, now });
  return result.changes > 0;
}

// ------------------------------------------------------------------ rapport de la Direction

const outputOf = (tasks, capability) => {
  const task = tasks.find((t) => t.capability === capability && t.status === "accepted");
  return task ? JSON.parse(task.output_json) : null;
};

/** Pur : constats et recommandations (texte seulement, aucune action). */
export function compileReport(mission, tasks) {
  const findings = [];
  const recommendations = [];
  const queue = outputOf(tasks, "queue.health");
  if (queue?.available) {
    findings.push(`File persistante : ${queue.pending} en attente, ${queue.dead} en échec définitif.`);
    if (queue.dead > 0) recommendations.push("Examiner les traitements en échec définitif avant de les relancer (journal CORE).");
  }
  const audit = outputOf(tasks, "audit.integrity");
  if (audit?.available) {
    findings.push(`Journal d'audit : ${audit.intact ? "chaîne intacte" : "CHAÎNE ROMPUE"} (${audit.entries} entrées).`);
    if (!audit.intact) recommendations.push("Alerte : le journal d'audit a été modifié. Préserver la base et prévenir l'OWNER.");
  }
  const security = outputOf(tasks, "events.security");
  if (security?.available) {
    const c = security.counts;
    findings.push(`Sécurité (7 j) : ${c["member.banned"]} bannissements, ${c["member.kicked"]} expulsions, ${c["member.warned"]} avertissements, ${c["member.quarantined"]} quarantaines.`);
    if (c["member.banned"] + c["member.kicked"] >= 10) recommendations.push("Volume élevé de sanctions lourdes : vérifier l'anti-raid et les alertes d'abus du staff.");
  }
  const community = outputOf(tasks, "community.activity");
  if (community?.available) {
    findings.push(`Communauté (7 j) : ${community.counts["member.joined"]} arrivées, ${community.counts["member.left"]} départs (solde ${community.netGrowth >= 0 ? "+" : ""}${community.netGrowth}).`);
    if (community.netGrowth < 0) recommendations.push("Solde négatif : revoir l'accueil et les animations (GROWTH OS, sans démarchage).");
  }
  const economy = outputOf(tasks, "economy.flows");
  if (economy?.available) {
    findings.push(`Économie (7 j) : ${economy.transactions} opérations, ${economy.credits} PND émis, ${economy.debits} PND retirés, ${economy.activeMembers} membres actifs.`);
    if (economy.credits > 0 && economy.credits > economy.debits * 3) recommendations.push("Émission très supérieure aux retraits : risque d'inflation, revoir salaires et récompenses.");
  }
  const authority = outputOf(tasks, "authority.pending");
  if (authority?.available) {
    findings.push(`AUTHORITY : ${authority.pending} demande(s) en attente, ${authority.active} dérogation(s) active(s).`);
    if (authority.pending > 0) recommendations.push("Des dérogations attendent ta décision : `/authority panneau`.");
  }
  const staff = outputOf(tasks, "staff.missions");
  if (staff?.available) {
    findings.push(`Staff : ${staff.open} mission(s) ouvertes, ${staff.overdue} en retard, ${staff.doneLast7Days} terminées en 7 j.`);
    if (staff.overdue > 0) recommendations.push("Missions du staff en retard : `/staff mission` pour réattribuer.");
  }
  const rejected = tasks.filter((t) => t.status !== "accepted").map((t) => `${DEPARTMENTS[t.department]?.agent ?? t.department} / ${t.capability} : ${t.error ?? t.status}`);
  const unavailable = tasks.filter((t) => t.status === "accepted" && JSON.parse(t.output_json).available === false).map((t) => t.capability);
  return {
    project: PROJECTS[mission.project]?.label ?? mission.project,
    objective: mission.objective,
    departments: [...new Set(tasks.map((t) => t.department))].map((d) => DEPARTMENTS[d].label),
    findings,
    recommendations: recommendations.length ? recommendations : ["Aucune action recommandée."],
    controls: { accepted: tasks.length - rejected.length, total: tasks.length, rejected, unavailable },
  };
}
