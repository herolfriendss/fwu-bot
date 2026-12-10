import test from "node:test";
import assert from "node:assert/strict";
import { QUOTA_SUMMARY_SQL, QUOTA_SUMMARY_TTL_MS, quotaSummary, resetQuotaSummaryCacheForTests, toQuotaSummary } from "./quota-summary.js";

const G = "123456789012345678";

test("résumé borné : uniquement des comptes et une date, jamais d'identifiant", () => {
  assert.deepEqual(toQuotaSummary({ mapped_roles: "4", rules: 12, exemptions: "1", actions_24h: "37", refunded_24h: 2, staff_24h: "5", frozen_until: null }),
    { mappedRoles: 4, rules: 12, exemptions: 1, actions24h: 37, refunded24h: 2, staff24h: 5, frozenUntil: null });
  const odd = toQuotaSummary({ mapped_roles: -3, rules: "abc", actions_24h: 1e12, frozen_until: "2026-12-10T08:00:00Z", user_id: "999" });
  assert.equal(odd.mappedRoles, 0); assert.equal(odd.rules, 0); assert.equal(odd.actions24h, 1_000_000);
  assert.equal(odd.frozenUntil, "2026-12-10T08:00:00.000Z");
  assert.ok(!("user_id" in odd));
  assert.equal(toQuotaSummary(undefined).frozenUntil, null);
  assert.doesNotMatch(QUOTA_SUMMARY_SQL, /SELECT\s+user_id|role_id\s*,|reason/i, "la requête ne sélectionne aucun identifiant ni raison");
});

test("cache 5 min, base absente = null, erreur = dernière valeur, délai borné", async () => {
  resetQuotaSummaryCacheForTests();
  let calls = 0;
  const query = async (sql, params) => { calls += 1; assert.deepEqual(params, [G]); return { rows: [{ mapped_roles: 2, actions_24h: calls }] }; };
  assert.equal(await quotaSummary(G, { query, ready: () => false }), null);
  assert.equal(await quotaSummary("pas-un-id", { query, ready: () => true }), null);
  assert.equal((await quotaSummary(G, { query, ready: () => true, now: 1_000 })).actions24h, 1);
  assert.equal((await quotaSummary(G, { query, ready: () => true, now: 1_000 + QUOTA_SUMMARY_TTL_MS - 1 })).actions24h, 1, "en cache");
  assert.equal((await quotaSummary(G, { query, ready: () => true, now: 1_000 + QUOTA_SUMMARY_TTL_MS })).actions24h, 2, "recalculé");
  const failing = async () => { throw new Error("db down"); };
  assert.equal((await quotaSummary(G, { query: failing, ready: () => true, now: 10 * QUOTA_SUMMARY_TTL_MS })).actions24h, 2, "dernière valeur connue");
  resetQuotaSummaryCacheForTests();
  assert.equal(await quotaSummary(G, { query: failing, ready: () => true }), null);
  const hanging = () => new Promise(() => {});
  const started = Date.now();
  assert.equal(await quotaSummary(G, { query: hanging, ready: () => true, timeoutMs: 30 }), null);
  assert.ok(Date.now() - started < 1_000);
});

const TEST_URL = process.env.SHARED_DATABASE_URL_TEST;
(TEST_URL ? test : test.skip)("PostgreSQL : la requête compte par serveur, 24 h, remboursements à part, gel actif", async () => {
  const pg = (await import("pg")).default;
  const { closeSharedDb, initSharedDb, sharedQuery } = await import("./db.js");
  const { runSharedMigrations } = await import("./migrate.js");
  const schema = `qsum_${process.pid}_${Date.now()}`;
  const admin = new pg.Client({ connectionString: TEST_URL });
  await admin.connect(); await admin.query(`CREATE SCHEMA ${schema}`); await admin.end();
  try {
    await initSharedDb({ SHARED_DATABASE_URL: TEST_URL, SHARED_DATABASE_SCHEMA: schema, PND_BOT_PROFILE: "fwu" });
    await runSharedMigrations();
    const other = "987654321098765432";
    await sharedQuery("INSERT INTO role_tiers(guild_id, role_id, tier, updated_by) VALUES ($1,'r1',5,'o'),($1,'r2',10,'o'),($2,'r3',5,'o')", [G, other]);
    await sharedQuery("INSERT INTO quotas(guild_id, command, tier, max_uses, window_seconds, updated_by) VALUES ($1,'ban',5,3,3600,'o')", [G]);
    await sharedQuery("INSERT INTO quota_exemptions(guild_id, user_id, added_by) VALUES ($1,'u9','o')", [G]);
    await sharedQuery(`INSERT INTO quota_usage(guild_id, user_id, command, bot, used_at, refunded) VALUES
      ($1,'u1','ban','fwu',now(),false), ($1,'u1','kick','fwu',now(),false), ($1,'u2','ban','guard',now(),false),
      ($1,'u3','ban','fwu',now(),true), ($1,'u4','ban','fwu',now() - interval '2 days',false), ($2,'u5','ban','fwu',now(),false)`, [G, other]);
    await sharedQuery("INSERT INTO staff_freeze(guild_id, until, reason, created_by) VALUES ($1, now() + interval '1 hour', 'test', 'o')", [G]);
    resetQuotaSummaryCacheForTests();
    const summary = await quotaSummary(G, { ready: () => true });
    assert.deepEqual({ ...summary, frozenUntil: typeof summary.frozenUntil }, { mappedRoles: 2, rules: 1, exemptions: 1, actions24h: 3, refunded24h: 1, staff24h: 2, frozenUntil: "string" });
  } finally {
    await closeSharedDb();
    const cleanup = new pg.Client({ connectionString: TEST_URL });
    await cleanup.connect(); await cleanup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await cleanup.end();
  }
});

