// Décision OWNER Q1 (154) : SYS+ n'administre pas GUARD et ne valide pas seul les déplacements de masse.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PermissionFlagsBits as P } from "discord.js";

const OWNER = "100000000000000001";
process.env.PND_OWNER_DISCORD_ID = OWNER;
const { handleGuardInteraction } = await import("./guard/commands.js");
const { canApproveMassVoice } = await import("./voice-mass.js");

const SYS = "sys-role";
const settings = { sysPlus: { roleId: SYS }, adminPlus: { roleId: "adm-role" } };

function member(id, { roles = [], perms = [], position = 1, guildOwner = "999" } = {}) {
  return {
    id,
    guild: { id: "g1", ownerId: guildOwner },
    roles: { cache: new Map(roles.map((r) => [r, { id: r }])), highest: { position } },
    permissions: { has: (flag) => perms.includes(flag) },
  };
}

function automod(m) {
  const replies = [];
  return {
    replies,
    commandName: "automod",
    isChatInputCommand: () => true,
    guild: { id: "g1", ownerId: "999" },
    member: m,
    user: { id: m.id },
    options: { getSubcommand: () => "etat", getString: () => null, getChannel: () => null, getRole: () => null, getInteger: () => null, getBoolean: () => null },
    deferReply: async () => {},
    editReply: async (payload) => replies.push(payload),
    reply: async (payload) => replies.push(payload),
  };
}

test("SYS+ alone can no longer read or change the GUARD automod configuration", async () => {
  const sysOnly = automod(member("200000000000000002", { roles: [SYS] }));
  await handleGuardInteraction(sysOnly, settings);
  assert.match(sysOnly.replies[0].content, /^⛔ Réservé à l'OWNER, au propriétaire du serveur et au staff ayant Gérer le serveur/);
  const manager = automod(member("300000000000000003", { perms: [P.ManageGuild] }));
  await handleGuardInteraction(manager, settings);
  assert.doesNotMatch(manager.replies[0].content ?? "", /^⛔/);
  const owner = automod(member(OWNER));
  await handleGuardInteraction(owner, settings);
  assert.doesNotMatch(owner.replies[0].content ?? "", /^⛔/);
});

test("mass move approval: SYS+ membership is not enough; the approver must be able to do it and not rank below", () => {
  const author = member("400000000000000004", { roles: [SYS], perms: [P.MoveMembers], position: 10 });
  assert.equal(canApproveMassVoice(member("500000000000000005", { roles: [SYS], position: 20 }), author, "moveall", process.env, settings), false, "SYS+ without Move Members");
  assert.equal(canApproveMassVoice(member("500000000000000005", { roles: [SYS], perms: [P.MoveMembers], position: 5 }), author, "moveall", process.env, settings), false, "below the author");
  assert.equal(canApproveMassVoice(member("500000000000000005", { roles: [SYS], perms: [P.MoveMembers], position: 10 }), author, "moveall", process.env, settings), true);
  assert.equal(canApproveMassVoice(member("500000000000000005", { perms: [P.MoveMembers], position: 30 }), author, "moveall", process.env, settings), false, "native permission without FWU rank");
  assert.equal(canApproveMassVoice(member(OWNER, { position: 0 }), author, "moveall", process.env, settings), true, "configured OWNER");
  assert.equal(canApproveMassVoice(member("999", { position: 0 }), author, "moveall", process.env, settings), true, "guild owner");
  assert.equal(canApproveMassVoice(author, author, "moveall", process.env, settings), false, "never the author");
  assert.equal(canApproveMassVoice(member("500000000000000005", { roles: [SYS], perms: [P.MoveMembers], position: 10 }), author, "muteall", process.env, settings), false, "mute needs Mute Members");
});
