import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { AUDIT_FULL_CHECK_MS, appendAudit, appendAuditSafe, auditToCsv, listAudit, scrubDetails, verifyAuditChain, verifyAuditChainIncremental } from "./core-audit.js";

const G = "111111111111111111";
const mem = () => new DatabaseSync(":memory:");
const fakeToken = () => [["MTIz", "NDU2Nzg5MDEyMzQ1Njc4OTAx"].join(""), "GaBcDe", "abcdefghijklmnop" + "qrstuvwxyz0123"].join(".");

test("entries are numbered per server and chained", () => {
  const db = mem();
  assert.equal(appendAudit({ guildId: G, source: "authority", actorId: "o", action: "authority.approve", target: "req:1" }, { db, secret: "" }).seq, 1);
  assert.equal(appendAudit({ guildId: G, source: "authority", actorId: "o", action: "authority.revoke", target: "req:1" }, { db, secret: "" }).seq, 2);
  assert.equal(appendAudit({ guildId: "222222222222222222", source: "x", actorId: "a", action: "test.one" }, { db, secret: "" }).seq, 1);
  assert.deepEqual(verifyAuditChain(G, { db, secret: "" }), { ok: true, count: 2, brokenAt: null });
  assert.deepEqual(listAudit(G, { db, action: "authority." }).map((e) => e.seq), [2, 1]);
  assert.throws(() => appendAudit({ guildId: G, source: "x", actorId: "a", action: "DROP TABLE" }, { db }), /invalide/);
  assert.equal(appendAuditSafe({ guildId: G, source: "x", actorId: "a", action: "BAD ACTION" }, { db }), null);
});

test("a manual edit, deletion or insertion in the database is detected", () => {
  for (const tamper of [
    (db) => db.exec("UPDATE core_audit SET actor_id = 'intrus' WHERE seq = 2"),
    (db) => db.exec("DELETE FROM core_audit WHERE seq = 2"),
    (db) => db.exec("UPDATE core_audit SET details_json = '{\"approuve\":true}' WHERE seq = 1"),
  ]) {
    const db = mem();
    for (let i = 0; i < 3; i++) appendAudit({ guildId: G, source: "s", actorId: "a", action: "test.step", details: { i } }, { db, secret: "k" });
    tamper(db);
    const result = verifyAuditChain(G, { db, secret: "k" });
    assert.equal(result.ok, false);
  }
});

test("with a server secret, a recomputed chain without the secret does not verify", () => {
  const db = mem();
  appendAudit({ guildId: G, source: "s", actorId: "a", action: "test.step" }, { db, secret: "secret-serveur" });
  assert.equal(verifyAuditChain(G, { db, secret: "secret-serveur" }).ok, true);
  assert.equal(verifyAuditChain(G, { db, secret: "" }).ok, false);
});

test("credentials never reach the journal; CSV neutralises formulas", () => {
  const json = scrubDetails({ token: "abc", note: `voici ${fakeToken()}`, nested: { password: "x" } });
  assert.doesNotMatch(json, /abcdefghijklmnop|"abc"|"x"/);
  const csv = auditToCsv([{ seq: 1, at: 0, source: "s", actorId: "a", action: "test.step", target: "=HYPERLINK(1)", details: { a: 1 } }]);
  assert.match(csv, /"'=HYPERLINK\(1\)"/);
});

test("incremental verification agrees with the full pass and still catches tampering", () => {
  const NOW = 1_000_000;
  const add = (db, i) => appendAudit({ guildId: G, source: "s", actorId: "a", action: "test.step", details: { i } }, { db, secret: "k" });
  const check = (db, checkpoints, now = NOW) => verifyAuditChainIncremental(G, { db, secret: "k", now, checkpoints });

  // Clean growth: first call is full, later ones incremental, same verdict and count as the full pass.
  let db = mem(); let cps = new Map();
  for (let i = 0; i < 3; i++) add(db, i);
  assert.deepEqual(check(db, cps), { ok: true, count: 3, brokenAt: null, full: true });
  for (let i = 3; i < 6; i++) add(db, i);
  assert.deepEqual(check(db, cps, NOW + 1000), { ok: true, count: 6, brokenAt: null, full: false });
  assert.deepEqual(verifyAuditChain(G, { db, secret: "k" }), { ok: true, count: 6, brokenAt: null });

  // A tampered new row is caught immediately, and the checkpoint is forgotten.
  add(db, 6);
  db.exec("UPDATE core_audit SET actor_id = 'intrus' WHERE seq = 7");
  assert.equal(check(db, cps, NOW + 2000).brokenAt, 7);
  assert.equal(cps.has(G), false);

  // Editing the checkpoint row itself forces a full pass at once.
  db = mem(); cps = new Map();
  for (let i = 0; i < 4; i++) add(db, i);
  check(db, cps);
  db.exec("UPDATE core_audit SET hash = (CASE WHEN substr(hash, 1, 1) = 'f' THEN '0' ELSE 'f' END) || substr(hash, 2) WHERE seq = 4");
  const anchorBroken = check(db, cps, NOW + 1000);
  assert.equal(anchorBroken.ok, false);
  assert.equal(anchorBroken.full, true);

  // An older row edited behind the checkpoint is caught by the daily full pass.
  db = mem(); cps = new Map();
  for (let i = 0; i < 4; i++) add(db, i);
  check(db, cps);
  db.exec("UPDATE core_audit SET actor_id = 'intrus' WHERE seq = 2");
  assert.equal(check(db, cps, NOW + 1000).ok, true, "not rehashed before the daily pass");
  const daily = check(db, cps, NOW + AUDIT_FULL_CHECK_MS);
  assert.deepEqual([daily.ok, daily.brokenAt, daily.full], [false, 2, true]);
});
