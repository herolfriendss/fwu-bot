// Quotas par action (outils SYS+ / 6+) : règles pures + vrai PostgreSQL (schéma jetable).
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { closeSharedDb, initSharedDb } from "./db.js";
import { runSharedMigrations } from "./migrate.js";
import { ACTION_QUOTA_ACTIONS, consumeActionQuota, formatActionQuotaRefusal, listActionQuotas, pickActionRule, refundActionUsage, removeActionQuota, runWithActionQuota, setActionQuota } from "./action-quotas.js";

const TEST_URL = process.env.SHARED_DATABASE_URL_TEST;
const pgTest = TEST_URL ? test : test.skip;
const schema = `fwu_aq_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
const OWNER = "100000000000000001";
const G = "200000000000000002";
const SYS = "300000000000000001";
const VIP = "300000000000000002";
const U = "400000000000000001";

before(async () => {
  if (!TEST_URL) return;
  const admin = new pg.Client({ connectionString: TEST_URL });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  await admin.end();
  await initSharedDb({ SHARED_DATABASE_URL: TEST_URL, SHARED_DATABASE_SCHEMA: schema, PND_BOT_PROFILE: "fwu" });
  await runSharedMigrations();
});

after(async () => {
  await closeSharedDb();
  if (!TEST_URL) return;
  const admin = new pg.Client({ connectionString: TEST_URL });
  await admin.connect();
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin.end();
});

test("règle applicable : membre > rôle le plus strict > serveur", () => {
  const rules = [
    { scope: "guild", scopeId: G, maxUses: 5, windowSeconds: 3600 },
    { scope: "role", scopeId: SYS, maxUses: 3, windowSeconds: 3600 },
    { scope: "role", scopeId: VIP, maxUses: 3, windowSeconds: 86400 },
    { scope: "user", scopeId: U, maxUses: 10, windowSeconds: 3600 },
  ];
  assert.equal(pickActionRule(rules, { userId: U, roleIds: [SYS] }).maxUses, 10);
  assert.deepEqual(pickActionRule(rules, { userId: "x", roleIds: [SYS, VIP] }), rules[2]);
  assert.equal(pickActionRule(rules, { userId: "x", roleIds: [] }).maxUses, 5);
  assert.equal(pickActionRule([], { userId: "x", roleIds: [SYS] }), null);
  assert.ok(!ACTION_QUOTA_ACTIONS.includes("mv"), "mv reste limité par les quotas de modération");
});

test("texte de refus lisible", () => {
  assert.match(formatActionQuotaRefusal({ reason: "forbidden" }, "wakeup"), /désactivé/);
  assert.match(formatActionQuotaRefusal({ reason: "quota", rule: { maxUses: 2, windowSeconds: 3600 }, retryAfterSeconds: 60 }, "dog"), /2 \/ 1 h/);
});

pgTest("aucune règle = aucune limite ; limite par rôle consommée puis refusée, rendue en cas d'échec", async () => {
  const base = { guildId: G, userId: U, roleIds: [SYS], action: "wakeup", bot: "suckme" };
  const free = await consumeActionQuota(base);
  assert.equal(free.unlimited, true);
  assert.ok(free.usageId, "même sans limite, l'usage est noté (décision 112)");
  await setActionQuota({ guildId: G, action: "wakeup", scope: "role", scopeId: SYS, maxUses: 2, windowSeconds: 3600, actorId: OWNER, owner: OWNER, bot: "fwu" });
  // L'usage noté avant la règle compte dans la fenêtre : un seul reste.
  const first = await consumeActionQuota(base);
  assert.equal(first.allowed, true);
  assert.equal((await consumeActionQuota(base)).reason, "quota");
  assert.equal(await refundActionUsage(free.usageId), true);
  assert.equal((await consumeActionQuota(base)).allowed, true);
  const refused = await consumeActionQuota(base);
  assert.equal(refused.reason, "quota");
  assert.ok(refused.retryAfterSeconds > 3500);
  assert.equal(await refundActionUsage(first.usageId), true);
  assert.equal((await consumeActionQuota(base)).allowed, true);
  assert.equal((await consumeActionQuota({ ...base, isOwner: true })).exempt, "owner");
});

pgTest("deux usages simultanés ne dépassent jamais la limite (verrou partagé)", async () => {
  await setActionQuota({ guildId: G, action: "dog", scope: "guild", scopeId: G, maxUses: 1, windowSeconds: 3600, actorId: OWNER, owner: OWNER, bot: "fwu" });
  const base = { guildId: G, userId: "400000000000000009", roleIds: [], action: "dog", bot: "fwu" };
  const results = await Promise.all([consumeActionQuota(base), consumeActionQuota(base), consumeActionQuota(base)]);
  assert.equal(results.filter((r) => r.allowed).length, 1);
});

pgTest("0 = interdit ; réglage réservé à l'OWNER, journalisé, retirable ; échec de l'action = usage rendu", async () => {
  await assert.rejects(setActionQuota({ guildId: G, action: "waouf", scope: "user", scopeId: U, maxUses: 1, windowSeconds: 3600, actorId: U, owner: OWNER, bot: "fwu" }), /OWNER/);
  await setActionQuota({ guildId: G, action: "waouf", scope: "user", scopeId: U, maxUses: 0, windowSeconds: 3600, actorId: OWNER, owner: OWNER, bot: "fwu" });
  assert.equal((await consumeActionQuota({ guildId: G, userId: U, roleIds: [], action: "waouf", bot: "fwu" })).reason, "forbidden");
  assert.ok((await listActionQuotas(G)).some((rule) => rule.action === "waouf" && rule.maxUses === 0));
  assert.equal((await removeActionQuota({ guildId: G, action: "waouf", scope: "user", scopeId: U, actorId: OWNER, owner: OWNER, bot: "fwu" })).changed, true);

  await setActionQuota({ guildId: G, action: "lockname", scope: "user", scopeId: U, maxUses: 1, windowSeconds: 3600, actorId: OWNER, owner: OWNER, bot: "fwu" });
  const member = { id: U, guild: { id: G }, roles: { cache: new Map() } };
  await assert.rejects(runWithActionQuota({ member, action: "lockname", ownerId: OWNER }, async () => { throw new Error("Discord a refusé"); }), /Discord a refusé/);
  assert.equal(await runWithActionQuota({ member, action: "lockname", ownerId: OWNER }, async () => "ok"), "ok");
  await assert.rejects(runWithActionQuota({ member, action: "lockname", ownerId: OWNER }, async () => "ok"), /Limite atteinte/);
});

pgTest("outils 6+ sans limite : chaque usage est noté et une rafale déclenche une alerte SYS+ (décision 112)", async () => {
  const { checkStaffToolAbuse, formatAbuseAlert } = await import("./staff-abuse.js");
  const { setActionAbuseObserver } = await import("./action-quotas.js");
  const G2 = "200000000000000099";
  const STAFF = "300000000000000099";
  const seen = [];
  setActionAbuseObserver((entry) => seen.push(entry));
  const member = { id: STAFF, guild: { id: G2 }, roles: { cache: new Map() } };
  for (let i = 0; i < 4; i += 1) await runWithActionQuota({ member, action: "dog", bot: "suckme", ownerId: OWNER }, async () => true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(seen.length, 4, "l'observateur voit chaque usage consommé");
  assert.deepEqual(await checkStaffToolAbuse({ guildId: G2, moderatorId: STAFF, bot: "suckme" }), [], "4 < seuil par défaut (5)");
  await runWithActionQuota({ member, action: "wakeup", bot: "suckme", ownerId: OWNER }, async () => true);
  const alerts = await checkStaffToolAbuse({ guildId: G2, moderatorId: STAFF, bot: "suckme" });
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, "tools");
  assert.equal(alerts[0].count, 5);
  assert.deepEqual(alerts[0].actions.sort(), ["dog", "wakeup"]);
  assert.match(formatAbuseAlert(alerts[0], "fwu"), /5 outils 6\+ en 10 min/);
  assert.deepEqual(await checkStaffToolAbuse({ guildId: G2, moderatorId: STAFF, bot: "suckme" }), [], "pas de nouvelle alerte avant 30 min");
  assert.deepEqual(await checkStaffToolAbuse({ guildId: G2, moderatorId: OWNER, bot: "suckme", ownerId: OWNER }), [], "l'owner n'est jamais signalé");
  // L'owner ne consomme rien et ne déclenche pas l'observateur.
  seen.length = 0;
  await runWithActionQuota({ member: { ...member, id: OWNER }, action: "dog", bot: "suckme", ownerId: OWNER }, async () => true);
  assert.equal(seen.length, 0);
  setActionAbuseObserver(null);
});
