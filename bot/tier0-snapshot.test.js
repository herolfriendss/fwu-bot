// Palier 0 : la protection survit à une panne PostgreSQL au démarrage (instantané durable SQLite).
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  onTier0Degraded, readTier0Snapshot, saveTier0Snapshot, setTier0SnapshotDbForTests, tier0Explicit, tier0RolesOf,
} from "./tier0-shield.js";

const G = "100000000000000001";
const ROLE0 = "700000000000000070";
const ROLE10 = "710000000000000071";

function fresh() {
  setTier0SnapshotDbForTests(new DatabaseSync(":memory:"));
}
const fromDb = (entries) => async () => ({ map: new Map(entries), source: "db" });
const down = async () => ({ map: new Map(), source: "none" });

test("lecture réussie : seuls les rôles palier 0 sont enregistrés", async () => {
  fresh();
  const map = await tier0Explicit(G, { load: fromDb([[ROLE0, 0], [ROLE10, 10]]) });
  assert.equal(map.get(ROLE0), 0);
  assert.deepEqual([...readTier0Snapshot(G).keys()], [ROLE0]);
});

test("base injoignable sans cache : l'instantané protège encore et le mode dégradé est signalé", async () => {
  fresh();
  await tier0Explicit(G, { load: fromDb([[ROLE0, 0]]) });
  const signals = [];
  onTier0Degraded((guildId) => signals.push(guildId));
  const map = await tier0Explicit(G, { load: down });
  onTier0Degraded(null);
  assert.equal(map.get(ROLE0), 0);
  assert.deepEqual(signals, [G]);
});

test("chargeur qui lève : même repli sur l'instantané", async () => {
  fresh();
  saveTier0Snapshot(G, new Map([[ROLE0, 0]]));
  const map = await tier0Explicit(G, { load: async () => { throw new Error("ECONNREFUSED"); } });
  assert.equal(map.get(ROLE0), 0);
});

test("palier 0 retiré par l'OWNER : l'instantané suit la base", async () => {
  fresh();
  await tier0Explicit(G, { load: fromDb([[ROLE0, 0]]) });
  await tier0Explicit(G, { load: fromDb([[ROLE0, 10]]) });
  assert.equal(readTier0Snapshot(G).size, 0);
  assert.equal((await tier0Explicit(G, { load: down })).size, 0);
});

test("cache présent pendant une panne : le cache fait foi, pas l'instantané", async () => {
  fresh();
  saveTier0Snapshot(G, new Map([[ROLE0, 0]]));
  const map = await tier0Explicit(G, { load: async () => ({ map: new Map(), source: "cache" }) });
  assert.equal(map.size, 0);
});

test("isolation par serveur", async () => {
  fresh();
  saveTier0Snapshot(G, new Map([[ROLE0, 0]]));
  assert.equal(readTier0Snapshot("100000000000000002").size, 0);
});

test("écriture idempotente : rien n'est réécrit si rien ne change", () => {
  fresh();
  assert.equal(saveTier0Snapshot(G, new Map([[ROLE0, 0]])), true);
  assert.equal(saveTier0Snapshot(G, new Map([[ROLE0, 0]])), false);
});

test("tier0RolesOf sans base configurée : instantané utilisé", async () => {
  fresh();
  saveTier0Snapshot(G, new Map([[ROLE0, 0]]));
  const member = { guild: { id: G }, roles: { cache: new Map([[ROLE0, { id: ROLE0 }], [ROLE10, { id: ROLE10 }]]) } };
  const roles = await tier0RolesOf(member);
  assert.deepEqual(roles.map((role) => role.id), [ROLE0]);
});
