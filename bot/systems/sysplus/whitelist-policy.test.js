import test from "node:test";
import assert from "node:assert/strict";
import {
  canManageWhitelist,
  isValidWhitelistRole,
  isWhitelistMember,
  WHITELIST_ROLE_NAME,
} from "./whitelist-policy.js";
import { isAdminPlus, isSysPlus } from "./permissions.js";

test("only the configured OWNER (PND_OWNER_DISCORD_ID) can administer the whitelist", () => {
  const pndOwnerId = "100000000000000001";
  assert.equal(canManageWhitelist(pndOwnerId, "200000000000000002", "guild-a", { pndOwnerId }), true);
  // Owning the Discord guild is not enough (MZ may have another guild owner).
  assert.equal(canManageWhitelist("200000000000000002", "200000000000000002", "guild-a", { pndOwnerId }), false);
  assert.equal(canManageWhitelist("sysplus", "200000000000000002", "guild-a", { pndOwnerId }), false);
  // No configured OWNER: nobody manages the whitelist.
  assert.equal(canManageWhitelist("200000000000000002", "200000000000000002", "guild-a", { pndOwnerId: null }), false);
});

test("whitelist membership checks only the configured role", () => {
  const member = { guild: { id: "guild" }, roles: { cache: new Map([["wl-role", true]]) } };
  assert.equal(isWhitelistMember(member, "wl-role"), true);
  assert.equal(isWhitelistMember(member, "sysplus-role"), false);
  assert.equal(isWhitelistMember(member, null), false);
  assert.equal(isSysPlus(member, "sysplus-role"), false);
  assert.equal(isAdminPlus(member, "sysplus-role", "adminplus-role"), false);
});

test("configured whitelist role has the exact name and is below the bot", () => {
  assert.equal(WHITELIST_ROLE_NAME, "WHITELIST");
  const role = { id: "role", name: WHITELIST_ROLE_NAME, managed: false, position: 2 };
  assert.equal(isValidWhitelistRole(role, "guild", 3), true);
  assert.equal(isValidWhitelistRole({ ...role, name: "Staff" }, "guild", 3), false);
  assert.equal(isValidWhitelistRole({ ...role, position: 3 }, "guild", 3), false);
  assert.equal(isValidWhitelistRole({ ...role, managed: true }, "guild", 3), false);
});
