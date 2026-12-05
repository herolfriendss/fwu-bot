// Tests de la base centrale sur un vrai PostgreSQL.
// Lancement : SHARED_DATABASE_URL_TEST=postgres://… npm test
// Sans cette variable, les tests qui ont besoin de PostgreSQL sont ignorés
// (les tests purs tournent toujours). Chaque exécution crée puis supprime
// son propre schéma : la base de production n'est jamais touchée.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";

import { closeSharedDb, initSharedDb, resolveSharedDatabaseConfig, sharedDbAvailable, sharedDbErrorLabel, sharedDbStatus, sharedDbTlsConfig, sharedDbTlsMode, sharedQuery } from "./db.js";
import { runSharedMigrations } from "./migrate.js";
import { effectiveQuotaLimit, quotaStatusForUser, formatQuotaStatus, consumeQuota, formatDurationFr, formatQuotaRefusal, refundQuota, setQuota, resetQuota, addExemption, removeExemption, addWhitelistedBot, removeWhitelistedBot, listQuotas } from "./quotas.js";
import { resolveTier, setRoleTier, loadRoleTiers, canUseModeration } from "./tiers.js";
import { listSanctionTypes, addSanctionType, updateSanctionType, deleteSanctionType, listMemberSanctions, parseDurationToSeconds } from "./sanctions.js";
import { flushOutbox, logCommandUsage, pendingOutboxEntries, recordSanction, setOutboxPathForTests } from "./audit.js";
import { SHARED_DB_ALERTS, canRunSharedMigrations, createSharedDbAlerter, formatSharedDbLine } from "./index.js";

