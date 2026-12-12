import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyMigrations, destructiveReasons, EXIT, parseMigrationFile, pendingMigrations, planMigrations, runCli } from "./supabase-migrate.js";

const REPO_MIGRATIONS = fileURLToPath(new URL("../supabase/migrations/", import.meta.url));

test("migration file names give a version and a ledger name", () => {
  assert.deepEqual(parseMigrationFile("202612100001_bot_ai_memory_audit.sql"), { file: "202612100001_bot_ai_memory_audit.sql", version: "202612100001", name: "bot_ai_memory_audit" });
  assert.equal(parseMigrationFile("notes.sql"), null);
  assert.equal(parseMigrationFile("202612100001_Bad-Name.sql"), null);
});

test("pending = not in the ledger, not shipped by the installed version, after the high-water mark", () => {
  const files = ["202611010001_a.sql", "202611020001_b.sql", "202611030001_c.sql", "202611040001_d.sql"];
  // b recorded: a (before it, applied by hand long ago) is not replayed.
  assert.deepEqual(pendingMigrations({ files, ledgerNames: ["b"] }).map((m) => m.name), ["c", "d"]);
  assert.deepEqual(pendingMigrations({ files, ledgerNames: ["b"], baselineFiles: ["202611030001_c.sql"] }).map((m) => m.name), ["d"]);
  assert.deepEqual(pendingMigrations({ files, ledgerNames: ["d"] }), []);
  assert.deepEqual(pendingMigrations({ files, ledgerNames: [] }).map((m) => m.name), ["a", "b", "c", "d"]);
});

test("the real repository state: the AI memory audit, the admin snapshots, the console access and the console actions are pending after ai_slots_server_only_policy", () => {
  const plan = planMigrations({ directory: REPO_MIGRATIONS, ledgerNames: ["bot_authority_console", "ai_slots_server_only_policy"], baselineFiles: [] });
  assert.deepEqual(plan.invalid, []);
  assert.deepEqual(plan.pending.map((m) => m.file), ["202612100001_bot_ai_memory_audit.sql", "202612110001_bot_admin_snapshots.sql", "202612120001_console_access_and_qg.sql", "202612120002_bot_console_actions.sql"]);
  assert.deepEqual(plan.refused, []);
  assert.match(plan.pending[0].sha256, /^[0-9a-f]{64}$/);
});

test("destructive statements are detected; comments, strings and function bodies are not", () => {
  for (const [sql, code] of [
    ["drop table public.x;", "drop_table"],
    ["alter table x drop column y;", "drop_column"],
    ["truncate public.x;", "truncate"],
    ["delete from public.x where id = 1;", "delete"],
    ["update public.x set a = 1;", "update"],
    ["alter table x alter column y type bigint;", "alter_type"],
    ["create index concurrently i on x (y);", "concurrently"],
    ["DROP SCHEMA s CASCADE;", "drop_schema"],
  ]) assert.deepEqual(destructiveReasons(sql), [code], sql);
  assert.deepEqual(destructiveReasons("-- drop table x\ncreate table if not exists x (id int); /* truncate x */ comment on table x is 'delete from y';"), []);
  assert.deepEqual(destructiveReasons("create or replace function f() returns void language plpgsql as $$ begin delete from x; end $$;"), []);
  assert.deepEqual(destructiveReasons("alter table x add column y int references z on update cascade; drop policy if exists p on x;"), []);
});

test("no migration shipped in the repository is classified destructive", () => {
  const plan = planMigrations({ directory: REPO_MIGRATIONS, ledgerNames: [], baselineFiles: [] });
  assert.equal(plan.invalid.length, 0);
  assert.deepEqual(plan.refused.map((m) => `${m.file}:${m.destructive}`), []);
});

function fakeClient({ failOn } = {}) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push(params ? [sql, params] : sql);
      if (failOn && sql === failOn) throw Object.assign(new Error("boom"), { code: "42P07" });
      return { rows: [] };
    },
  };
}

