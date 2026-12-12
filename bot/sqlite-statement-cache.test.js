import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { cachePreparedStatements } from "./sqlite-statement-cache.js";

function memory() {
  return cachePreparedStatements(new DatabaseSync(":memory:"));
}

test("une connexion réutilise le statement ; une autre connexion a le sien", () => {
  const a = memory();
  const b = memory();
  a.exec("CREATE TABLE t (id INTEGER)");
  b.exec("CREATE TABLE t (id INTEGER)");
  const a1 = a.prepare("SELECT id FROM t");
  const a2 = a.prepare("SELECT id FROM t");
  const b1 = b.prepare("SELECT id FROM t");
  assert.equal(a1, a2);
  assert.notEqual(a1, b1);
  a.prepare("INSERT INTO t(id) VALUES (?)").run(7);
  assert.equal(a.prepare("SELECT id FROM t").get().id, 7);
  assert.equal(b.prepare("SELECT id FROM t").get(), undefined);
  a.close();
  b.close();
});

test("close oublie les statements : prepare ne rend plus l'ancien", () => {
  const db = memory();
  db.exec("CREATE TABLE t (id INTEGER)");
  const sql = "INSERT INTO t(id) VALUES (?)";
  const before = db.prepare(sql);
  before.run(1);
  assert.equal(db.prepare(sql), before);
  db.close();
  assert.equal(db.isOpen, false);
  assert.throws(() => db.prepare(sql), /not open/);
  assert.throws(() => before.run(2), /finalized/);
});

test("réemballer la même connexion n'empile pas les caches", () => {
  const raw = new DatabaseSync(":memory:");
  const once = cachePreparedStatements(raw);
  const twice = cachePreparedStatements(raw);
  assert.equal(once, twice);
  const sql = "SELECT 1 AS n";
  assert.equal(raw.prepare(sql), raw.prepare(sql));
  assert.equal(raw.prepare(sql).get().n, 1);
  raw.close();
});

test("iterate du même SQL peut rappeler prepare sans casser le curseur", () => {
  const db = memory();
  db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)");
  const insert = db.prepare("INSERT INTO t(name) VALUES (?)");
  insert.run("a");
  insert.run("b");
  const sql = "SELECT id, name FROM t WHERE id>=? ORDER BY id";
  const seen = [];
  for (const row of db.prepare(sql).iterate(0)) {
    seen.push([row.name, db.prepare(sql).get(row.id).name]);
  }
  assert.deepEqual(seen, [["a", "a"], ["b", "b"]]);
  const again = db.prepare(sql);
  assert.equal(again, db.prepare(sql));
  assert.equal(again.get(2).name, "b");
  db.close();
});

test("la base du bot met en cache ses prepare", async () => {
  const { db } = await import("./database.js");
  const sql = "SELECT 1 AS n";
  const stmt = db.prepare(sql);
  assert.equal(db.prepare(sql), stmt);
  assert.equal(stmt.get().n, 1);
  const pragma = db.prepare("PRAGMA journal_mode");
  assert.equal(db.prepare("PRAGMA journal_mode"), pragma);
  assert.equal(String(pragma.get().journal_mode).toLowerCase(), "wal");
});

test("cache borné : les statements les moins récemment utilisés sont oubliés", () => {
  const database = cachePreparedStatements(new DatabaseSync(":memory:"), { max: 3 });
  const first = database.prepare("SELECT 1");
  database.prepare("SELECT 2");
  database.prepare("SELECT 3");
  assert.equal(database.prepare("SELECT 1"), first, "un accès rafraîchit l'entrée");
  database.prepare("SELECT 4"); // évince SELECT 2, le plus ancien
  assert.equal(database.prepare("SELECT 1"), first);
  const again = database.prepare("SELECT 2");
  assert.equal(again.get()["2"], 2, "recompilé et utilisable");
  for (let i = 0; i < 50; i += 1) database.prepare(`SELECT ${i} AS n`).get();
  assert.equal(database.prepare("SELECT 49 AS n").get().n, 49);
  assert.notEqual(database.prepare("SELECT 1"), first, "évincé après 50 autres requêtes");
  database.close();
});
