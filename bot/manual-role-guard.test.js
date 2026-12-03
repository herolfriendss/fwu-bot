import assert from "node:assert/strict";
import test from "node:test";
import { PermissionFlagsBits } from "discord.js";
import {
  handleManualRoleUpdate, manualRoleChangeAllowed, resetManualRoleGuardState, roleDiff, setManualRoleAuditWaitsForTests,
} from "./manual-role-guard.js";

setManualRoleAuditWaitsForTests([0]);
const GUILD = "100000000000000001";
const OWNER = "300000000000000003";
const STAFF = "500000000000000005";
const MEMBER = "600000000000000006";
const RANK = { id: "700000000000000007" };

function setup({ executor, auditEntries }) {
  const calls = [];
  const guild = {
    id: GUILD,
    ownerId: "900000000000000009",
    fetchAuditLogs: async () => ({ entries: new Map(auditEntries.map((e, i) => [String(i), e])) }),
    members: { fetch: async () => ({ permissions: { has: (flag) => flag === PermissionFlagsBits.ManageRoles } }) },
  };
  const make = (roles) => ({
    id: MEMBER, guild, user: { bot: false },
    roles: {
      cache: new Map(roles.map((r) => [r.id, r])),
      remove: async (ids) => { calls.push(["remove", ids]); },
      add: async (ids) => { calls.push(["add", ids]); },
    },
  });
  return { calls, oldMember: make([]), newMember: make([RANK]), executor };
}

const entry = (executor, key = "$add", id = "e1") => ({
  id, target: { id: MEMBER }, createdTimestamp: Date.now(), executor, changes: [{ key, new: [{ id: RANK.id }] }],
});

test("decision: only OWNER, server owner, bots and self-service without Manage Roles may change roles by hand", () => {
  const base = { memberId: MEMBER, guildOwnerId: "9", configuredOwnerId: OWNER };
  assert.equal(manualRoleChangeAllowed({ ...base, actor: { id: STAFF, canManageRoles: true } }).allowed, false);
  assert.equal(manualRoleChangeAllowed({ ...base, actor: { id: OWNER } }).allowed, true);
  assert.equal(manualRoleChangeAllowed({ ...base, actor: { id: "9" } }).allowed, true);
  assert.equal(manualRoleChangeAllowed({ ...base, actor: { id: "8", bot: true } }).allowed, true);
  assert.equal(manualRoleChangeAllowed({ ...base, actor: { id: MEMBER, canManageRoles: false } }).allowed, true);
  assert.equal(manualRoleChangeAllowed({ ...base, actor: { id: MEMBER, canManageRoles: true } }).allowed, false);
  assert.equal(manualRoleChangeAllowed({ ...base, actor: null }).reason, "unknown");
});

test("roleDiff ignores @everyone and integration-managed roles", () => {
  const guild = { id: GUILD };
  const managed = { id: "8", managed: true };
  const diff = roleDiff({ roles: { cache: new Map() } }, { guild, roles: { cache: new Map([[GUILD, { id: GUILD }], ["8", managed], [RANK.id, RANK]]) } });
  assert.deepEqual(diff.added.map((r) => r.id), [RANK.id]);
});

test("a staff rank given by right-click is removed and reported; the bot's own revert is not reverted again", async () => {
  resetManualRoleGuardState();
  process.env.PND_OWNER_DISCORD_ID = OWNER;
  const staff = { id: STAFF, bot: false };
  const { calls, oldMember, newMember } = setup({ auditEntries: [entry(staff)] });
  const records = []; const reports = [];
  const result = await handleManualRoleUpdate(oldMember, newMember, { record: (c) => records.push(c), audit: (_g, title) => reports.push(title) });
  assert.equal(result.reverted, true);
  assert.deepEqual(calls, [["remove", [RANK.id]]]);
  assert.deepEqual(records, ["manual_role_reverted"]);
  assert.match(reports[0], /annulé/);

  // The revert fires a second update (role removed). The staff entry ($add) must not explain it.
  const bot = { id: "800000000000000008", bot: true };
  const second = setup({ auditEntries: [entry(bot, "$remove", "e2"), entry(staff, "$add", "e1")] });
  const again = await handleManualRoleUpdate(second.newMember, second.oldMember, {});
  assert.equal(again.reverted, false);
  assert.equal(again.reason, "bot");
  assert.deepEqual(second.calls, []);
});

test("OWNER changes and unknown authors are left alone", async () => {
  resetManualRoleGuardState();
  process.env.PND_OWNER_DISCORD_ID = OWNER;
  const owner = setup({ auditEntries: [entry({ id: OWNER, bot: false })] });
  assert.equal((await handleManualRoleUpdate(owner.oldMember, owner.newMember, {})).reverted, false);
  assert.deepEqual(owner.calls, []);
  const unknown = setup({ auditEntries: [] });
  assert.equal((await handleManualRoleUpdate(unknown.oldMember, unknown.newMember, {})).reason, "unknown");
  assert.deepEqual(unknown.calls, []);
  assert.equal((await handleManualRoleUpdate(owner.oldMember, owner.newMember, { env: { PND_MANUAL_ROLE_GUARD: "false" } })).reverted, false);
});