test("each migration and its ledger row commit together; a failure rolls back and stops", async () => {
  const plan = { pending: [
    { file: "1_a.sql", version: "1", name: "a", sql: "create table a ()", sha256: "x" },
    { file: "2_b.sql", version: "2", name: "b", sql: "create table b ()", sha256: "y" },
    { file: "3_c.sql", version: "3", name: "c", sql: "create table c ()", sha256: "z" },
  ] };
  const client = fakeClient({ failOn: "create table b ()" });
  await assert.rejects(applyMigrations(client, plan), (error) => {
    assert.deepEqual(error.applied, ["1_a.sql"]);
    assert.match(error.message, /2_b\.sql annulée \(42P07\)/);
    return true;
  });
  const flat = client.calls.map((call) => (Array.isArray(call) ? call[0] : call));
  assert.deepEqual(flat.filter((sql) => /^(begin|commit|rollback)$/.test(sql)), ["begin", "commit", "begin", "rollback"]);
  assert.ok(!flat.includes("create table c ()"), "stops at the first failure");
  const ledger = client.calls.find((call) => Array.isArray(call));
  assert.deepEqual(ledger[1].slice(0, 2), ["1", "a"]);
});

test("without the database credential: nothing new passes, a pending migration stops the update", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fwu-mig-"));
  const migrations = path.join(dir, "new");
  const baseline = path.join(dir, "installed");
  fs.mkdirSync(migrations);
  fs.mkdirSync(baseline);
  fs.writeFileSync(path.join(migrations, "202611010001_a.sql"), "create table if not exists a ();");
  fs.writeFileSync(path.join(baseline, "202611010001_a.sql"), "create table if not exists a ();");
  const lines = [];
  const args = ["--dir", migrations, "--baseline", baseline, "--db-url-file", path.join(dir, "absent"), "--pg-from", dir];
  assert.equal(await runCli(args, { log: (line) => lines.push(line) }), EXIT.ok);
  fs.writeFileSync(path.join(migrations, "202611020001_b.sql"), "create table if not exists b ();");
  assert.equal(await runCli(args, { log: (line) => lines.push(line) }), EXIT.noCredential);
  assert.match(lines.at(-1), /202611020001_b\.sql/);
  // A credential readable by others is refused, and its value never reaches the log.
  const secret = path.join(dir, "url");
  fs.writeFileSync(secret, "postgresql://user:s3cr3t@db.example.invalid:5432/postgres", { mode: 0o644 });
  fs.chmodSync(secret, 0o644);
  assert.equal(await runCli([...args.slice(0, 4), "--db-url-file", secret, "--pg-from", dir], { log: (line) => lines.push(line) }), EXIT.noCredential);
  assert.match(lines.at(-1), /refusé \(permissions\)/);
  assert.ok(lines.every((line) => !line.includes("s3cr3t")));
  assert.equal(await runCli(["--dir", migrations], { log: () => {} }), EXIT.usage);
});

