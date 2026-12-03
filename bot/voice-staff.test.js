import assert from "node:assert/strict";
import test from "node:test";
import { PermissionFlagsBits } from "discord.js";
import { isVoiceStaff } from "./voice-commands.js";
import { canManageTempVoice } from "./voice-v2-policy.js";

const SYS = "400000000000000004";
const member = ({ id = "200000000000000002", roles = [], perms = [] } = {}) => ({
  id,
  guild: { id: "100000000000000001", ownerId: "900000000000000009" },
  permissions: { has: (flag) => perms.includes(flag) },
  roles: { cache: new Map(roles.map((r) => [r, { id: r }])) },
});

test("SYS+, configured OWNER, server owner and channel managers manage any temporary voice", () => {
  const previous = process.env.PND_OWNER_DISCORD_ID;
  process.env.PND_OWNER_DISCORD_ID = "300000000000000003";
  try {
    const settings = { sysPlus: { roleId: SYS }, voiceAccess: null };
    assert.equal(isVoiceStaff(member({ roles: [SYS] }), settings), true);
    assert.equal(isVoiceStaff(member({ id: "300000000000000003" }), settings), true);
    assert.equal(isVoiceStaff(member({ id: "900000000000000009" }), settings), true);
    assert.equal(isVoiceStaff(member({ perms: [PermissionFlagsBits.ManageChannels] }), settings), true);
    assert.equal(isVoiceStaff(member(), settings), false);
    assert.equal(isVoiceStaff(member({ roles: [SYS] }), { voiceAccess: null }), false);
    // A SYS+ who is neither the channel creator nor a Manage Channels holder can now manage it.
    assert.equal(canManageTempVoice({ ownerId: "1", userId: "2", hasManageChannels: isVoiceStaff(member({ roles: [SYS] }), settings) }), true);
  } finally {
    if (previous === undefined) delete process.env.PND_OWNER_DISCORD_ID; else process.env.PND_OWNER_DISCORD_ID = previous;
  }
});