const TEST_URL = process.env.SHARED_DATABASE_URL_TEST;
const pgTest = TEST_URL ? test : test.skip;
const schema = `fwu_test_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
const OWNER = "100000000000000001";
const G = "200000000000000001";
const outboxDir = mkdtempSync(join(tmpdir(), "fwu-outbox-"));

test("la connexion PostgreSQL accepte le fallback historique uniquement pour FWU PRIME", () => {
  const legacy = "postgres://legacy:secret@127.0.0.1:5432/fwu";
  const guard = "postgres://guard:secret@127.0.0.1:5432/fwu";
  const fisc = "postgres://fisc:secret@127.0.0.1:5432/fwu";

  const primary = resolveSharedDatabaseConfig({ SHARED_DATABASE_URL: legacy, PND_BOT_PROFILE: "fwu" });
  assert.equal(primary.connectionString, legacy);
  assert.equal(primary.credentialScope, "legacy-primary");

  const scoped = resolveSharedDatabaseConfig({
    SHARED_DATABASE_URL: legacy,
    SHARED_DATABASE_URL_GUARD: guard,
    SHARED_DATABASE_URL_FISC: fisc,
    PND_BOT_PROFILE: "guard",
  });
  assert.equal(scoped.connectionString, guard);
  assert.equal(scoped.credentialScope, "profile");
  assert.equal(scoped.envName, "SHARED_DATABASE_URL_GUARD");

  const duplicateSpecialised = resolveSharedDatabaseConfig({
    PND_BOT_PROFILE: "guard",
    SHARED_DATABASE_URL_GUARD: guard,
    SHARED_DATABASE_URL_FISC: guard,
  });
  assert.equal(duplicateSpecialised.connectionString, "");
  assert.equal(duplicateSpecialised.credentialScope, "duplicate-profile");
  assert.equal(duplicateSpecialised.conflictWith, "SHARED_DATABASE_URL_FISC");

  const duplicateLegacy = resolveSharedDatabaseConfig({
    PND_BOT_PROFILE: "guard",
    SHARED_DATABASE_URL_GUARD: guard,
    SHARED_DATABASE_URL: guard,
  });
  assert.equal(duplicateLegacy.connectionString, "");
  assert.equal(duplicateLegacy.credentialScope, "duplicate-profile");
  assert.equal(duplicateLegacy.conflictWith, "SHARED_DATABASE_URL");

  const duplicatePrimary = resolveSharedDatabaseConfig({
    PND_BOT_PROFILE: "fwu",
    SHARED_DATABASE_URL: legacy,
    SHARED_DATABASE_URL_GUARD: legacy,
  });
  assert.equal(duplicatePrimary.connectionString, "");
  assert.equal(duplicatePrimary.credentialScope, "duplicate-profile");
  assert.equal(duplicatePrimary.conflictWith, "SHARED_DATABASE_URL_GUARD");

  for (const flag of [undefined, "0", "1"]) {
    const legacyFallback = resolveSharedDatabaseConfig({
      SHARED_DATABASE_URL: legacy,
      PND_BOT_PROFILE: "guard",
      ...(flag === undefined ? {} : { FWU_REQUIRE_PROFILE_DATABASE_URLS: flag }),
    });
    assert.equal(legacyFallback.connectionString, "");
    assert.equal(legacyFallback.credentialScope, "missing-profile");
    assert.equal(legacyFallback.envName, "SHARED_DATABASE_URL_GUARD");
  }

  const strictMissing = resolveSharedDatabaseConfig({
    SHARED_DATABASE_URL: legacy,
    PND_BOT_PROFILE: "guard",
    FWU_REQUIRE_PROFILE_DATABASE_URLS: "1",
  });
  assert.equal(strictMissing.connectionString, "");
  assert.equal(strictMissing.credentialScope, "missing-profile");
  assert.equal(strictMissing.envName, "SHARED_DATABASE_URL_GUARD");

  const strictConfigured = resolveSharedDatabaseConfig({
    SHARED_DATABASE_URL: legacy,
    SHARED_DATABASE_URL_GUARD: guard,
    PND_BOT_PROFILE: "guard",
    FWU_REQUIRE_PROFILE_DATABASE_URLS: "1",
  });
  assert.equal(strictConfigured.connectionString, guard);

  const unknown = resolveSharedDatabaseConfig({ SHARED_DATABASE_URL: legacy, PND_BOT_PROFILE: "inconnu" });
  assert.equal(unknown.connectionString, "");
  assert.equal(unknown.credentialScope, "invalid-profile");
});

test("la configuration TLS refuse les valeurs invalides et exige une autorisation explicite pour no-verify", () => {
  assert.deepEqual(sharedDbTlsConfig({ SHARED_DATABASE_SSL: "require" }), { rejectUnauthorized: true });
  assert.equal(sharedDbTlsConfig({}), null);
  assert.throws(
    () => sharedDbTlsConfig({ SHARED_DATABASE_SSL: "no-verify" }),
    /FWU_ALLOW_INSECURE_DATABASE_TLS=1/,
  );
  assert.deepEqual(
    sharedDbTlsConfig({ SHARED_DATABASE_SSL: "no-verify", FWU_ALLOW_INSECURE_DATABASE_TLS: "1" }),
    { rejectUnauthorized: false },
  );
  assert.throws(
    () => sharedDbTlsConfig({ SHARED_DATABASE_SSL: "requrie" }),
    /SHARED_DATABASE_SSL invalide/,
  );
});

test("le diagnostic TLS distingue le certificat vérifié, le mode non vérifié et les valeurs invalides sans exposer l'URL", () => {
  assert.equal(sharedDbTlsMode({ SHARED_DATABASE_SSL: "require" }), "verified");
  assert.equal(sharedDbTlsMode({ SHARED_DATABASE_SSL: "no-verify" }), "verification-disabled");
  assert.equal(sharedDbTlsMode({ SHARED_DATABASE_SSL: "requrie" }), "invalid");
  assert.equal(sharedDbTlsMode({}), "connection-string-or-default");

  const secretUrl = "postgres://tls_user:never-print-this-password@db.example/fwu";
  const insecure = sharedDbStatus({
    PND_BOT_PROFILE: "guard",
    SHARED_DATABASE_URL_GUARD: secretUrl,
    SHARED_DATABASE_SSL: "no-verify",
  });
  assert.equal(insecure.tlsMode, "verification-disabled");
  const insecureLine = formatSharedDbLine({ ...insecure, available: true });
  assert.match(insecureLine, /sans vérification du certificat/);
  assert.doesNotMatch(insecureLine, /never-print-this-password|postgres:\/\//);

  const invalid = sharedDbStatus({
    PND_BOT_PROFILE: "guard",
    SHARED_DATABASE_URL_GUARD: secretUrl,
    SHARED_DATABASE_SSL: "requrie",
  });
  assert.equal(invalid.tlsMode, "invalid");
  assert.match(formatSharedDbLine({ ...invalid, available: true }), /valeur non reconnue/);
  assert.doesNotMatch(JSON.stringify(invalid), /never-print-this-password|postgres:\/\//);
});

test("les erreurs PostgreSQL ne conservent jamais les messages de connexion", () => {
  assert.equal(sharedDbErrorLabel({ code: "ECONNRESET", message: "postgres://user:password@db.example/fwu" }), "ECONNRESET");
  assert.equal(sharedDbErrorLabel({ message: "postgres://user:password@db.example/fwu" }), "SHARED_DB_ERROR");
  assert.equal(sharedDbErrorLabel({ code: "password-in-error", message: "secret" }), "SHARED_DB_ERROR");
  assert.equal(sharedDbErrorLabel(null), "inconnu");
});

test("le diagnostic PostgreSQL refuse le credential partagé pour les profils spécialisés sans exposer l'URL", () => {
  const legacy = "postgres://guard:never-print-this-password@127.0.0.1:5432/fwu";
  const dedicated = "postgres://guard_scoped:another-secret@127.0.0.1:5432/fwu";

  const missing = sharedDbStatus({
    PND_BOT_PROFILE: "guard",
    SHARED_DATABASE_URL: legacy,
    FWU_REQUIRE_PROFILE_DATABASE_URLS: "0",
  });
  assert.equal(missing.configured, false);
  assert.equal(missing.profile, "guard");
  assert.equal(missing.credentialScope, "missing-profile");
  assert.equal(missing.recommendedEnv, "SHARED_DATABASE_URL_GUARD");
  assert.equal(missing.strictProfileUrlsRequired, true);
  assert.doesNotMatch(JSON.stringify(missing), /never-print-this-password|postgres:\/\//);
  const warning = formatSharedDbLine(missing);
  assert.match(warning, /SHARED_DATABASE_URL_GUARD/);
  assert.match(warning, /aucun fallback/);
  assert.doesNotMatch(warning, /never-print-this-password|postgres:\/\//);

  const scoped = sharedDbStatus({
    PND_BOT_PROFILE: "guard",
    SHARED_DATABASE_URL: legacy,
    SHARED_DATABASE_URL_GUARD: dedicated,
    FWU_REQUIRE_PROFILE_DATABASE_URLS: "0",
  });
  assert.equal(scoped.credentialScope, "profile");
  assert.equal(scoped.strictProfileUrlsRequired, true);
  const healthy = formatSharedDbLine({ ...scoped, available: true });
  assert.match(healthy, /🟢 Base centrale : joignable/);
  assert.doesNotMatch(healthy, /credential partagé|another-secret|postgres:\/\//);

  const duplicate = sharedDbStatus({
    PND_BOT_PROFILE: "guard",
    SHARED_DATABASE_URL_GUARD: dedicated,
    SHARED_DATABASE_URL_FISC: dedicated,
  });
  assert.equal(duplicate.configured, false);
  assert.equal(duplicate.credentialScope, "duplicate-profile");
  assert.equal(duplicate.credentialConflictWith, "SHARED_DATABASE_URL_FISC");
  assert.doesNotMatch(JSON.stringify(duplicate), /another-secret|postgres:\/\//);
  const duplicateLine = formatSharedDbLine(duplicate);
  assert.match(duplicateLine, /même credential que SHARED_DATABASE_URL_FISC/);
  assert.doesNotMatch(duplicateLine, /another-secret|postgres:\/\//);

  const primaryLegacy = sharedDbStatus({ PND_BOT_PROFILE: "fwu", SHARED_DATABASE_URL: legacy });
  assert.equal(primaryLegacy.credentialScope, "legacy-primary");
  assert.equal(primaryLegacy.strictProfileUrlsRequired, false);
  assert.match(formatSharedDbLine({ ...primaryLegacy, available: true }), /fallback historique/);
});
test("seul le profil central FWU PRIME peut appliquer les migrations PostgreSQL partagées", () => {
  assert.equal(canRunSharedMigrations("fwu"), true);
  for (const profile of ["guard", "fdpdlavoc", "suckme", "fisc", "investplus", "social", "event", "dispatch", "arcade", "authority", "unknown", null, undefined]) {
    assert.equal(canRunSharedMigrations(profile), false, `profil refusé : ${String(profile)}`);
  }
});

before(async () => {
  setOutboxPathForTests(join(outboxDir, "outbox.jsonl"));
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

// ── Tests purs ─────────────────────────────────────────────────────────────

test("le nom d'un rôle ne donne jamais de palier (faille SYS+ « Moi 1 % »)", () => {
  const roles = [{ id: "a", name: "Moi 1 %" }, { id: "b", name: "10% Modérateur" }, { id: "c", name: "0%" }];
  assert.equal(resolveTier({ userId: "u", roles }), null);
  assert.equal(resolveTier({ userId: "u", roles, explicit: new Map([["b", 50]]) }), 50, "seule l'association /quota palier compte");
});

test("le membre prend le palier le plus fort ; l'owner est toujours au palier 0", () => {
  const roles = [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }];
  const explicit = new Map([["a", 100], ["b", 10], ["c", 50]]);
  assert.equal(resolveTier({ userId: "u", roles, explicit }), 10);
  assert.equal(resolveTier({ userId: "u", roles, explicit: new Map([...explicit, ["c", 1]]) }), 1);
  assert.equal(resolveTier({ userId: OWNER, roles: [], owner: OWNER }), 0);
  assert.equal(resolveTier({ userId: "u", roles: [{ id: "x", name: "Membre" }] }), null);
  assert.equal(canUseModeration(50), true);
  assert.equal(canUseModeration(70), false);
  assert.equal(canUseModeration(null), false);
});

test("durées : saisie et affichage en français", () => {
  assert.equal(parseDurationToSeconds("10m"), 600);
  assert.equal(parseDurationToSeconds("1h30"), 5400);
  assert.equal(parseDurationToSeconds("2j"), 172800);
  assert.equal(parseDurationToSeconds("45"), 2700);
  assert.equal(parseDurationToSeconds("abc"), null);
  assert.equal(formatDurationFr(1800), "30 min");
  assert.equal(formatDurationFr(86400), "1 j");
  assert.equal(formatDurationFr(5430), "1 h 31 min");
  assert.equal(formatDurationFr(12), "12 s");
});

test("le message de refus indique le temps restant", () => {
  const text = formatQuotaRefusal({ allowed: false, reason: "quota", tier: 50, maxUses: 2, windowSeconds: 1800, retryAfterSeconds: 600 }, "tempmute");
  assert.match(text, /2 \/ 30 min/);
  assert.match(text, /10 min/);
  assert.match(formatQuotaRefusal({ reason: "unavailable" }, "ban"), /injoignable/);
});

// ── Base centrale ─────────────────────────────────────────────────────────

pgTest("les migrations s'appliquent une seule fois", async () => {
  assert.deepEqual(await runSharedMigrations(), []);
  const { rows } = await sharedQuery("SELECT count(*)::int AS n FROM schema_migrations");
  assert.equal(rows[0].n, 7);
});

pgTest("quotas par défaut : Modérateur test = 2 tempmute / 30 min, puis refus avec délai", async () => {
  const user = "300000000000000001";
  const first = await consumeQuota({ guildId: G, userId: user, command: "tempmute", tier: 50, bot: "fwu" });
  const second = await consumeQuota({ guildId: G, userId: user, command: "tempmute", tier: 50, bot: "fwu" });
  const third = await consumeQuota({ guildId: G, userId: user, command: "tempmute", tier: 50, bot: "fwu" });
  assert.equal(first.allowed, true);
  assert.equal(second.allowed, true);
  assert.equal(third.allowed, false);
  assert.equal(third.reason, "quota");
  assert.ok(third.retryAfterSeconds > 1790 && third.retryAfterSeconds <= 1800, `retry ${third.retryAfterSeconds}`);
  const { rows } = await sharedQuery("SELECT count(*)::int AS n FROM quota_violations WHERE user_id = $1", [user]);
  assert.equal(rows[0].n, 1, "le dépassement est journalisé");
});

pgTest("atomicité : 30 commandes simultanées ne dépassent jamais la limite", async () => {
  const user = "300000000000000002";
  const results = await Promise.all(Array.from({ length: 30 }, (_, i) =>
    consumeQuota({ guildId: G, userId: user, command: "tempmute", tier: 10, bot: i % 2 ? "guard" : "fwu" })));
  assert.equal(results.filter((r) => r.allowed).length, 4);
  assert.equal(results.filter((r) => r.reason === "quota").length, 26);
});

pgTest("le compteur est partagé entre les bots", async () => {
  const user = "300000000000000003";
  assert.equal((await consumeQuota({ guildId: G, userId: user, command: "kick", tier: 50, bot: "guard" })).allowed, true);
  const other = await consumeQuota({ guildId: G, userId: user, command: "kick", tier: 50, bot: "fwu" });
  assert.equal(other.allowed, false);
  assert.equal(other.reason, "quota");
});

pgTest("accès : ban interdit au 50 %, aucune modération pour 70/80/100 %", async () => {
  const user = "300000000000000004";
  assert.equal((await consumeQuota({ guildId: G, userId: user, command: "ban", tier: 50, bot: "guard" })).reason, "command_forbidden");
  for (const tier of [70, 80, 100, null]) {
    assert.equal((await consumeQuota({ guildId: G, userId: user, command: "tempmute", tier, bot: "fwu" })).reason, "no_access");
  }
});

pgTest("l'owner (0 %) est illimité", async () => {
  for (let i = 0; i < 20; i++) {
    assert.equal((await consumeQuota({ guildId: G, userId: OWNER, command: "ban", tier: 0, bot: "guard" })).allowed, true);
  }
});

pgTest("une usage remboursée libère la place", async () => {
  const user = "300000000000000005";
  const used = await consumeQuota({ guildId: G, userId: user, command: "ban", tier: 10, bot: "guard" });
  assert.equal(used.allowed, true);
  assert.equal((await consumeQuota({ guildId: G, userId: user, command: "ban", tier: 10, bot: "guard" })).allowed, false);
  assert.equal(await refundQuota(used.usageId), true);
  assert.equal((await consumeQuota({ guildId: G, userId: user, command: "ban", tier: 10, bot: "guard" })).allowed, true);
});

pgTest("les usages sortis de la fenêtre ne comptent plus", async () => {
  const user = "300000000000000006";
  await sharedQuery("INSERT INTO quota_usage(guild_id, user_id, command, bot, used_at) VALUES ($1, $2, 'kick', 'guard', now() - interval '25 hours')", [G, user]);
  assert.equal((await consumeQuota({ guildId: G, userId: user, command: "kick", tier: 50, bot: "guard" })).allowed, true);
});

pgTest("exemption par ID et whitelist de bots (owner uniquement, journalisées)", async () => {
  const user = "300000000000000007";
  const botId = "300000000000000099";
  await assert.rejects(addExemption({ guildId: G, userId: user, actorId: user, owner: OWNER, bot: "fwu" }), /Seul l'owner/);
  await addExemption({ guildId: G, userId: user, reason: "test", actorId: OWNER, owner: OWNER, bot: "fwu" });
  for (let i = 0; i < 5; i++) assert.equal((await consumeQuota({ guildId: G, userId: user, command: "ban", tier: 50, bot: "guard" })).allowed, true);
  await removeExemption({ guildId: G, userId: user, actorId: OWNER, owner: OWNER, bot: "fwu" });
  assert.equal((await consumeQuota({ guildId: G, userId: user, command: "ban", tier: 50, bot: "guard" })).allowed, false);

  assert.equal((await consumeQuota({ guildId: G, userId: botId, command: "kick", tier: null, bot: "guard", isBot: true })).reason, "bot_not_whitelisted");
  await addWhitelistedBot({ guildId: G, botId, actorId: OWNER, owner: OWNER, bot: "fwu" });
  assert.equal((await consumeQuota({ guildId: G, userId: botId, command: "kick", tier: null, bot: "guard", isBot: true })).allowed, true);
  await removeWhitelistedBot({ guildId: G, botId, actorId: OWNER, owner: OWNER, bot: "fwu" });

  const { rows } = await sharedQuery("SELECT entity, before, after FROM config_changes WHERE guild_id = $1 AND entity IN ('quota_exemption', 'bot_whitelist') ORDER BY id", [G]);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[1].before, { exempt: true, reason: "test" });
  assert.equal(rows[1].after, null);
});

pgTest("modification à chaud d'un quota : effet immédiat, avant/après journalisés", async () => {
  const user = "300000000000000008";
  const G2 = "200000000000000002";
  await assert.rejects(setQuota({ guildId: G2, command: "tempmute", tier: 50, maxUses: 1, windowSeconds: 600, actorId: user, owner: OWNER, bot: "fwu" }), /Seul l'owner/);
  const change = await setQuota({ guildId: G2, command: "tempmute", tier: 50, maxUses: 1, windowSeconds: 600, actorId: OWNER, owner: OWNER, bot: "fwu" });
  assert.deepEqual(change.before, { maxUses: 2, windowSeconds: 1800, isDefault: true });
  assert.equal((await consumeQuota({ guildId: G2, userId: user, command: "tempmute", tier: 50, bot: "fwu" })).allowed, true);
  const refused = await consumeQuota({ guildId: G2, userId: user, command: "tempmute", tier: 50, bot: "fwu" });
  assert.equal(refused.maxUses, 1);
  assert.equal(refused.windowSeconds, 600);
  // L'autre serveur garde la valeur par défaut.
  const effective = (await listQuotas(G)).find((q) => q.command === "tempmute" && q.tier === 50);
  assert.deepEqual([effective.maxUses, effective.isDefault], [2, true]);
  await resetQuota({ guildId: G2, command: "tempmute", tier: 50, actorId: OWNER, owner: OWNER, bot: "fwu" });
  assert.equal((await listQuotas(G2)).find((q) => q.command === "tempmute" && q.tier === 50).isDefault, true);
  const { rows } = await sharedQuery("SELECT count(*)::int AS n FROM config_changes WHERE guild_id = $1 AND entity = 'quota'", [G2]);
  assert.equal(rows[0].n, 2);
});

pgTest("paliers explicites en base", async () => {
  await setRoleTier({ guildId: G, roleId: "role-1", tier: 5, actorId: OWNER, bot: "fwu" });
  assert.equal((await loadRoleTiers(G)).get("role-1"), 5);
  await setRoleTier({ guildId: G, roleId: "role-1", tier: null, actorId: OWNER, bot: "fwu" });
  assert.equal((await loadRoleTiers(G)).has("role-1"), false);
});

pgTest("types de sanctions : défauts, ajout, modification, suppression journalisés", async () => {
  const G3 = "200000000000000003";
  const defaults = await listSanctionTypes(G3);
  assert.deepEqual(defaults.map((t) => [t.name, t.durationSeconds]), [
    ["Propos déplacés", 600], ["Insultes légères", 900], ["Insultes graves", 1800], ["Discrimination", 3600],
  ]);
  const spam = await addSanctionType({ guildId: G3, name: "Spam", durationSeconds: 300, actorId: "a", bot: "fwu" });
  await assert.rejects(addSanctionType({ guildId: G3, name: "spam", durationSeconds: 300, actorId: "a", bot: "fwu" }), /existe déjà/);
  await updateSanctionType({ guildId: G3, id: spam.id, durationSeconds: 1200, actorId: "a", bot: "fwu" });
  const discrimination = defaults.find((t) => t.name === "Discrimination");
  await deleteSanctionType({ guildId: G3, id: discrimination.id, actorId: "a", bot: "fwu" });
  const now = await listSanctionTypes(G3);
  assert.equal(now.find((t) => t.name === "Spam").durationSeconds, 1200);
  assert.equal(now.some((t) => t.name === "Discrimination"), false, "un défaut supprimé ne revient pas");
  const { rows } = await sharedQuery("SELECT count(*)::int AS n FROM config_changes WHERE guild_id = $1 AND entity = 'sanction_type'", [G3]);
  assert.equal(rows[0].n, 3);
});

pgTest("historique des sanctions d'un membre", async () => {
  const target = "400000000000000001";
  await recordSanction({ guildId: G, targetId: target, moderatorId: "m1", action: "tempmute", sanctionLabel: "Insultes graves", reason: "x", durationSeconds: 1800, bot: "fwu" });
  await recordSanction({ guildId: G, targetId: target, moderatorId: "m2", action: "kick", reason: "y", bot: "guard" });
  const history = await listMemberSanctions(G, target);
  assert.equal(history.total, 2);
  assert.deepEqual(history.items.map((s) => s.action).sort(), ["kick", "tempmute"]);
});

pgTest("base injoignable : refus propre, owner toujours servi, logs mis en file puis renvoyés", async () => {
  await closeSharedDb();
  assert.equal(sharedDbAvailable(), false);
  const refused = await consumeQuota({ guildId: G, userId: "300000000000000010", command: "tempmute", tier: 1, bot: "fwu" });
  assert.equal(refused.reason, "unavailable");
  assert.equal((await consumeQuota({ guildId: G, userId: OWNER, command: "ban", tier: 0, bot: "guard" })).allowed, true);
  await logCommandUsage({ guildId: G, userId: "u", bot: "fwu", command: "tempmute", outcome: "unavailable" });
  assert.equal(pendingOutboxEntries(), 1);
  await initSharedDb({ SHARED_DATABASE_URL: TEST_URL, SHARED_DATABASE_SCHEMA: schema, PND_BOT_PROFILE: "fwu" });
  assert.equal(await flushOutbox(), 1);
  assert.equal(pendingOutboxEntries(), 0);
  const { rows } = await sharedQuery("SELECT count(*)::int AS n FROM command_usage WHERE outcome = 'unavailable'");
  assert.equal(rows[0].n, 1);
});

pgTest("connexion à une base éteinte : aucun crash, état indisponible", async () => {
  await closeSharedDb();
  await initSharedDb({ SHARED_DATABASE_URL: "postgres://x:y@127.0.0.1:1/none" });
  assert.equal(sharedDbAvailable(), false);
  assert.equal((await consumeQuota({ guildId: G, userId: "u", command: "kick", tier: 1, bot: "guard" })).reason, "unavailable");
  await closeSharedDb();
  await initSharedDb({ SHARED_DATABASE_URL: TEST_URL, SHARED_DATABASE_SCHEMA: schema, PND_BOT_PROFILE: "fwu" });
  assert.equal(sharedDbAvailable(), true);
  assert.ok(!existsSync(join(outboxDir, "outbox.jsonl")) || readFileSync(join(outboxDir, "outbox.jsonl"), "utf8").trim() === "");
});

pgTest("porte de modération : palier lu sur les rôles, refus clair, remboursement sur échec", async () => {
  const { openModerationGate } = await import("./moderation-gate.js");
  const fakeMember = (id, roleName) => ({
    id, user: { id, bot: false }, guild: { id: "200000000000000009" },
    roles: { cache: new Map([[roleName, { id: roleName, name: roleName }]]) },
  });
  // Le palier vient seulement de /quota palier, jamais du nom.
  await setRoleTier({ guildId: "200000000000000009", roleId: "50% Modérateur test", tier: 50, actorId: OWNER, bot: "fwu" });
  await setRoleTier({ guildId: "200000000000000009", roleId: "100%", tier: 100, actorId: OWNER, bot: "fwu" });
  const mod = fakeMember("500000000000000001", "50% Modérateur test");
  const first = await openModerationGate({ member: mod, command: "kick", bot: "guard", env: {} });
  assert.equal(first.ok, true);
  await first.fail(new Error("Missing Permissions"));
  const again = await openModerationGate({ member: mod, command: "kick", bot: "guard", env: {} });
  assert.equal(again.ok, true, "l'échec a rendu l'usage");
  await again.succeed();
  const refused = await openModerationGate({ member: mod, command: "kick", bot: "guard", env: {} });
  assert.equal(refused.ok, false);
  assert.match(refused.message, /Quota atteint/);
  const member100 = fakeMember("500000000000000002", "100%");
  assert.match((await openModerationGate({ member: member100, command: "warn", bot: "fwu", env: {} })).message, /n'a pas accès/);
  const { rows } = await sharedQuery("SELECT outcome FROM command_usage WHERE guild_id = '200000000000000009' ORDER BY id");
  assert.deepEqual(rows.map((r) => r.outcome), ["error", "ok", "quota", "denied"]);
});

test("base centrale : alerte après 2 min de coupure seulement, puis « revenue » une fois", () => {
  const sent = [];
  const timers = [];
  const alerter = createSharedDbAlerter({ notify: (k) => sent.push(k), setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer: (id) => { timers[id - 1] = null; } });
  alerter.change(false);
  alerter.change(false);
  assert.equal(timers.length, 1, "une seule attente même si plusieurs signaux");
  alerter.change(true);
  assert.deepEqual(sent, [], "coupure courte : personne n'est dérangé");
  alerter.change(false);
  timers.at(-1)();
  assert.deepEqual(sent, ["down"]);
  alerter.change(false);
  alerter.change(true);
  alerter.change(true);
  assert.deepEqual(sent, ["down", "up"]);
  alerter.notConfigured();
  assert.deepEqual(sent, ["down", "up", "not_configured"]);
});

test("base centrale : ligne du diagnostic", () => {
  assert.match(formatSharedDbLine({ configured: false, available: false }), /non installée.*tempmute/);
  assert.match(formatSharedDbLine({ configured: true, available: true }), /🟢 Base centrale : joignable/);
  assert.match(formatSharedDbLine({ configured: true, available: false }, 1_700_000_000_000), /injoignable\*\* depuis <t:1700000000:R>/);
  assert.match(SHARED_DB_ALERTS.not_configured.description, /install-shared-db\.sh/);
});

pgTest("purge : usages de plus de 31 jours et commandes de plus de 90 jours, le reste est gardé", async () => {
  const { purgeOldUsage } = await import("./retention.js");
  await sharedQuery("DELETE FROM quota_usage WHERE guild_id = 'purge'");
  await sharedQuery("DELETE FROM command_usage WHERE guild_id = 'purge'");
  for (const days of [1, 29, 32]) await sharedQuery("INSERT INTO quota_usage(guild_id, user_id, command, bot, used_at) VALUES ('purge', 'u', 'ban', 'fwu', now() - make_interval(days => $1))", [days]);
  for (const days of [1, 89, 91]) await sharedQuery("INSERT INTO command_usage(guild_id, user_id, bot, command, outcome, created_at) VALUES ('purge', 'u', 'fwu', 'ban', 'ok', now() - make_interval(days => $1))", [days]);
  const removed = await purgeOldUsage();
  assert.ok(removed.quota_usage >= 1 && removed.command_usage >= 1);
  assert.equal(Number((await sharedQuery("SELECT COUNT(*) n FROM quota_usage WHERE guild_id = 'purge'")).rows[0].n), 2);
  assert.equal(Number((await sharedQuery("SELECT COUNT(*) n FROM command_usage WHERE guild_id = 'purge'")).rows[0].n), 2);
});

pgTest("/quota moi : restant par commande, délai quand c'est plein, rien n'est consommé", async () => {
  const guildId = "quota-moi";
  const user = "300000000000000077";
  await consumeQuota({ guildId, userId: user, command: "tempmute", tier: 50, bot: "fwu" });
  await consumeQuota({ guildId, userId: user, command: "tempmute", tier: 50, bot: "fwu" });
  const status = await quotaStatusForUser({ guildId, userId: user, tier: 50 });
  const tempmute = status.rows.find((r) => r.command === "tempmute");
  assert.equal(tempmute.used, 2);
  assert.equal(tempmute.maxUses, 2);
  assert.ok(tempmute.retryAfterSeconds > 0 && tempmute.retryAfterSeconds <= 1800);
  assert.equal(status.rows.find((r) => r.command === "ban").maxUses, 0);
  const again = await quotaStatusForUser({ guildId, userId: user, tier: 50 });
  assert.equal(again.rows.find((r) => r.command === "tempmute").used, 2, "lire ne consomme pas");
  const text = formatQuotaStatus(status, "50 %");
  assert.match(text, /`tempmute` : ⏳ \*\*0\*\* restant \(2\/2 \/ 30 min\), prochain dans/);
  assert.match(text, /`ban` : ⛔ non autorisée/);
  assert.match(text, /`kick` : ✅ \*\*1\*\* restant/);
  assert.deepEqual(await quotaStatusForUser({ guildId, userId: user, tier: 0 }), { exempt: "owner" });
  assert.match(formatQuotaStatus(await quotaStatusForUser({ guildId, userId: user, tier: 70 })), /pas de palier de modération/);
});

pgTest("gel d'urgence : quotas à 0 pour le staff, owner et exemptés servis, dégel journalisé", async () => {
  const { setStaffFreeze, liftStaffFreeze, getStaffFreeze, expiredStaffFreezes } = await import("./freeze.js");
  const guildId = "gel-test";
  const mod = "300000000000000088";
  assert.equal((await consumeQuota({ guildId, userId: mod, command: "warn", tier: 10, bot: "fwu" })).allowed, true);
  await assert.rejects(() => setStaffFreeze({ guildId, seconds: 10, actorId: OWNER, bot: "fwu" }), /entre 1 min et 7 jours/);
  const freeze = await setStaffFreeze({ guildId, seconds: 3600, reason: "compte piraté", actorId: OWNER, bot: "fwu", removedAdminPlus: ["1"] });
  assert.ok(freeze.until > Date.now());
  const refused = await consumeQuota({ guildId, userId: mod, command: "warn", tier: 10, bot: "suckme" });
  assert.equal(refused.reason, "frozen");
  assert.match(formatQuotaRefusal(refused, "warn"), /gelé/);
  assert.equal((await consumeQuota({ guildId, userId: OWNER, command: "ban", tier: 0, bot: "guard" })).allowed, true, "l'owner n'est jamais gelé");
  // Un 2e gel garde la liste des ADMIN+ à rendre.
  const again = await setStaffFreeze({ guildId, seconds: 7200, actorId: OWNER, bot: "fwu", removedAdminPlus: ["2"] });
  assert.deepEqual(again.removedAdminPlus.sort(), ["1", "2"]);
  assert.deepEqual(await expiredStaffFreezes().then((ids) => ids.includes(guildId)), false);
  const lifted = await liftStaffFreeze({ guildId, actorId: OWNER, bot: "fwu" });
  assert.deepEqual(lifted.removedAdminPlus.sort(), ["1", "2"]);
  assert.equal(await getStaffFreeze(guildId), null);
  assert.equal((await consumeQuota({ guildId, userId: mod, command: "warn", tier: 10, bot: "fwu" })).allowed, true);
  const { rows } = await sharedQuery("SELECT entity_key FROM config_changes WHERE guild_id = $1 AND entity = 'staff_freeze' ORDER BY id", [guildId]);
  assert.deepEqual(rows.map((r) => r.entity_key), ["gel", "gel", "degel"]);
});

pgTest("alerte d'abus du staff : rafale et cible répétée, une seule alerte, seuils owner journalisés", async () => {
  const { checkStaffAbuse, setAbuseThresholds, getAbuseThresholds, formatAbuseAlert } = await import("./staff-abuse.js");
  const { setSanctionObserver } = await import("./audit.js");
  const guildId = "abus-test";
  const mod = "300000000000000077";
  assert.deepEqual(await getAbuseThresholds(guildId), { burstCount: 5, burstMinutes: 10, repeatCount: 3, repeatHours: 24, enabled: true });
  await assert.rejects(() => setAbuseThresholds({ guildId, changes: { burstCount: 1 }, actorId: OWNER, bot: "fwu" }), /hors limites/);
  await setAbuseThresholds({ guildId, changes: { burstCount: 4, repeatCount: 2 }, actorId: OWNER, bot: "fwu" });
  const seen = [];
  setSanctionObserver((entry) => { seen.push(entry.targetId); });
  try {
    for (const target of ["a1", "a2", "a3"]) await recordSanction({ guildId, targetId: target, moderatorId: mod, action: "warn", reason: "x", bot: "fwu" });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(seen, ["a1", "a2", "a3"], "l'observateur voit chaque sanction écrite");
  } finally { setSanctionObserver(null); }
  assert.deepEqual(await checkStaffAbuse({ guildId, moderatorId: mod, targetId: "a3", action: "warn", bot: "fwu" }), [], "3 sanctions < seuil 4");
  // Les levées ne comptent pas.
  await recordSanction({ guildId, targetId: "a3", moderatorId: mod, action: "unmute", reason: "", bot: "fwu" });
  assert.deepEqual(await checkStaffAbuse({ guildId, moderatorId: mod, targetId: "a3", action: "unmute", bot: "fwu" }), []);
  await recordSanction({ guildId, targetId: "a3", moderatorId: mod, action: "tempmute", reason: "", bot: "suckme" });
  const alerts = await checkStaffAbuse({ guildId, moderatorId: mod, targetId: "a3", action: "tempmute", bot: "suckme" });
  assert.deepEqual(alerts.map((a) => a.kind).sort(), ["burst", "repeat"]);
  assert.equal(alerts.find((a) => a.kind === "burst").count, 4);
  assert.match(formatAbuseAlert(alerts.find((a) => a.kind === "repeat"), "PND"), /<@a3> \*\*2 fois en 24 h\*\*/);
  // Un 2e bot qui vérifie juste après ne renvoie rien (une seule alerte par 30 min).
  assert.deepEqual(await checkStaffAbuse({ guildId, moderatorId: mod, targetId: "a3", action: "warn", bot: "guard" }), []);
  // L'owner n'est jamais signalé ; alertes coupées = rien.
  assert.deepEqual(await checkStaffAbuse({ guildId, moderatorId: OWNER, targetId: "a3", action: "ban", bot: "fwu", ownerId: OWNER }), []);
  await setAbuseThresholds({ guildId, changes: { enabled: false }, actorId: OWNER, bot: "fwu" });
  assert.deepEqual(await checkStaffAbuse({ guildId, moderatorId: "300000000000000066", targetId: "a3", action: "warn", bot: "fwu" }), []);
  const { rows } = await sharedQuery("SELECT count(*)::int AS n FROM config_changes WHERE guild_id = $1 AND entity = 'staff_abuse'", [guildId]);
  assert.equal(rows[0].n, 2);
});

pgTest("stats du staff : sanctions, commandes et refus de quota regroupés par membre sur la période", async () => {
  const { loadCentralStaffActivity } = await import("./staff-stats.js");
  const guildId = "stats-test";
  await recordSanction({ guildId, targetId: "t1", moderatorId: "m1", action: "warn", reason: "", bot: "fwu" });
  await recordSanction({ guildId, targetId: "t2", moderatorId: "m1", action: "warn", reason: "", bot: "guard" });
  await recordSanction({ guildId, targetId: "t2", moderatorId: "m1", action: "kick", reason: "", bot: "fwu", at: new Date(Date.now() - 40 * 86_400_000).toISOString() });
  await logCommandUsage({ guildId, userId: "m1", bot: "fwu", command: "warn", outcome: "ok" });
  const data = await loadCentralStaffActivity(guildId, 30);
  assert.deepEqual(data.sanctions.map((s) => [s.userId, s.action, s.count]), [["m1", "warn", 2]], "la sanction de plus de 30 jours est exclue");
  assert.equal(data.usage[0].count, 1);
  assert.deepEqual(data.violations, []);
});

test("AUTHORITY doubles a quota, never opens a forbidden command", () => {
  assert.equal(effectiveQuotaLimit(2, true), 4);
  assert.equal(effectiveQuotaLimit(2, false), 2);
  assert.equal(effectiveQuotaLimit(0, true), 0);
  assert.equal(effectiveQuotaLimit(null, true), null);
});

pgTest("AUTHORITY: an approved exception doubles the quota; a failing check counts as none", async () => {
  const user = "300000000000000077";
  const yes = async () => true;
  const results = [];
  for (let i = 0; i < 5; i++) results.push(await consumeQuota({ guildId: G, userId: user, command: "tempmute", tier: 50, bot: "fwu", exceptionCheck: yes }));
  assert.deepEqual(results.map((r) => r.allowed), [true, true, true, true, false]);
  assert.equal(results[0].authority, true);
  const other = "300000000000000078";
  const broken = async () => { throw new Error("registre indisponible"); };
  const r = [];
  for (let i = 0; i < 3; i++) r.push(await consumeQuota({ guildId: G, userId: other, command: "tempmute", tier: 50, bot: "fwu", exceptionCheck: broken }));
  assert.deepEqual(r.map((x) => x.allowed), [true, true, false]);
  // No moderation access: an exception never replaces it.
  assert.equal((await consumeQuota({ guildId: G, userId: "300000000000000079", command: "tempmute", tier: null, bot: "fwu", exceptionCheck: yes })).allowed, false);
});

test("statistiques d'usage : source de la commande, ligne sans contenu, totaux bornés", async () => {
  const { shapeUsage, usageEntry, USAGE_MAX_ROWS } = await import("./usage-stats.js");
  const base = { guildId: "g", user: { id: "u" }, commandName: "malus", options: { getSubcommand: () => "perroquet" } };
  assert.deepEqual(usageEntry(base, "suckme"), { guildId: "g", userId: "u", bot: "suckme", command: "malus perroquet", outcome: "ok", detail: "usage:slash" });
  assert.equal(usageEntry({ ...base, __commandPanel: true }, "suckme").detail, "usage:menu");
  assert.equal(usageEntry({ ...base, __prefixBridge: true, options: { getSubcommand: () => { throw new Error("aucune"); } } }, "suckme").command, "malus");
  const rows = Array.from({ length: USAGE_MAX_ROWS + 5 }, (_, i) => ({ bot: "fisc", command: `c${i}`, n: "2", users: "1" }));
  const shaped = shapeUsage(rows);
  assert.equal(shaped.commands.length, USAGE_MAX_ROWS);
  assert.equal(shaped.total, USAGE_MAX_ROWS * 2);
  assert.deepEqual(Object.keys(shaped.commands[0]).sort(), ["bot", "command", "count", "users"]);
});
