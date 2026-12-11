// Mission 07 : =accessall annuler ne retire que les accès que =accessall a donnés.
import assert from "node:assert/strict";
import test from "node:test";
import { overwritesAfterUndo } from "./voice-move.js";

const ow = (id, allow = "0", deny = "0", type = 1) => ({ id, type, allow, deny });
const EVERYONE = ow("100000000000000001", "0", "1048576", 0); // Connect refusé à @everyone
const OWNER_PV = ow("200000000000000002", "1049600");

test("seuls les membres accordés reviennent en arrière ; les accès donnés ensuite restent", () => {
  const snapshot = {
    overwrites: [EVERYONE, OWNER_PV, ow("300000000000000003", "0", "1024")],
    granted: ["300000000000000003", "400000000000000004"],
  };
  const current = [
    EVERYONE, OWNER_PV,
    ow("300000000000000003", "1049600"), // accordé par =accessall (avait un refus avant)
    ow("400000000000000004", "1049600"), // accordé par =accessall (aucun overwrite avant)
    ow("500000000000000005", "1049600"), // /access donné APRÈS =accessall
  ];
  const after = overwritesAfterUndo(current, snapshot);
  const byId = new Map(after.map((o) => [o.id, o]));
  assert.deepEqual(byId.get("300000000000000003"), ow("300000000000000003", "0", "1024"), "état d'avant rendu");
  assert.equal(byId.has("400000000000000004"), false, "overwrite créé par =accessall retiré");
  assert.deepEqual(byId.get("500000000000000005"), ow("500000000000000005", "1049600"), "accès ultérieur conservé");
  assert.deepEqual(byId.get(EVERYONE.id), EVERYONE, "@everyone intact");
});

test("ancien instantané sans liste : restauration complète (comportement d'avant)", () => {
  const snapshot = { overwrites: [EVERYONE], granted: null };
  assert.deepEqual(overwritesAfterUndo([EVERYONE, ow("500000000000000005", "1049600")], snapshot), [EVERYONE]);
});

test("aucun accès accordé : rien ne change", () => {
  const current = [EVERYONE, OWNER_PV];
  assert.deepEqual(overwritesAfterUndo(current, { overwrites: [EVERYONE, OWNER_PV], granted: [] }), current);
});

test("audit §11 : un blocage posé après =accessall survit à l'annulation", () => {
  const snapshot = { overwrites: [EVERYONE], granted: ["300000000000000003", "400000000000000004"] };
  const current = [
    EVERYONE,
    ow("300000000000000003", "1024", "1048576"), // bloqué après =accessall (Connect refusé)
    ow("400000000000000004", "1049600"), // toujours tel que =accessall l'a posé
  ];
  const byId = new Map(overwritesAfterUndo(current, snapshot).map((o) => [o.id, o]));
  assert.deepEqual(byId.get("300000000000000003"), ow("300000000000000003", "1024", "1048576"), "blocage conservé");
  assert.equal(byId.has("400000000000000004"), false, "accès posé par =accessall retiré");
});

test("décision 169 : systèmes indépendants, conséquence assumée — un =access identique redonné à un membre accordé par =accessall est retiré à l'annulation", () => {
  // =accessall ne lit aucun état de /pv (pas de registre commun) : un accès redonné à l'identique
  // à un membre qu'il avait accordé est indiscernable du sien. Le propriétaire le redonne après l'annulation.
  const snapshot = { overwrites: [EVERYONE], granted: ["300000000000000003"] };
  const current = [EVERYONE, ow("300000000000000003", "1049600"), ow("500000000000000005", "1049600")];
  const byId = new Map(overwritesAfterUndo(current, snapshot).map((o) => [o.id, o]));
  assert.equal(byId.has("300000000000000003"), false, "accès identique retiré (conséquence documentée)");
  assert.deepEqual(byId.get("500000000000000005"), ow("500000000000000005", "1049600"), "un accès donné à un autre membre reste");
});
