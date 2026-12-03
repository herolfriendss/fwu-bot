import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { buildCoreSnapshot } from "./core-snapshot.js";
import { createAgentMission } from "./core-agents.js";

const G1 = "100000000000000001";
const G2 = "200000000000000002";
const ACTOR = "300000000000000003";
const NOW = Date.UTC(2026, 11, 3, 12);

function freshDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE fwu_events (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, kind TEXT, actor_id TEXT, subject_id TEXT, payload_json TEXT, source TEXT, created_at INTEGER);");
  const ev = db.prepare("INSERT INTO fwu_events (guild_id, kind, payload_json, source, created_at) VALUES (?,?,'{}','test',?)");
  ev.run(G1, "member.banned", NOW - 1000);
  ev.run(G1, "member.warned", NOW - 1000);
  ev.run(G1, "member.warned", NOW - 1000);
  for (let i = 0; i < 4; i += 1) ev.run(G2, "member.banned", NOW - 1000);
  return db;
}

test("core snapshot is per guild, bounded and carries no free text or member id", () => {
  const db = freshDb();
  createAgentMission({ guildId: G1, actorId: ACTOR, project: "sentinel", objective: `secret ${ACTOR} https://x.example` }, { db, now: NOW });
  createAgentMission({ guildId: G2, actorId: ACTOR, project: "bilan", objective: "autre serveur" }, { db, now: NOW });
  const core = buildCoreSnapshot(G1, { db, now: NOW, env: {} });

  assert.equal(core.agents.counts.pending, 1);
  assert.equal(core.agents.recent.length, 1);
  assert.deepEqual(Object.keys(core.agents.recent[0]).sort(), ["createdAt", "finishedAt", "number", "project", "status"]);
  assert.equal(core.agents.recent[0].project, "sentinel");
  assert.deepEqual(core.security7d, { warned: 2, muted: 0, kicked: 0, banned: 1, quarantined: 0 });
  const text = JSON.stringify(core);
  assert.ok(!text.includes(ACTOR) && !text.includes("secret") && !text.includes("http"));
});

test("missing sources are null, never invented zeros", () => {
  const db = new DatabaseSync(":memory:");
  const core = buildCoreSnapshot(G1, { db, now: NOW, env: {} });
  assert.equal(core.queue, null);
  assert.equal(core.audit, null);
  assert.equal(core.authority, null);
  assert.equal(core.staff, null);
  assert.equal(core.security7d, null);
  for (const key of ["tickets", "guardian", "backups", "flow"]) assert.equal(core[key], null, key);
  assert.deepEqual(core.agents.recent, []);
});

test("tickets, guardian, backups and flow are counted for this guild only", () => {
  const db = freshDb();
  db.exec(`
    CREATE TABLE tickets (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, channel_id TEXT, user_id TEXT, subject TEXT, status TEXT, claimed_by TEXT, created_at INTEGER, closed_at INTEGER);
    CREATE TABLE ticket_ratings (ticket_id INTEGER PRIMARY KEY, guild_id TEXT, user_id TEXT, moderator_id TEXT, stars INTEGER, asked_at INTEGER, rated_at INTEGER);
    CREATE TABLE guard_raid_state (guild_id TEXT PRIMARY KEY, active INTEGER);
    CREATE TABLE guard_quarantine (guild_id TEXT, user_id TEXT, saved_roles_json TEXT, reason TEXT, moderator_id TEXT, created_at INTEGER);
    CREATE TABLE guardian_review_queue (id INTEGER PRIMARY KEY, guild_id TEXT, user_id TEXT, severity TEXT, status TEXT);
    CREATE TABLE guard_snapshots (id INTEGER PRIMARY KEY, guild_id TEXT, label TEXT, payload_json TEXT, roles INTEGER, channels INTEGER, created_by TEXT, created_at INTEGER);
    CREATE TABLE member_flow (guild_id TEXT, hour INTEGER, joins INTEGER, leaves INTEGER);
  `);
  const t = db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, subject, status, claimed_by, created_at, closed_at) VALUES (?,?,?,?,?,?,?,?)");
  t.run(G1, "1", ACTOR, "sujet privé", "open", null, NOW - 1000, null);
  t.run(G1, "2", ACTOR, "sujet", "open", ACTOR, NOW - 1000, null);
  t.run(G1, "3", ACTOR, "sujet", "closed", ACTOR, NOW - 2000, NOW - 1000);
  t.run(G2, "4", ACTOR, "sujet", "open", null, NOW - 1000, null);
  db.prepare("INSERT INTO ticket_ratings VALUES (3, ?, ?, ?, 4, ?, ?)").run(G1, ACTOR, ACTOR, NOW - 900, NOW - 800);
  db.prepare("INSERT INTO guard_raid_state VALUES (?, 1)").run(G2);
  db.prepare("INSERT INTO guard_quarantine VALUES (?, ?, '[]', 'x', ?, ?)").run(G1, ACTOR, ACTOR, NOW);
  db.prepare("INSERT INTO guardian_review_queue (guild_id, user_id, severity, status) VALUES (?, ?, 'high', 'pending')").run(G1, ACTOR);
  db.prepare("INSERT INTO guard_snapshots (guild_id, label, payload_json, roles, channels, created_by, created_at) VALUES (?, 'a', '{}', 1, 1, ?, ?)").run(G1, ACTOR, NOW - 5000);
  const hour = Math.floor(NOW / 3_600_000);
  db.prepare("INSERT INTO member_flow VALUES (?, ?, 3, 1)").run(G1, hour);
  db.prepare("INSERT INTO member_flow VALUES (?, ?, 50, 50)").run(G2, hour);

  const core = buildCoreSnapshot(G1, { db, now: NOW, env: {} });
  assert.deepEqual(core.tickets, { open: 2, unclaimed: 1, opened7d: 3, closed7d: 1, ratings30d: 1, averageRating30d: 4 });
  assert.equal(core.guardian.raidActive, false);
  assert.equal(core.guardian.lockdownActive, null);
  assert.equal(core.guardian.quarantined, 1);
  assert.equal(core.guardian.reviewHigh, 1);
  assert.deepEqual(core.backups, { count: 1, lastAt: new Date(NOW - 5000).toISOString() });
  assert.equal(core.flow.hours.length, 24);
  assert.deepEqual(core.flow.hours.at(-1), { hour: new Date(hour * 3_600_000).toISOString(), joins: 3, leaves: 1 });
  assert.equal(core.flow.alerts7d, null);
  const text = JSON.stringify(core);
  assert.ok(!text.includes(ACTOR) && !text.includes("sujet"));
});
