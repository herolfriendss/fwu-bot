import assert from "node:assert/strict";
import test from "node:test";
import { guardedJob } from "./guarded-job.js";

test("tâche protégée : une erreur synchrone est notée, jamais relancée", () => {
  const codes = [];
  const run = guardedJob("x_error", () => { throw new Error("boom"); }, (code) => codes.push(code));
  assert.doesNotThrow(() => run());
  assert.doesNotThrow(() => run());
  assert.deepEqual(codes, ["x_error", "x_error"]);
});

test("tâche protégée : une promesse rejetée est notée et la tâche repart ensuite", async () => {
  const codes = [];
  let calls = 0;
  const run = guardedJob("y_error", async () => { calls += 1; throw new Error("boom"); }, (code) => codes.push(code));
  run();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(codes, ["y_error"]);
  run();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 2);
});

test("tâche protégée : pas de chevauchement tant que l'exécution précédente tourne", async () => {
  let release;
  let calls = 0;
  const run = guardedJob("z_error", () => { calls += 1; return new Promise((resolve) => { release = resolve; }); }, () => assert.fail());
  assert.equal(run(), true);
  assert.equal(run(), false, "exécution en cours : ignorée");
  release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(run(), true);
  assert.equal(calls, 2);
});

test("tâche protégée : un signalement qui échoue ne casse rien", () => {
  const run = guardedJob("w_error", () => { throw new Error("boom"); }, () => { throw new Error("log"); });
  assert.doesNotThrow(() => run());
});
