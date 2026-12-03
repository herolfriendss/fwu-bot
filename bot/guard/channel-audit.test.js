import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ChannelType, PermissionFlagsBits as P } from "discord.js";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "fwu-chanaudit-")), "db.sqlite");
const { addReadOnlyChannel, auditChannels, channelAuditSection, fixChannels, handleChannelAuditButton, readOnlyChannelIds, removeReadOnlyChannel } = await import("./channel-audit.js");

const VIEW_WRITE = P.ViewChannel | P.SendMessages | P.SendMessagesInThreads;

test("salon en lecture seule où @everyone écrit : relevé ; salon normal : ignoré", () => {
  const findings = auditChannels([
    { id: "1", readOnly: true, everyoneBits: VIEW_WRITE, everyoneAllow: 0n },
    { id: "2", readOnly: false, everyoneBits: VIEW_WRITE, everyoneAllow: 0n },
    { id: "3", readOnly: true, everyoneBits: P.ViewChannel, everyoneAllow: 0n },
    { id: "4", readOnly: true, everyoneBits: P.SendMessages, everyoneAllow: 0n }, // invisible : sans objet
  ]);
  assert.deepEqual(findings, [{ id: "1", writable: ["SendMessages", "SendMessagesInThreads"], sensitive: [] }]);
});

test("permission sensible accordée à @everyone sur un salon : relevée partout", () => {
  const findings = auditChannels([{ id: "9", readOnly: false, everyoneBits: P.ViewChannel, everyoneAllow: P.MentionEveryone | P.ManageMessages }]);
  assert.deepEqual(findings, [{ id: "9", writable: [], sensitive: ["MentionEveryone", "ManageMessages"] }]);
});

function fakeGuild({ owner = "999" } = {}) {
  const edits = [];
  const channel = (id, type, everyoneBits, allow = 0n) => ({
    id, type,
    permissionsFor: () => ({ bitfield: everyoneBits }),
    permissionOverwrites: { cache: new Map([["g1", { allow: { bitfield: allow } }]]), edit: async (target, edit, opts) => { edits.push({ id, target, edit, opts }); } },
  });
  const channels = new Map([
    ["rules", channel("rules", ChannelType.GuildText, VIEW_WRITE)],
    ["news", channel("news", ChannelType.GuildAnnouncement, P.ViewChannel | P.SendMessages)],
    ["chat", channel("chat", ChannelType.GuildText, VIEW_WRITE)],
    ["annonces", channel("annonces", ChannelType.GuildText, VIEW_WRITE)],
    ["voc", channel("voc", ChannelType.GuildVoice, VIEW_WRITE)],
  ]);
  return {
    id: "g1", ownerId: owner, rulesChannelId: "rules", publicUpdatesChannelId: null,
    roles: { everyone: { id: "g1" } },
    channels: { cache: channels },
    members: { fetch: async ({ user }) => ({ id: user }) },
    edits,
  };
}

test("lecture seule : règlement et annonces par réglage Discord, jamais par nom ; liste explicite modifiable", () => {
  const guild = fakeGuild();
  assert.deepEqual([...readOnlyChannelIds(guild)].sort(), ["news", "rules"]);
  addReadOnlyChannel("g1", "annonces", "42");
  assert.deepEqual([...readOnlyChannelIds(guild)].sort(), ["annonces", "news", "rules"]);
  assert.equal(removeReadOnlyChannel("g1", "annonces"), true);
  assert.equal(removeReadOnlyChannel("g1", "annonces"), false);
});

test("/scan propose le bouton lié à l'auteur ; la correction ne touche que @everyone", async () => {
  const guild = fakeGuild();
  const section = channelAuditSection(guild, "42");
  assert.equal(section.findings.length, 2);
  assert.equal(section.components[0].components[0].custom_id, "guard:chanfix:42");
  const result = await fixChannels(guild, section.findings);
  assert.deepEqual(result, { fixed: 2, failed: [] });
  assert.ok(guild.edits.every((edit) => edit.target === "g1"));
  assert.deepEqual(guild.edits.find((edit) => edit.id === "news").edit, { SendMessages: false });
});

function fakeButton(guild, userId, customId = "guard:chanfix:42") {
  const replies = [];
  return {
    replies,
    customId, guild, user: { id: userId },
    isButton: () => true,
    reply: async (data) => { replies.push(["reply", data]); },
    deferUpdate: async () => {},
    followUp: async (data) => { replies.push(["followUp", data]); },
    editReply: async (data) => { replies.push(["editReply", data]); },
  };
}

test("bouton : refusé à un autre membre et à un non-administrateur, appliqué sinon", async () => {
  const guild = fakeGuild();
  const other = fakeButton(guild, "77");
  assert.equal(await handleChannelAuditButton(other, { isAdmin: () => true }), true);
  assert.match(other.replies[0][1].content, /auteur/);
  assert.equal(guild.edits.length, 0);

  const notAdmin = fakeButton(guild, "42");
  await handleChannelAuditButton(notAdmin, { isAdmin: () => false });
  assert.match(notAdmin.replies[0][1].content, /administrateurs/);
  assert.equal(guild.edits.length, 0);

  const logged = [];
  const ok = fakeButton(guild, "42");
  await handleChannelAuditButton(ok, { isAdmin: () => true, audit: async (...args) => { logged.push(args); } });
  assert.equal(guild.edits.length, 2);
  assert.equal(logged.length, 1);
  assert.match(ok.replies.find(([kind]) => kind === "followUp")[1].content, /2 salon/);
});

test("un autre bouton n'est pas pris en charge", async () => {
  assert.equal(await handleChannelAuditButton(fakeButton(fakeGuild(), "42", "autre:1"), { isAdmin: () => true }), false);
});
