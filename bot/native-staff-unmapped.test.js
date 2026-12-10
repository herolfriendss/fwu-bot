// Décision 128 : un SYS+ / ADMIN+ configuré, au-dessus de sa cible mais sans palier associé,
// n'est plus démuté au clic droit ; un membre qui n'a que la permission native l'est toujours.
import assert from "node:assert/strict";
import test from "node:test";
import { applyNativeQuota, isConfiguredStaff } from "./native-moderation-quota.js";

const OWNER = "300000000000000003";
const SYS_ROLE = "610000000000000061";
const ADMIN_ROLE = "620000000000000062";
const STAFF = "410000000000000041";
const ADMINP = "420000000000000042";
const PLAIN = "430000000000000043";
const TARGET = "440000000000000044";
process.env.PND_OWNER_DISCORD_ID = OWNER;

const rolesOf = new Map([[STAFF, [SYS_ROLE]], [ADMINP, [ADMIN_ROLE]], [PLAIN, []], [TARGET, []]]);
const guild = () => ({
  id: "100000000000000001", ownerId: "900000000000000009",
  members: {
    fetch: async ({ user }) => ({ id: user, user: { bot: false }, send: async () => {}, roles: { cache: new Map((rolesOf.get(user) ?? []).map((id) => [id, { id }])) } }),
    me: { id: "800000000000000008" },
  },
});
const noAccessGate = async () => ({ ok: false, decision: { allowed: false, reason: "no_access", tier: null } });
const mute = (log) => ({ kind: "micro coupé", command: "tempmute", key: "mute", hierarchy: true, undo: async (reason) => { log.push(reason); } });
const run = (actorId, action, extra = {}) => applyNativeQuota({
  guild: guild(), targetId: TARGET, actorId, action, bot: "suckme",
  checkHierarchy: async () => null, isProtected: async () => false, logUsage: async () => {},
  openGate: noAccessGate, staffRoleIds: () => [SYS_ROLE, ADMIN_ROLE], ...extra,
});

test("isConfiguredStaff : seulement les IDs configurés, jamais une liste vide", () => {
  const member = { roles: { cache: new Map([[SYS_ROLE, {}]]) } };
  assert.equal(isConfiguredStaff(member, [SYS_ROLE, null]), true);
  assert.equal(isConfiguredStaff(member, []), false);
  assert.equal(isConfiguredStaff(member, [null, undefined]), false);
  assert.equal(isConfiguredStaff({ roles: { cache: new Map() } }, [SYS_ROLE]), false);
});

test("SYS+ sans palier : mute conservé et signalé", async () => {
  const log = []; const recorded = []; const audits = [];
  const result = await run(STAFF, mute(log), { record: (c) => recorded.push(c), audit: async (_g, title) => audits.push(title) });
  assert.deepEqual(log, [], "aucune annulation");
  assert.equal(result.reverted, false);
  assert.deepEqual(recorded, ["native_quota_staff_unmapped"]);
  assert.match(audits[0], /palier non associé/);
});

test("ADMIN+ sans palier : mute conservé", async () => {
  const log = [];
  assert.equal((await run(ADMINP, mute(log))).reverted, false);
  assert.deepEqual(log, []);
});

test("membre avec seulement la permission native : toujours annulé", async () => {
  const log = [];
  const result = await run(PLAIN, mute(log));
  assert.equal(result.reverted, true);
  assert.equal(log.length, 1);
});

test("sans rôle staff configuré : comportement inchangé (annulé)", async () => {
  const log = [];
  assert.equal((await run(STAFF, mute(log), { staffRoleIds: () => [] })).reverted, true);
});

test("la hiérarchie reste prioritaire : SYS+ sous sa cible est annulé", async () => {
  const log = [];
  const result = await run(STAFF, mute(log), { checkHierarchy: async () => "target_higher" });
  assert.equal(result.reverted, true);
  assert.equal(log.length, 1);
});

test("quota réellement atteint par un SYS+ : annulé", async () => {
  const log = [];
  const quotaGate = async () => ({ ok: false, decision: { allowed: false, reason: "quota", tier: 10, maxUses: 1, windowSeconds: 3600, retryAfterSeconds: 60 } });
  assert.equal((await run(STAFF, mute(log), { openGate: quotaGate })).reverted, true);
});
