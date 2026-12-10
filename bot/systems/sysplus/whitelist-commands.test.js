import test from "node:test";
import assert from "node:assert/strict";
import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { handleWhitelistInteraction, voiceChannelsBlockingStream } from "./whitelist-commands.js";
import { runTemporaryWhitelist, temporaryWhitelistOf, whitelistSpan } from "./whitelist-temporary.js";

const G = "900000000000000001";
const OWNER = "900000000000000002";
// The single OWNER is PND_OWNER_DISCORD_ID (décision 150); here they also own the test guild.
process.env.PND_OWNER_DISCORD_ID = OWNER;
const MEMBER = "900000000000000003";
const ROLE = "900000000000000004";
const settings = { [G]: { sysPlus: { whitelistRoleId: ROLE } } };

function world({ roleHasStream = false, blockedVoice = false } = {}) {
  const role = {
    id: ROLE, name: "WHITELIST", managed: false, position: 1,
    permissions: new PermissionsBitField(roleHasStream ? [PermissionFlagsBits.Stream] : []),
    members: new Map(),
    async setPermissions(perms) { this.permissions = new PermissionsBitField(perms); },
  };
  const makeMember = (id, bot = false) => {
    const roles = new Set();
    return {
      id, user: { id, bot },
      roles: {
        cache: { has: (r) => roles.has(r) },
        add: async (r) => { roles.add(r.id ?? r); role.members.set(id, member(id)); },
        remove: async (r) => { roles.delete(r.id ?? r); role.members.delete(id); },
      },
    };
  };
  const members = new Map([[OWNER, makeMember(OWNER)], [MEMBER, makeMember(MEMBER)], ["bot", makeMember("bot", true)]]);
  const member = (id) => members.get(id);
  const voice = {
    id: "900000000000000009",
    isVoiceBased: () => true,
    permissionsFor: (r) => new PermissionsBitField(blockedVoice ? [] : r.permissions.bitfield),
  };
  const guild = {
    id: G,
    fetchOwner: async () => ({ id: OWNER }),
    members: {
      fetch: async (arg) => member(typeof arg === "string" ? arg : arg.user),
      fetchMe: async () => ({ permissions: new PermissionsBitField([PermissionFlagsBits.ManageRoles]), roles: { highest: { position: 5 } } }),
    },
    roles: { fetch: async () => role },
    channels: { cache: new Map([[voice.id, voice]]) },
  };
  return { guild, role, member };
}

function interaction(guild, { actorId = OWNER, sub, target = MEMBER, duree = null }) {
  const replies = [];
  return {
    replies,
    isChatInputCommand: () => true,
    commandName: "wl",
    options: {
      getSubcommand: () => sub,
      getUser: () => ({ id: target }),
      getString: () => duree,
    },
    user: { id: actorId },
    guild,
    reply: async (payload) => replies.push(payload),
  };
}

test("/wl est réservée au propriétaire, avant toute lecture de configuration", async () => {
  const { guild } = world();
  guild.roles.fetch = async () => { throw new Error("should not fetch before owner check"); };
  const request = interaction(guild, { actorId: MEMBER, sub: "add" });
  assert.equal(await handleWhitelistInteraction(request, settings), true);
  assert.match(request.replies[0].content, /Seul l’OWNER/);
  assert.equal(request.replies[0].ephemeral, true);
});

test("/wl : être propriétaire du serveur Discord ne suffit pas, seul l'OWNER configuré passe", async () => {
  const { guild } = world();
  guild.fetchOwner = async () => ({ id: MEMBER });
  guild.roles.fetch = async () => { throw new Error("should not fetch before owner check"); };
  const request = interaction(guild, { actorId: MEMBER, sub: "add" });
  assert.equal(await handleWhitelistInteraction(request, settings), true);
  assert.match(request.replies[0].content, /Seul l’OWNER/);
});

test("les anciennes sous-commandes /sysp whitelist ne sont plus traitées", async () => {
  const { guild } = world();
  const request = { ...interaction(guild, { sub: "whitelist-add" }), commandName: "sysp" };
  assert.equal(await handleWhitelistInteraction(request, settings), false);
});