test("déploiement : site ancien (400) → rapport renvoyé sans quotas, nouvel essai après 1 h", async () => {
  const { createQuotaReportGate } = await import("./quota-summary.js");
  const gate = createQuotaReportGate({ retryMs: 1000 });
  assert.equal(gate.include(0), true);
  assert.equal(gate.rejected(200, true, 0), false);
  assert.equal(gate.rejected(400, false, 0), false, "sans quotas, un 400 n'est pas lié à la console");
  assert.equal(gate.rejected(401, true, 0), false);
  assert.equal(gate.rejected(400, true, 10), true);
  assert.equal(gate.include(500), false);
  assert.equal(gate.include(1010), true);
});

test("sanctions : comptes par action uniquement, requête sans cible, modérateur ni raison", async () => {
  const { SANCTION_SUMMARY_SQL, sanctionSummary, toSanctionSummary } = await import("./quota-summary.js");
  assert.deepEqual(toSanctionSummary({ total_24h: "1", total_7d: 5, warn_7d: 3, ban_7d: "2", target_id: "1" }),
    { total24h: 1, total7d: 5, byAction7d: { warn: 3, tempmute: 0, unmute: 0, kick: 0, ban: 2, unban: 0, blacklist: 0 } });
  assert.doesNotMatch(SANCTION_SUMMARY_SQL, /target_id|moderator_id|reason|sanction_label/);
  resetQuotaSummaryCacheForTests();
  const value = await sanctionSummary(G, { ready: () => true, query: async () => ({ rows: [{ total_7d: 7 }] }) });
  assert.equal(value.total7d, 7);
});

(TEST_URL ? test : test.skip)("PostgreSQL : sanctions comptées par serveur, 24 h et 7 jours", async () => {
  const pg = (await import("pg")).default;
  const { closeSharedDb, initSharedDb, sharedQuery } = await import("./db.js");
  const { runSharedMigrations } = await import("./migrate.js");
  const { sanctionSummary } = await import("./quota-summary.js");
  const schema = `ssum_${process.pid}_${Date.now()}`;
  const admin = new pg.Client({ connectionString: TEST_URL });
  await admin.connect(); await admin.query(`CREATE SCHEMA ${schema}`); await admin.end();
  try {
    await initSharedDb({ SHARED_DATABASE_URL: TEST_URL, SHARED_DATABASE_SCHEMA: schema, PND_BOT_PROFILE: "fwu" });
    await runSharedMigrations();
    await sharedQuery(`INSERT INTO sanctions(guild_id, target_id, moderator_id, action, bot, created_at) VALUES
      ($1,'t','m','warn','fwu',now()), ($1,'t','m','ban','guard',now() - interval '2 days'), ($1,'t','m','warn','fwu',now() - interval '3 days'),
      ($1,'t','m','kick','fwu',now() - interval '9 days'), ($2,'t','m','warn','fwu',now())`, [G, "987654321098765432"]);
    resetQuotaSummaryCacheForTests();
    const s = await sanctionSummary(G, { ready: () => true });
    assert.equal(s.total24h, 1); assert.equal(s.total7d, 3);
    assert.equal(s.byAction7d.warn, 2); assert.equal(s.byAction7d.ban, 1); assert.equal(s.byAction7d.kick, 0);
  } finally {
    await closeSharedDb();
    const cleanup = new pg.Client({ connectionString: TEST_URL });
    await cleanup.connect(); await cleanup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await cleanup.end();
  }
});
