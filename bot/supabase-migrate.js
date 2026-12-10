// Application automatique et sûre des migrations Supabase pendant /maj lancer (décision 147).
//
// Règles :
// - registre = supabase_migrations.schema_migrations (le même que la CLI et le connecteur Supabase) ;
//   une migration est en attente si son nom n'y figure pas, si elle n'était pas déjà livrée par la
//   version installée, et si elle est classée après la dernière migration enregistrée (repère haut) ;
// - jamais de migration destructive en automatique (DROP TABLE/COLUMN/SCHEMA, TRUNCATE, DELETE,
//   UPDATE, changement de type, CONCURRENTLY) : la mise à jour s'arrête avant tout changement ;
// - chaque migration et son inscription au registre passent dans une seule transaction : un échec
//   annule tout, rien n'est appliqué à moitié, et une relance ne rejoue jamais une migration inscrite ;
// - l'identifiant de connexion est lu dans un fichier privé du VPS, jamais affiché ni journalisé.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FILE_PATTERN = /^(\d{12,14})_([a-z0-9_]+)\.sql$/;

export function parseMigrationFile(fileName) {
  const match = FILE_PATTERN.exec(String(fileName));
  return match ? { file: fileName, version: match[1], name: match[2] } : null;
}

function stripSqlNoise(sql) {
  return String(sql)
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .replace(/\$([a-z_]*)\$[\s\S]*?\$\1\$/gi, " ")
    .replace(/'(?:[^']|'')*'/g, "''");
}

