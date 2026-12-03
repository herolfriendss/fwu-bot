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
  assert.deepEqual(core.agents.recent, []);
});
