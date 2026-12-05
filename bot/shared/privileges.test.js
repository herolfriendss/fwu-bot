// Matrice des privilèges PostgreSQL : cohérence avec les migrations, et vrais refus sur
// PostgreSQL (SHARED_DATABASE_URL_TEST). Les rôles de test portent un préfixe aléatoire et
// sont supprimés à la fin : rien n'est laissé sur le serveur de test.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readdirSync, readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";

import {
  PRIVILEGE_GROUPS, PROFILE_PRIVILEGES, SHARED_TABLES, buildPrivilegeSql, compareAudit,
  effectivePrivileges, groupRoleName, loginRoleName, privilegeAuditSql,
} from "./privileges.js";
import { closeSharedDb, initSharedDb, sharedQuery } from "./db.js";
import { runSharedMigrations } from "./migrate.js";
import { consumeQuota, refundQuota, setQuota, addExemption } from "./quotas.js";
import { setRoleTier } from "./tiers.js";
import { recordSanction, logCommandUsage, setOutboxPathForTests } from "./audit.js";
import { listMemberSanctions } from "./sanctions.js";
import { checkStaffAbuse, setAbuseThresholds } from "./staff-abuse.js";
import { setStaffFreeze, liftStaffFreeze } from "./freeze.js";
import { consumeActionQuota } from "./action-quotas.js";