const DESTRUCTIVE_RULES = [
  ["drop_table", /\bdrop\s+table\b/i],
  ["drop_schema", /\bdrop\s+schema\b/i],
  ["drop_database", /\bdrop\s+database\b/i],
  ["drop_column", /\bdrop\s+column\b/i],
  ["truncate", /\btruncate\b/i],
  ["delete", /\bdelete\s+from\b/i],
  ["update", /\bupdate\s+[\w."]+\s+set\b/i],
  ["alter_type", /\balter\s+column\s+[\w"]+\s+(?:set\s+data\s+)?type\b/i],
  ["concurrently", /\bconcurrently\b/i],
];

// Code bodies ($$ … $$) are left out on purpose: a function that deletes rows when called is not a
// migration that deletes rows; the statements actually executed by the migration are what count.
export function destructiveReasons(sql) {
  const body = stripSqlNoise(sql);
  return DESTRUCTIVE_RULES.filter(([, rule]) => rule.test(body)).map(([code]) => code);
}

export function pendingMigrations({ files, ledgerNames, baselineFiles = [] }) {
  const parsed = files.map(parseMigrationFile).filter(Boolean).sort((a, b) => a.file.localeCompare(b.file));
  const applied = new Set(ledgerNames);
  const baseline = new Set(baselineFiles);
  let highWater = -1;
  parsed.forEach((migration, index) => {
    if (applied.has(migration.name)) highWater = index;
  });
  return parsed.filter((migration, index) => index > highWater && !applied.has(migration.name) && !baseline.has(migration.file));
}

export function planMigrations({ directory, ledgerNames, baselineFiles }) {
  const files = fs.readdirSync(directory).filter((name) => name.endsWith(".sql"));
  const invalid = files.filter((name) => !parseMigrationFile(name));
  const pending = pendingMigrations({ files, ledgerNames, baselineFiles }).map((migration) => {
    const sql = fs.readFileSync(path.join(directory, migration.file), "utf8");
    return { ...migration, sql, sha256: createHash("sha256").update(sql).digest("hex"), destructive: destructiveReasons(sql) };
  });
  return { invalid, pending, refused: pending.filter((migration) => migration.destructive.length > 0) };
}

const LEDGER_SQL = `create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text)`;
const LOCK_KEY = 4711_0147;

export async function applyMigrations(client, plan, log = () => {}) {
  const applied = [];
  for (const migration of plan.pending) {
    await client.query("begin");
    try {
      await client.query("set local lock_timeout = '10s'");
      await client.query("set local statement_timeout = '120s'");
      await client.query(migration.sql);
      await client.query(
        "insert into supabase_migrations.schema_migrations (version, name, statements) values ($1, $2, $3)",
        [migration.version, migration.name, [`-- sha256:${migration.sha256}`]],
      );
      await client.query("commit");
      applied.push(migration.file);
      log(`appliquée : ${migration.file}`);
    } catch (error) {
      await client.query("rollback").catch(() => {});
      const failure = new Error(`migration ${migration.file} annulée (${error?.code || "erreur"})`);
      failure.applied = applied;
      throw failure;
    }
  }
  return applied;
}

export const EXIT = Object.freeze({ ok: 0, failed: 1, usage: 2, noCredential: 3, refused: 4 });

function readCredential(file) {
  // One descriptor for the check and the read: the file cannot be swapped between them.
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  } catch {
    return { error: "absent" };
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || (stat.mode & 0o077) !== 0) return { error: "permissions" };
    const value = fs.readFileSync(fd, "utf8").trim();
    return /^postgres(?:ql)?:\/\//.test(value) ? { value } : { error: "format" };
  } finally {
    fs.closeSync(fd);
  }
}

export async function runCli(argv, { env = process.env, log = console.log } = {}) {
  const args = Object.fromEntries(argv.reduce((pairs, token, index) => (token.startsWith("--") ? [...pairs, [token.slice(2), argv[index + 1]]] : pairs), []));
  if (!args.dir || !args["db-url-file"] || !args["pg-from"]) {
    log("usage : supabase-migrate.js --dir <migrations> --db-url-file <fichier> --pg-from <dossier bot installé> [--baseline <dossier>] [--ca <fichier>] [--check]");
    return EXIT.usage;
  }
  const baselineFiles = args.baseline && fs.existsSync(args.baseline) ? fs.readdirSync(args.baseline).filter((name) => name.endsWith(".sql")) : [];
  const credential = readCredential(args["db-url-file"]);
  if (credential.error) {
    // Without the database we cannot read the ledger: report what the version brings and stop safely.
    const local = planMigrations({ directory: args.dir, ledgerNames: [], baselineFiles });
    if (local.pending.length === 0) {
      log("Migrations Supabase : aucune nouvelle migration par rapport à la version installée.");
      return EXIT.ok;
    }
    log(`Migrations Supabase en attente (${local.pending.map((m) => m.file).join(", ")}), identifiant de base ${credential.error === "absent" ? "absent" : `refusé (${credential.error})`} : ${args["db-url-file"]}.`);
    return EXIT.noCredential;
  }
  const requireFromBot = createRequire(path.join(path.resolve(args["pg-from"]), "package.json"));
  const { Client } = requireFromBot("pg");
  const ca = args.ca && fs.existsSync(args.ca) ? fs.readFileSync(args.ca, "utf8") : null;
  if (!ca) log("⚠️ Certificat Supabase absent : connexion chiffrée sans vérification de l'autorité (ajoute le certificat pour la vérifier).");
  const client = new Client({ connectionString: credential.value, ssl: ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false }, application_name: "fwu-maj", connectionTimeoutMillis: 15_000 });
  try {
    await client.connect();
    await client.query("select pg_advisory_lock($1)", [LOCK_KEY]);
    await client.query(LEDGER_SQL);
    const { rows } = await client.query("select name from supabase_migrations.schema_migrations where name is not null");
    const plan = planMigrations({ directory: args.dir, ledgerNames: rows.map((row) => row.name), baselineFiles });
    if (plan.invalid.length) log(`Fichiers ignorés (nom non conforme) : ${plan.invalid.join(", ")}`);
    if (plan.refused.length) {
      log(`Migrations destructives refusées en automatique : ${plan.refused.map((m) => `${m.file} [${m.destructive.join(",")}]`).join(" ; ")}. Rien n'a été appliqué.`);
      return EXIT.refused;
    }
    if (plan.pending.length === 0) {
      log("Migrations Supabase : déjà à jour.");
      return EXIT.ok;
    }
    if (Object.hasOwn(args, "check") || env.FWU_MIGRATIONS_CHECK_ONLY === "1") {
      log(`Migrations Supabase à appliquer : ${plan.pending.map((m) => m.file).join(", ")} (vérification seule).`);
      return EXIT.ok;
    }
    const applied = await applyMigrations(client, plan, log);
    log(`Migrations Supabase appliquées : ${applied.length}.`);
    return EXIT.ok;
  } catch (error) {
    const applied = error?.applied?.length ? ` ; déjà appliquées et conservées : ${error.applied.join(", ")}` : "";
    log(`❌ Migrations Supabase : ${error?.message?.startsWith("migration ") ? error.message : `connexion ou lecture impossible (${error?.code || "erreur"})`}${applied}.`);
    return EXIT.failed;
  } finally {
    await client.end().catch(() => {});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli(process.argv.slice(2)).then((code) => process.exit(code));
}
