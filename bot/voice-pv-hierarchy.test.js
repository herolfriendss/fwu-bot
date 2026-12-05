import test from "node:test";
import assert from "node:assert/strict";
import { privateVoiceBypassRoles, privateVoicePlan } from "./voice-permissions.js";

const roles = { sysPlusRoleId: "sys", whitelistRoleId: "wl" };
const roleTiers = [{ roleId: "r0", tier: 0 }, { roleId: "r1", tier: 1 }, { roleId: "r5", tier: 5 }, { roleId: "r10", tier: 10 }];

test("/pv d'un membre : le SYS+ et la WHITELIST peuvent entrer", () => {
  assert.deepEqual(privateVoiceBypassRoles({ ...roles }), { strict: false, roleIds: ["sys", "wl"] });
  assert.deepEqual(privateVoiceBypassRoles({ ...roles, lockerTier: 10 }), { strict: false, roleIds: ["sys", "wl"] });
});

test("/pv d'un SYS+ : seuls le SYS+ et les paliers égaux ou plus hauts, pas la WHITELIST", () => {
  assert.deepEqual(privateVoiceBypassRoles({ ...roles, lockerIsSysPlus: true, lockerTier: 5, roleTiers }), { strict: false, roleIds: ["sys", "r0", "r1", "r5"] });
  assert.deepEqual(privateVoiceBypassRoles({ ...roles, lockerIsSysPlus: true, roleTiers }), { strict: false, roleIds: ["sys"] });
});

test("/pv d'un palier 0 % : personne ne passe, ni SYS+ ni WHITELIST", () => {
  assert.deepEqual(privateVoiceBypassRoles({ ...roles, lockerTier: 0, lockerIsSysPlus: true, roleTiers }), { strict: true, roleIds: [] });
});

test("le plan applique les rôles autorisés ; l'OWNER, le responsable et le bot entrent toujours", () => {
  const connect = (plan) => Object.fromEntries(plan.map((row) => [row.id, row.Connect]));
  const open = connect(privateVoicePlan([], "everyone", "actor", "bot", { ...roles, bypassRoleIds: ["sys", "wl"], pndOwnerId: "owner" }));
  assert.deepEqual(open, { everyone: false, sys: true, wl: true, owner: true, actor: true, bot: true });
  const strict = connect(privateVoicePlan([{ id: "sys", type: 0 }], "everyone", "actor", "bot", { ...roles, bypassRoleIds: ["sys"], strict: true, pndOwnerId: "owner" }));
  assert.deepEqual(strict, { sys: false, everyone: false, owner: true, actor: true, bot: true });
});