test("/wl add donne la WHITELIST permanente et la permission Vidéo au rôle", async () => {
  const { guild, role, member } = world();
  const request = interaction(guild, { sub: "add" });
  await handleWhitelistInteraction(request, settings);
  assert.ok(member(MEMBER).roles.cache.has(ROLE));
  assert.ok(role.permissions.has(PermissionFlagsBits.Stream));
  assert.equal(role.permissions.has(PermissionFlagsBits.Administrator), false);
  assert.match(request.replies[0].content, /jusqu'à `\/wl remove`/);
  assert.match(request.replies[0].content, /Permission Vidéo ajoutée/);
  assert.equal(temporaryWhitelistOf(G, MEMBER), null);
});

test("/wl temp donne une WHITELIST qui expire et est retirée toute seule", async () => {
  const { guild, member } = world({ roleHasStream: true });
  const now = Date.now();
  const request = interaction(guild, { sub: "temp", duree: "2h" });
  await handleWhitelistInteraction(request, settings, { now });
  assert.ok(member(MEMBER).roles.cache.has(ROLE));
  assert.equal(temporaryWhitelistOf(G, MEMBER).expires_at, now + 7_200_000);
  assert.match(request.replies[0].content, /retirée toute seule/);

  const client = { user: { id: "bot" }, guilds: { cache: new Map([[G, guild]]) } };
  assert.deepEqual(await runTemporaryWhitelist(client, { now: now + 3_600_000 }), { removed: 0 });
  assert.deepEqual(await runTemporaryWhitelist(client, { now: now + 7_200_001 }), { removed: 1 });
  assert.equal(member(MEMBER).roles.cache.has(ROLE), false);
  assert.equal(temporaryWhitelistOf(G, MEMBER), null);
});

test("/wl add sur une WHITELIST temporaire la rend permanente ; /wl remove efface l'échéance", async () => {
  const { guild, member } = world({ roleHasStream: true });
  await handleWhitelistInteraction(interaction(guild, { sub: "temp", duree: "1j" }), settings);
  const add = interaction(guild, { sub: "add" });
  await handleWhitelistInteraction(add, settings);
  assert.match(add.replies[0].content, /rendue permanente/);
  assert.equal(temporaryWhitelistOf(G, MEMBER), null);
  await handleWhitelistInteraction(interaction(guild, { sub: "temp", duree: "3h" }), settings);
  const remove = interaction(guild, { sub: "remove" });
  await handleWhitelistInteraction(remove, settings);
  assert.equal(member(MEMBER).roles.cache.has(ROLE), false);
  assert.equal(temporaryWhitelistOf(G, MEMBER), null);
});

test("/wl temp refuse une durée invalide et ne donne rien", async () => {
  const { guild, member } = world();
  const request = interaction(guild, { sub: "temp", duree: "5m" });
  await handleWhitelistInteraction(request, settings);
  assert.match(request.replies[0].content, /10 min à 90 jours/);
  assert.equal(member(MEMBER).roles.cache.has(ROLE), false);
  assert.throws(() => whitelistSpan("100j"), /90 jours/);
  assert.equal(whitelistSpan("1h30"), 5_400);
});

test("/wl refuse les bots et signale les salons vocaux qui bloquent encore le stream", async () => {
  const { guild, role } = world({ blockedVoice: true });
  const botRequest = interaction(guild, { sub: "add", target: "bot" });
  await handleWhitelistInteraction(botRequest, settings);
  assert.match(botRequest.replies[0].content, /pas pour les bots/);
  const request = interaction(guild, { sub: "add" });
  await handleWhitelistInteraction(request, settings);
  assert.match(request.replies[0].content, /Stream encore bloqué par les réglages de 1 salon/);
  assert.deepEqual(voiceChannelsBlockingStream(guild, role), ["900000000000000009"]);
});

test("/wl list affiche permanentes et échéances", async () => {
  const { guild } = world({ roleHasStream: true });
  await handleWhitelistInteraction(interaction(guild, { sub: "temp", duree: "2h" }), settings);
  const list = interaction(guild, { sub: "list" });
  await handleWhitelistInteraction(list, settings);
  assert.match(list.replies[0].content, /WHITELIST · 1 membre/);
  assert.match(list.replies[0].content, /jusqu'au <t:/);
});
