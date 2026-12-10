// Décision 131 : capacités SYS+ retirables par l'OWNER, rien de retiré par défaut.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  SYSPLUS_CAPABILITIES, capabilityDenied, capabilityForCommand, capabilityRefusal, denyCapability,
  formatCapabilityDenials, listCapabilityDenials, restoreCapability, setCapabilityDbForTests,
} from "./systems/sysplus/capabilities.js";

const G = "100000000000000001";
const OWNER = "300000000000000003";
const SYS_ROLE = "610000000000000061";
const ALICE = "410000000000000041";
const BOB = "420000000000000042";

const member = (id, roles = []) => ({ id, roles: { cache: new Map(roles.map((r) => [r, { id: r }])) } });
const fresh = () => setCapabilityDbForTests(new DatabaseSync(":memory:"));

test("chaque commande d'outil est rattachée à une seule capacité", () => {
  const seen = new Map();
  for (const [key, { commands }] of Object.entries(SYSPLUS_CAPABILITIES)) {
    for (const name of commands) {
      assert.equal(seen.has(name), false, `${name} en double`);
      seen.set(name, key);
      assert.equal(capabilityForCommand(name), key);
    }
  }
  assert.equal(capabilityForCommand("WAOUF"), "wouaf", "insensible à la casse");
  assert.equal(capabilityForCommand("ban"), null, "hors capacités SYS+");
});

test("par défaut rien n'est retiré (rétrocompatible)", () => {
  fresh();
  assert.equal(capabilityRefusal({ guildId: G, member: member(ALICE, [SYS_ROLE]), commandName: "dog", ownerId: OWNER }), null);
});

test("retrait par rôle : tous les porteurs sont refusés, slash comme préfixe", () => {
  fresh();
  assert.equal(denyCapability({ guildId: G, capability: "dog", subjectType: "role", subjectId: SYS_ROLE, actorId: OWNER }), true);
  assert.match(capabilityRefusal({ guildId: G, member: member(ALICE, [SYS_ROLE]), commandName: "dogall", ownerId: OWNER }), /DOG/);
  assert.equal(capabilityRefusal({ guildId: G, member: member(ALICE, [SYS_ROLE]), commandName: "wakeup", ownerId: OWNER }), null, "autre capacité intacte");
  assert.equal(capabilityRefusal({ guildId: G, member: member(BOB), commandName: "dog", ownerId: OWNER }), null, "sans le rôle");
});

test("retrait par membre, rôles en tableau (membre d'API brut)", () => {
  fresh();
  denyCapability({ guildId: G, capability: "wouaf", subjectType: "member", subjectId: ALICE, actorId: OWNER });
  assert.ok(capabilityRefusal({ guildId: G, member: { id: ALICE, roles: [SYS_ROLE] }, commandName: "waouf", ownerId: OWNER }));
  assert.equal(capabilityRefusal({ guildId: G, member: { id: BOB, roles: [SYS_ROLE] }, commandName: "waouf", ownerId: OWNER }), null);
});

test("l'OWNER n'est jamais restreint", () => {
  fresh();
  denyCapability({ guildId: G, capability: "garde", subjectType: "member", subjectId: OWNER, actorId: OWNER });
  assert.equal(capabilityRefusal({ guildId: G, member: member(OWNER), commandName: "garde", ownerId: OWNER }), null);
});

test("rendre une capacité, idempotence et isolation par serveur", () => {
  fresh();
  denyCapability({ guildId: G, capability: "menotte", subjectType: "member", subjectId: ALICE, actorId: OWNER });
  assert.equal(denyCapability({ guildId: G, capability: "menotte", subjectType: "member", subjectId: ALICE, actorId: OWNER }), false);
  assert.equal(listCapabilityDenials("100000000000000002").length, 0);
  assert.equal(restoreCapability({ guildId: G, capability: "menotte", subjectType: "member", subjectId: ALICE }), true);
  assert.equal(restoreCapability({ guildId: G, capability: "menotte", subjectType: "member", subjectId: ALICE }), false);
  assert.equal(capabilityRefusal({ guildId: G, member: member(ALICE), commandName: "menotte", ownerId: OWNER }), null);
});

test("entrées invalides refusées", () => {
  fresh();
  assert.throws(() => denyCapability({ guildId: G, capability: "admin", subjectType: "member", subjectId: ALICE, actorId: OWNER }), /inconnue/);
  assert.throws(() => denyCapability({ guildId: G, capability: "dog", subjectType: "everyone", subjectId: ALICE, actorId: OWNER }), /Cible/);
  assert.throws(() => denyCapability({ guildId: G, capability: "dog", subjectType: "member", subjectId: "abc", actorId: OWNER }), /Identifiant/);
});

test("capabilityDenied pur et liste lisible", () => {
  const rows = [{ capability: "dog", subjectType: "role", subjectId: SYS_ROLE }];
  assert.equal(capabilityDenied(rows, { capability: "dog", memberId: ALICE, roleIds: [SYS_ROLE] }), true);
  assert.equal(capabilityDenied(rows, { capability: "dog", memberId: ALICE, roleIds: [] }), false);
  assert.match(formatCapabilityDenials([]), /Aucune capacité retirée/);
  assert.match(formatCapabilityDenials(rows), /<@&610000000000000061>/);
});
