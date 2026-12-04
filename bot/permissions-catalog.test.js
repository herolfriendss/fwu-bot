import assert from "node:assert/strict";
import test from "node:test";
import {
  CRITICAL_PERMISSIONS,
  REQUIRED_PERMISSIONS,
  criticalPermissionsForProfile,
  requiredPermissionsForProfile,
} from "./permissions-catalog.js";

const EXPECTED_PROFILES = [
  "fwu",
  "guard",
  "fdpdlavoc",
  "suckme",
  "fisc",
  "investplus",
  "social",
  "event",
  "dispatch",
  "arcade",
  "authority",
];

test("the permission catalogue covers every FWU application, including optional Invest+", () => {
  assert.deepEqual(Object.keys(REQUIRED_PERMISSIONS).sort(), [...EXPECTED_PROFILES].sort());
  for (const profile of EXPECTED_PROFILES) {
    const required = requiredPermissionsForProfile(profile);
    assert.ok(required.length > 0, `${profile} doit déclarer ses permissions`);
    assert.equal(new Set(required).size, required.length, `${profile} ne doit pas répéter une permission`);
    assert.ok(criticalPermissionsForProfile(profile).every((name) => required.includes(name)), `${profile} : permission critique non déclarée comme requise`);
  }
});

test("each application requests a distinct least-privilege permission set", () => {
  const fwu = requiredPermissionsForProfile("fwu");
  const guard = requiredPermissionsForProfile("guard");
  const voice = requiredPermissionsForProfile("fdpdlavoc");
  const social = requiredPermissionsForProfile("suckme");
  const fisc = requiredPermissionsForProfile("fisc");
  const invest = requiredPermissionsForProfile("investplus");
  assert.ok(fwu.includes("BanMembers") && fwu.includes("ManageWebhooks"));
  assert.ok(guard.includes("BanMembers") && guard.includes("KickMembers") && guard.includes("ViewAuditLog"));
  assert.equal(guard.includes("Connect"), false);
  assert.ok(voice.includes("Connect") && voice.includes("Speak") && voice.includes("MoveMembers"));
  assert.equal(voice.includes("BanMembers"), false);
  assert.equal(voice.includes("ManageRoles"), false);
  assert.ok(social.includes("ManageRoles") && social.includes("ManageNicknames") && social.includes("MoveMembers"));
  assert.equal(social.includes("BanMembers"), false);
  assert.equal(social.includes("KickMembers"), false);
  assert.ok(fisc.includes("ManageRoles") && fisc.includes("ManageGuild"));
  assert.equal(fisc.includes("BanMembers"), false);
  assert.equal(fisc.includes("MoveMembers"), false);
  assert.equal(fisc.includes("ManageChannels"), false);
  assert.ok(invest.includes("ManageRoles") && invest.includes("ManageChannels"));
  assert.equal(invest.includes("BanMembers"), false);
  assert.equal(invest.includes("ModerateMembers"), false);
  assert.equal(invest.includes("ManageGuild"), false);
  const catalogues = EXPECTED_PROFILES.map((profile) => requiredPermissionsForProfile(profile));
  assert.equal(new Set(catalogues.map((permissions) => JSON.stringify(permissions))).size, EXPECTED_PROFILES.length);
  assert.ok(EXPECTED_PROFILES.every((profile) => !requiredPermissionsForProfile(profile).includes("Administrator")));
});

test("an unknown profile fails closed instead of inheriting FWU permissions", () => {
  assert.deepEqual(requiredPermissionsForProfile("unknown"), []);
  assert.deepEqual(criticalPermissionsForProfile("unknown"), []);
});

test("a permission critical to one bot is not automatically critical to another", () => {
  assert.ok(CRITICAL_PERMISSIONS.guard.includes("BanMembers"));
  assert.equal(CRITICAL_PERMISSIONS.fisc.includes("BanMembers"), false);
  assert.ok(CRITICAL_PERMISSIONS.fdpdlavoc.includes("Connect"));
  assert.equal(CRITICAL_PERMISSIONS.suckme.includes("Connect"), false);
});