test("real PostgreSQL: applies once, records the ledger, a rerun changes nothing, a failure leaves no trace", { skip: !process.env.SHARED_DATABASE_URL_TEST }, async () => {
  const { createRequire } = await import("node:module");
  const { Client } = createRequire(import.meta.url)("pg");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fwu-mig-pg-"));
  const migrations = path.join(dir, "m");
  fs.mkdirSync(migrations);
  const schema = `fwu_mig_${process.pid}`;
  fs.writeFileSync(path.join(migrations, "209901010001_fwu_mig_test_one.sql"), `create schema if not exists ${schema}; create table ${schema}.one (id int primary key);`);
  const url = path.join(dir, "url");
  fs.writeFileSync(url, process.env.SHARED_DATABASE_URL_TEST, { mode: 0o600 });
  const fileUrl = new URL(process.env.SHARED_DATABASE_URL_TEST);
  const plain = fileUrl.hostname === "localhost" || fileUrl.hostname === "127.0.0.1";
  const lines = [];
  const args = ["--dir", migrations, "--db-url-file", url, "--pg-from", path.dirname(fileURLToPath(import.meta.url))];
  const db = new Client({ connectionString: process.env.SHARED_DATABASE_URL_TEST });
  await db.connect();
  try {
    if (!plain) return;
    // Local test server has no TLS: the runner must still connect, so let pg fall back via sslmode=disable.
    fs.writeFileSync(url, `${process.env.SHARED_DATABASE_URL_TEST}${process.env.SHARED_DATABASE_URL_TEST.includes("?") ? "&" : "?"}sslmode=disable`, { mode: 0o600 });
    assert.equal(await runCli([...args, "--check"], { log: (line) => lines.push(line) }), EXIT.ok, lines.join("\n"));
    assert.match(lines.at(-1), /vérification seule/);
    assert.equal((await db.query("select to_regclass($1) as t", [`${schema}.one`])).rows[0].t, null, "--check applies nothing");
    assert.equal(await runCli(args, { log: (line) => lines.push(line) }), EXIT.ok, lines.join("\n"));
    assert.match(lines.join("\n"), /appliquée : 209901010001_fwu_mig_test_one\.sql/);
    assert.equal(await runCli(args, { log: (line) => lines.push(line) }), EXIT.ok);
    assert.match(lines.at(-1), /déjà à jour/);
    fs.writeFileSync(path.join(migrations, "209901010002_fwu_mig_test_two.sql"), `create table ${schema}.two (id int); create table ${schema}.one (id int);`);
    assert.equal(await runCli(args, { log: (line) => lines.push(line) }), EXIT.failed);
    const two = await db.query("select to_regclass($1) as t", [`${schema}.two`]);
    assert.equal(two.rows[0].t, null, "the failed migration is rolled back entirely");
    const ledger = await db.query("select name from supabase_migrations.schema_migrations where name like 'fwu_mig_test_%' order by name");
    assert.deepEqual(ledger.rows.map((row) => row.name), ["fwu_mig_test_one"]);
    fs.writeFileSync(path.join(migrations, "209901010003_fwu_mig_test_three.sql"), `drop table ${schema}.one;`);
    fs.rmSync(path.join(migrations, "209901010002_fwu_mig_test_two.sql"));
    assert.equal(await runCli(args, { log: (line) => lines.push(line) }), EXIT.refused);
    assert.notEqual((await db.query("select to_regclass($1) as t", [`${schema}.one`])).rows[0].t, null);
    assert.ok(lines.every((line) => !line.includes(fileUrl.password || "\u0000")));
  } finally {
    await db.query(`drop schema if exists ${schema} cascade`);
    await db.query("delete from supabase_migrations.schema_migrations where name like 'fwu_mig_test_%'").catch(() => {});
    await db.end();
  }
});

test("/maj pipeline: migrations run after the integrity check and before any code is packaged or installed", () => {
  const script = fs.readFileSync(fileURLToPath(new URL("../scripts/installation/fwu-auto-update.sh", import.meta.url)), "utf8");
  const at = (needle) => {
    const index = script.indexOf(needle);
    assert.notEqual(index, -1, needle);
    return index;
  };
  const migrate = at('node "$REPO/bot/supabase-migrate.js"');
  const backup = at('bash "$REPO/scripts/installation/fwu-sauvegarde.sh"');
  assert.ok(at("Archive incomplète") < backup && backup < migrate, "intégrité, puis sauvegarde, puis migrations");
  assert.match(script, /fwu-sauvegarde\.sh" <\/dev\/null 9>&- \\\n    \|\| fail "Sauvegarde avant mise à jour impossible/);
  assert.ok(migrate < at('status running "Préparation des paquets"'));
  assert.ok(migrate < at('bash "$H/FWU-installation/update-1942.sh"'));
  assert.match(script, /3\) fail "Migrations Supabase en attente/);
  assert.match(script, /4\) fail "Migration destructive refusée/);
  assert.match(script, /\*\) fail "Migrations Supabase en échec/);
  assert.match(script, /\[\[ "\$\{FWU_UPDATE_DRY_RUN:-\}" == "1" \]\] && CHECK_ONLY=\(--check\)/);
  assert.match(script, /"\$\{CHECK_ONLY\[@\]\}" <\/dev\/null/);
  assert.doesNotMatch(script, /elles doivent déjà être appliquées/);
});

test("every table created by a Supabase migration enables row level security and grants nothing to anon", () => {
  const all = fs.readdirSync(REPO_MIGRATIONS).filter((name) => name.endsWith(".sql")).map((name) => fs.readFileSync(path.join(REPO_MIGRATIONS, name), "utf8")).join("\n");
  const created = [...all.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?(\w+)"?/gi)].map((match) => match[1].toLowerCase());
  assert.ok(created.length >= 10, "audit vide");
  const missing = [...new Set(created)].filter((table) => !new RegExp(`alter\\s+table\\s+(?:if\\s+exists\\s+)?(?:public\\.)?"?${table}"?\\s+enable\\s+row\\s+level\\s+security`, "i").test(all));
  assert.deepEqual(missing, []);
  assert.doesNotMatch(all, /grant\s+[^;]*\bto\s+(?:anon|authenticated)\b/i);
});
