import test from "node:test";
import assert from "node:assert/strict";
import { formatSimulation, simulationVerdict } from "./quota-simulator.js";
import { simulateQuotaCommand } from "./staff-moderation.js";

const base = { command: "ban", tier: 5, tierLabel: "5 %", canModerate: true, isOwnerTier: false, frozenUntil: null, quota: { maxUses: 3, windowSeconds: 3600, used: 1, retryAfterSeconds: null }, quotaUnavailable: false, hasTarget: false, hierarchyRefusal: null };

test("simulateur : autorisé quand palier, gel, quota et hiérarchie passent", () => {
  const v = simulationVerdict({ ...base, hasTarget: true });
  assert.equal(v.allowed, true);
  assert.deepEqual(v.steps.map((s) => s.label), ["Palier", "Gel du staff", "Quota", "Hiérarchie"]);
  assert.match(v.steps[2].detail, /2 restant/);
});

test("simulateur : chaque refus est expliqué", () => {
  assert.equal(simulationVerdict({ ...base, tier: null, canModerate: false }).steps[0].ok, false);
  assert.equal(simulationVerdict({ ...base, frozenUntil: Date.parse("2026-12-10T10:00:00Z") }).allowed, false);
  assert.match(simulationVerdict({ ...base, quota: { maxUses: 0 } }).steps[2].detail, /non autorisée/);
  assert.match(simulationVerdict({ ...base, quota: null }).steps[2].detail, /non autorisée/);
  assert.match(simulationVerdict({ ...base, quota: { maxUses: 2, windowSeconds: 3600, used: 2, retryAfterSeconds: 600 } }).steps[2].detail, /épuisé/);
  assert.match(simulationVerdict({ ...base, quotaUnavailable: true }).steps[2].detail, /injoignable/);
  const h = simulationVerdict({ ...base, hasTarget: true, hierarchyRefusal: "⛔ Cible au-dessus de toi." });
  assert.equal(h.allowed, false); assert.equal(h.steps[3].detail, "Cible au-dessus de toi.");
});

test("simulateur : owner (palier 0) sans limite, exemption et illimité acceptés", () => {
  const owner = simulationVerdict({ ...base, tier: 0, isOwnerTier: true, frozenUntil: Date.now() + 1000 });
  assert.equal(owner.allowed, true); assert.equal(owner.steps.length, 1, "le gel ne vise pas l'owner");
  assert.equal(simulationVerdict({ ...base, quota: { exempt: "user_exemption" } }).allowed, true);
  assert.equal(simulationVerdict({ ...base, quota: { maxUses: null } }).allowed, true);
});

test("simulateur : réponse lisible et marquée lecture seule, sans mention active", () => {
  const text = formatSimulation({ memberId: "1", targetId: "2", command: "kick" }, simulationVerdict({ ...base, command: "kick" }));
  assert.match(text, /<@1> → `kick` sur <@2>/); assert.match(text, /Lecture seule/); assert.match(text, /Autorisé/);
});

test("simulateur : collecte en lecture seule, base coupée = refus expliqué, membre absent", async () => {
  const guild = { id: "g1" };
  const member = { id: "m1" };
  const calls = [];
  const deps = {
    fetchMember: async (id) => (id === "m1" ? member : Promise.reject(new Error("absent"))),
    tierOf: async () => 10,
    freezeOf: async () => null,
    quotaOf: async (args) => { calls.push(args); return { tier: 10, rows: [{ command: "warn", maxUses: 5, windowSeconds: 3600, used: 0 }] }; },
    hierarchyOf: async () => null,
  };
  assert.match(await simulateQuotaCommand(guild, { memberId: "m1", command: "warn", targetId: "t1" }, deps), /Autorisé/);
  assert.deepEqual(calls, [{ guildId: "g1", userId: "m1", tier: 10 }]);
  assert.match(await simulateQuotaCommand(guild, { memberId: "absent", command: "warn" }, deps), /pas sur le serveur/);
  assert.match(await simulateQuotaCommand(guild, { memberId: "m1", command: "rm-rf" }, deps), /inconnue/);
  const down = await simulateQuotaCommand(guild, { memberId: "m1", command: "warn" }, { ...deps, quotaOf: async () => { throw new Error("db down"); } });
  assert.match(down, /injoignable/); assert.match(down, /Refusé/);
});
