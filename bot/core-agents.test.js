import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  AGENT_CAPABILITIES, CAPABILITIES, DEPARTMENTS, PROJECTS, assertAgentCapability, cancelAgentMission, compileReport,
  createAgentMission, getAgentMission, listAgentMissions, planMission, recoverAgentMissions, reviewDeliverable, runAgentMission,
} from "./core-agents.js";

const G1 = "100000000000000001";
const G2 = "200000000000000002";
const OWNER = "300000000000000003";
const NOW = Date.UTC(2026, 11, 3, 12);

function freshDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE fwu_events (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, kind TEXT, actor_id TEXT, subject_id TEXT, payload_json TEXT, source TEXT, created_at INTEGER);
    CREATE TABLE economy_ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, user_id TEXT, delta INTEGER, reason TEXT, created_at INTEGER);
  `);
  const ev = db.prepare("INSERT INTO fwu_events (guild_id, kind, payload_json, source, created_at) VALUES (?,?,'{}','test',?)");
  for (let i = 0; i < 5; i += 1) ev.run(G1, "member.joined", NOW - 1000);
  ev.run(G1, "member.left", NOW - 1000);
  ev.run(G1, "member.banned", NOW - 1000);
  ev.run(G1, "member.joined", NOW - 30 * 86_400_000); // hors fenêtre
  for (let i = 0; i < 9; i += 1) ev.run(G2, "member.left", NOW - 1000); // autre serveur
  const led = db.prepare("INSERT INTO economy_ledger (guild_id, user_id, delta, reason, created_at) VALUES (?,?,?,?,?)");
  led.run(G1, "400000000000000004", 500, "salaire", NOW - 1000);
  led.run(G1, "400000000000000004", -100, "boutique 400000000000000004", NOW - 1000);
  led.run(G2, "500000000000000005", 99999, "salaire", NOW - 1000);
  return db;
}

test("the catalogue covers the eight departments and every capability exists", () => {
  assert.deepEqual(Object.keys(DEPARTMENTS), ["direction", "developpement", "securite", "communaute", "commercial", "marketing", "finance", "intelligence"]);
  for (const [department, caps] of Object.entries(AGENT_CAPABILITIES)) {
    assert.ok(Object.isFrozen(caps), `${department} figé`);
    for (const cap of caps) assert.equal(typeof CAPABILITIES[cap], "function");
  }
  for (const project of Object.keys(PROJECTS)) assert.ok(planMission(project).length > 0);
});

test("an agent can never run a capability outside its frozen set", () => {
  assert.throws(() => assertAgentCapability("marketing", "economy.flows"), /refusée/);
  assert.throws(() => assertAgentCapability("finance", "roles.grant"), /refusée/);
  assert.doesNotThrow(() => assertAgentCapability("finance", "economy.flows"));
  assert.throws(() => { AGENT_CAPABILITIES.marketing.push("economy.flows"); });
});

test("deliverables with Discord IDs, tokens, links or invalid numbers are rejected", () => {
  assert.equal(reviewDeliverable({ a: 1 }).ok, true);
  assert.equal(reviewDeliverable({ user: "400000000000000004" }).ok, false);
  assert.equal(reviewDeliverable({ n: Number.NaN }).ok, false);
  assert.equal(reviewDeliverable({ url: "https://x.y" }).ok, false);
  assert.equal(reviewDeliverable({ big: "x".repeat(5000) }).ok, false);
  assert.equal(reviewDeliverable([1]).ok, false);
});

test("a mission is decomposed, run with per-guild isolation, controlled and reported", () => {
  const db = freshDb();
  const mission = createAgentMission({ guildId: G1, actorId: OWNER, project: "growth-os", objective: "Croissance du mois" }, { db, now: NOW });
  assert.equal(mission.number, 1);
  assert.equal(mission.tasks.length, planMission("growth-os").length);
  const done = runAgentMission(G1, 1, { db, now: NOW, env: {} });
  assert.equal(done.status, "done");
  const report = done.report;
  assert.ok(report.findings.some((line) => line.includes("5 arrivées, 1 départs (solde +4)")), report.findings.join("\n"));
  assert.ok(report.findings.some((line) => line.includes("500 PND émis, 100 PND retirés")));
  assert.ok(!JSON.stringify(report).includes("400000000000000004"), "aucun identifiant de membre dans le rapport");
  // Rejouer ne refait rien.
  assert.equal(runAgentMission(G1, 1, { db, now: NOW + 1, env: {} }).finished_at, NOW);
  // L'autre serveur ne voit pas la mission.
  assert.equal(getAgentMission(G2, 1, { db }), null);
  assert.equal(listAgentMissions(G1, { db }).length, 1);
});

test("missing sources stay null and are reported as unavailable", () => {
  const db = new DatabaseSync(":memory:");
  createAgentMission({ guildId: G1, actorId: OWNER, project: "staff-center", objective: "État du staff" }, { db, now: NOW });
  const done = runAgentMission(G1, 1, { db, now: NOW, env: {} });
  assert.equal(done.status, "done");
  assert.deepEqual(done.report.controls.unavailable.sort(), ["community.activity", "staff.missions"]);
  const out = JSON.parse(done.tasks.find((t) => t.capability === "staff.missions").output_json);
  assert.equal(out.open, null);
});

test("interrupted missions resume; cancelled missions do not run", () => {
  const db = freshDb();
  createAgentMission({ guildId: G1, actorId: OWNER, project: "flow", objective: "File" }, { db, now: NOW });
  db.prepare("UPDATE core_agent_missions SET status='running'").run();
  db.prepare("UPDATE core_agent_tasks SET status='running'").run();
  assert.equal(recoverAgentMissions({ db }), 1);
  assert.equal(runAgentMission(G1, 1, { db, now: NOW, env: {} }).status, "done");
  createAgentMission({ guildId: G1, actorId: OWNER, project: "sentinel", objective: "Sécurité" }, { db, now: NOW });
  assert.equal(cancelAgentMission(G1, 2, OWNER, { db, now: NOW }), true);
  assert.equal(runAgentMission(G1, 2, { db, now: NOW, env: {} }).status, "cancelled");
});

test("invalid input is refused", () => {
  const db = new DatabaseSync(":memory:");
  assert.throws(() => createAgentMission({ guildId: G1, actorId: OWNER, project: "inconnu", objective: "x" }, { db }), /Projet inconnu/);
  assert.throws(() => createAgentMission({ guildId: G1, actorId: OWNER, project: "insight", objective: "  " }, { db }), /objectif/);
  assert.throws(() => createAgentMission({ guildId: "x", actorId: OWNER, project: "insight", objective: "a" }, { db }), /Identifiants/);
  assert.match(compileReport({ project: "insight", objective: "a" }, []).recommendations[0], /Aucune action/);
});