const TEST_URL = process.env.SHARED_DATABASE_URL_TEST;
const pgTest = TEST_URL ? test : test.skip;
const MIGRATIONS = new URL("./migrations/", import.meta.url);
const schema = `fwu_priv_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
const prefix = `t${randomBytes(4).toString("hex")}_`;
const G = "300000000000000001";
const MOD = "300000000000000002";
const TARGET = "300000000000000003";
const passwords = {};
setOutboxPathForTests(join(mkdtempSync(join(tmpdir(), "fwu-priv-")), "outbox.jsonl"));

function migrationTables() {
  const names = new Set(["schema_migrations"]);
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql"))) {
    for (const match of readFileSync(new URL(file, MIGRATIONS), "utf8").matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\w+)/g)) names.add(match[1]);
  }
  return names;
}

// ── Tests purs ─────────────────────────────────────────────────────────────

test("la matrice couvre exactement les tables des migrations", () => {
  assert.deepEqual([...migrationTables()].sort(), [...SHARED_TABLES].sort());
  for (const def of Object.values(PRIVILEGE_GROUPS)) {
    for (const table of Object.keys(def.tables)) assert.ok(SHARED_TABLES.includes(table), table);
  }
});

test("chaque profil spécialisé a une matrice ; PRIME reste propriétaire du schéma", () => {
  const source = readFileSync(new URL("../../src/lib/bot-profiles.ts", import.meta.url), "utf8");
  const active = JSON.parse(source.match(/ACTIVE_BOT_PROFILE_IDS = (\[[^\]]+\])/)[1]);
  assert.deepEqual(Object.keys(PROFILE_PRIVILEGES).sort(), active.filter((p) => p !== "fwu").sort());
  for (const groups of Object.values(PROFILE_PRIVILEGES)) assert.ok(groups.includes("gate"));
});

test("aucun bot spécialisé ne peut modifier la configuration SYS+ ni effacer une preuve", () => {
  const config = ["quotas", "role_tiers", "sanction_types", "quota_exemptions", "bot_whitelist", "action_quotas", "staff_abuse_thresholds", "embeds", "screening_config", "rules_drafts", "schema_migrations"];
  for (const profile of Object.keys(PROFILE_PRIVILEGES)) {
    const p = effectivePrivileges(profile);
    for (const table of config) assert.ok(!p[table]?.insert && !p[table]?.update && !p[table]?.delete, `${profile} → ${table}`);
    for (const table of ["sanctions", "command_usage", "quota_violations", "config_changes", "staff_abuse_alerts"]) {
      assert.ok(!p[table]?.delete && !p[table]?.update, `${profile} efface/modifie ${table}`);
    }
    assert.ok(!p.staff_freeze?.delete, `${profile} lève un gel`);
  }
  // Seul GUARD gèle le staff (anti-nuke) ; FDPDLAVOC sanctionne mais ne gèle pas.
  assert.equal(effectivePrivileges("guard").staff_freeze.insert, true);
  assert.equal(effectivePrivileges("fdpdlavoc").staff_freeze.insert, undefined);
  // LE FISC ne lit pas les sanctions.
  assert.equal(effectivePrivileges("fisc").sanctions, undefined);
});

test("le SQL généré est sans secret, sans privilège global et rejouable", () => {
  const sql = buildPrivilegeSql();
  assert.doesNotMatch(sql, /PASSWORD|SUPERUSER\b(?<!NOSUPERUSER)|\bCREATEDB\b(?<!NOCREATEDB)|ALL PRIVILEGES|DROP /i);
  assert.match(sql, /NOBYPASSRLS/);
  assert.match(sql, /REVOKE ALL ON ALL TABLES IN SCHEMA public FROM fwu_rt_gate;/);
  assert.match(sql, /GRANT UPDATE \(refunded\) ON public\.quota_usage TO fwu_rt_gate;/);
  assert.match(sql, /GRANT fwu_rt_autofreeze TO fwu_bot_guard;/);
  assert.match(sql, /REVOKE fwu_rt_autofreeze FROM fwu_bot_fisc;/);
  assert.doesNotMatch(sql, /GRANT fwu_rt_moderation TO fwu_bot_fisc;/);
  assert.throws(() => buildPrivilegeSql({ schema: "public; DROP" }), /schéma invalide/);
  assert.throws(() => buildPrivilegeSql({ profiles: ["fwu"] }), /Profil inconnu/);
  assert.equal(groupRoleName("gate"), "fwu_rt_gate");
  assert.equal(loginRoleName("fisc"), "fwu_bot_fisc");
});

// ── PostgreSQL réel ────────────────────────────────────────────────────────

function urlFor(profile) {
  const url = new URL(TEST_URL);
  url.username = loginRoleName(profile, prefix);
  url.password = passwords[profile];
  return url.toString();
}

async function asProfile(profile) {
  await closeSharedDb();
  await initSharedDb({ PND_BOT_PROFILE: profile, [`SHARED_DATABASE_URL_${profile.toUpperCase()}`]: urlFor(profile), SHARED_DATABASE_SCHEMA: schema });
}

async function denied(promise) {
  await assert.rejects(promise, (error) => error?.code === "42501");
}

before(async () => {
  if (!TEST_URL) return;
  const admin = new pg.Client({ connectionString: TEST_URL });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  await admin.end();
  await initSharedDb({ SHARED_DATABASE_URL: TEST_URL, SHARED_DATABASE_SCHEMA: schema, PND_BOT_PROFILE: "fwu" });
  await runSharedMigrations();
  // Configuration posée par PRIME (propriétaire), comme en production.
  await setQuota({ guildId: G, command: "ban", tier: 5, maxUses: 3, windowSeconds: 3600, actorId: MOD, owner: MOD, bot: "fwu" });
  await setQuota({ guildId: G, command: "mv", tier: 5, maxUses: 3, windowSeconds: 3600, actorId: MOD, owner: MOD, bot: "fwu" });
  await setAbuseThresholds({ guildId: G, changes: { enabled: true }, actorId: MOD, bot: "fwu" });
  await closeSharedDb();

  const su = new pg.Client({ connectionString: TEST_URL });
  await su.connect();
  try {
    await su.query(buildPrivilegeSql({ schema, prefix }));
    for (const profile of Object.keys(PROFILE_PRIVILEGES)) {
      passwords[profile] = randomBytes(18).toString("hex");
      await su.query(`ALTER ROLE ${loginRoleName(profile, prefix)} PASSWORD '${passwords[profile]}'`);
    }
  } finally {
    await su.end();
  }
});

after(async () => {
  await closeSharedDb();
  if (!TEST_URL) return;
  const su = new pg.Client({ connectionString: TEST_URL });
  await su.connect();
  await su.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  for (const profile of Object.keys(PROFILE_PRIVILEGES)) await su.query(`DROP ROLE IF EXISTS ${loginRoleName(profile, prefix)}`);
  for (const group of Object.keys(PRIVILEGE_GROUPS)) await su.query(`DROP ROLE IF EXISTS ${groupRoleName(group, prefix)}`);
  await su.end();
});

pgTest("les privilèges réels de chaque rôle correspondent exactement à la matrice", async () => {
  const su = new pg.Client({ connectionString: TEST_URL });
  await su.connect();
  try {
    for (const profile of Object.keys(PROFILE_PRIVILEGES)) {
      const { rows } = await su.query(privilegeAuditSql({ schema }), [loginRoleName(profile, prefix)]);
      assert.equal(rows.length, SHARED_TABLES.length);
      assert.deepEqual(compareAudit(profile, rows), [], profile);
    }
    const { rows } = await su.query("SELECT rolsuper, rolcreatedb, rolcreaterole, rolbypassrls, rolreplication FROM pg_roles WHERE rolname LIKE $1", [`${prefix}%`]);
    assert.ok(rows.length >= 13);
    for (const row of rows) assert.ok(Object.values(row).every((v) => v === false));
    // Rejouer le script ne casse rien (idempotent).
    await su.query(buildPrivilegeSql({ schema, prefix }));
  } finally {
    await su.end();
  }
});

pgTest("GUARD : quota, remboursement, sanction, abus et gel automatique fonctionnent", async () => {
  await asProfile("guard");
  const decision = await consumeQuota({ guildId: G, userId: MOD, command: "ban", tier: 5, bot: "guard", exceptionCheck: async () => false });
  assert.equal(decision.allowed, true);
  assert.equal(await refundQuota(decision.usageId), true);
  assert.equal((await recordSanction({ guildId: G, targetId: TARGET, moderatorId: MOD, action: "ban", reason: "test", bot: "guard" })).stored, "db");
  assert.equal((await listMemberSanctions(G, TARGET)).total, 1);
  assert.ok(Array.isArray(await checkStaffAbuse({ guildId: G, moderatorId: MOD, targetId: TARGET, action: "ban", bot: "guard" })));
  assert.equal((await logCommandUsage({ guildId: G, userId: MOD, bot: "guard", command: "ban", outcome: "ok" })).stored, "db");
  assert.ok(await setStaffFreeze({ guildId: G, seconds: 120, reason: "anti-nuke", actorId: "bot", bot: "guard" }));
});

pgTest("GUARD : configuration SYS+, DDL et effacement de preuves refusés", async () => {
  await asProfile("guard");
  await denied(setQuota({ guildId: G, command: "ban", tier: 5, maxUses: 99, windowSeconds: 3600, actorId: MOD, owner: MOD, bot: "guard" }));
  await denied(setRoleTier({ guildId: G, roleId: "1", tier: 1, actorId: MOD, bot: "guard" }));
  await denied(addExemption({ guildId: G, userId: MOD, actorId: MOD, owner: MOD, bot: "guard" }));
  await denied(setAbuseThresholds({ guildId: G, changes: { enabled: false }, actorId: MOD, bot: "guard" }));
  await denied(liftStaffFreeze({ guildId: G, actorId: MOD, bot: "guard" }));
  await denied(sharedQuery("DELETE FROM sanctions"));
  await denied(sharedQuery("UPDATE sanctions SET reason = 'x'"));
  await denied(sharedQuery("UPDATE quota_usage SET user_id = 'x'"));
  await denied(sharedQuery("TRUNCATE quota_usage"));
  await denied(sharedQuery("SELECT * FROM config_changes"));
  await denied(sharedQuery("CREATE TABLE intrus(id int)"));
  await denied(sharedQuery("DROP TABLE quotas"));
});

pgTest("FDPDLAVOC : gel respecté (quota mv), sanctions et gel du staff refusés", async () => {
  await asProfile("fdpdlavoc");
  // Le gel posé par GUARD au test précédent s'applique aussi à FDPDLAVOC (lecture de staff_freeze).
  const decision = await consumeQuota({ guildId: G, userId: MOD, command: "mv", tier: 5, bot: "fdpdlavoc", exceptionCheck: async () => false });
  assert.equal(decision.reason, "frozen");
  await denied(sharedQuery("SELECT * FROM sanctions"));
  await denied(setStaffFreeze({ guildId: G, seconds: 120, reason: "x", actorId: "bot", bot: "fdpdlavoc" }));
});

pgTest("LE FISC : contrôle des quotas et journal permis, sanctions et gel refusés", async () => {
  await asProfile("fisc");
  const action = await consumeActionQuota({ guildId: G, userId: MOD, roleIds: [], action: "dog", bot: "fisc" });
  assert.equal(typeof action.allowed, "boolean");
  assert.equal((await logCommandUsage({ guildId: G, userId: MOD, bot: "fisc", command: "pay", outcome: "ok" })).stored, "db");
  await denied(sharedQuery("SELECT * FROM sanctions"));
  await denied(recordSanction({ guildId: G, targetId: TARGET, moderatorId: MOD, action: "ban", reason: "", bot: "fisc" }));
  await denied(sharedQuery("INSERT INTO staff_freeze(guild_id, until, reason, created_by) VALUES ('1', now(), '', '1')"));
  await denied(sharedQuery("SELECT * FROM command_usage"));
});
