import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { consoleRef, resolveConsoleRef } from "./console-refs.js";

const G = "222222222222222222";
const A = "333333333333333333";
const B = "444444444444444444";

test("a reference is stable, opaque and specific to the server and the kind", () => {
  const db = new DatabaseSync(":memory:");
  const ref = consoleRef(G, "blr", A, db);
  assert.match(ref, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(consoleRef(G, "blr", A, db), ref);
  assert.ok(!ref.includes(A));
  assert.notEqual(consoleRef(G, "tempban", A, db), ref);
  assert.notEqual(consoleRef("555555555555555555", "blr", A, db), ref);
  assert.notEqual(consoleRef(G, "blr", A, new DatabaseSync(":memory:")), ref); // another key: no match
});

test("only the bot's own rows can be resolved", () => {
  const db = new DatabaseSync(":memory:");
  const ref = consoleRef(G, "menotte", A, db);
  assert.equal(resolveConsoleRef(G, "menotte", ref, [B, A], db), A);
  assert.equal(resolveConsoleRef(G, "menotte", ref, [B], db), null); // row gone meanwhile
  assert.equal(resolveConsoleRef(G, "leash", ref, [A], db), null); // other kind
  assert.equal(resolveConsoleRef(G, "nope", ref, [A], db), null);
  assert.equal(resolveConsoleRef(G, "menotte", A, [A], db), null); // a raw ID is not a reference
});
