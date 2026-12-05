import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { db } from "../database.js";
import { WELCOME_CONFIG_DENIED, canConfigureWelcome, effectiveWelcome, getLocalWelcome, handleWelcomeConfigInteraction, saveLocalWelcome, welcomeFor } from "./welcome-config.js";

const OWNER = "100000000000000001";
const ADMIN = "100000000000000002";
const MEMBER = "100000000000000003";
const GUILD = "300000000000000001";
const JOIN = "400000000000000001";
const LEAVE = "400000000000000002";
process.env.PND_OWNER_DISCORD_ID = OWNER;

beforeEach(() => db.exec("DELETE FROM welcome_local_config"));

const member = (id, { manage = false } = {}) => ({
  id,
  guild: { id: GUILD, name: "Serveur", memberCount: 42 },
  user: { id, createdTimestamp: 1_700_000_000_000, displayAvatarURL: () => null },
  joinedTimestamp: 1_710_000_000_000,
  roles: { cache: new Map() },
  permissions: { has: () => manage },
});

test("droits : OWNER, SYS+ ou gestion du serveur", () => {
  assert.equal(canConfigureWelcome(member(OWNER)), true);
  assert.equal(canConfigureWelcome(member(ADMIN, { manage: true })), true);
  assert.equal(canConfigureWelcome(member(MEMBER)), false);
});

test("le réglage Discord recouvre le site champ par champ", () => {
  const site = { enabled: false, channelId: "", message: "Site {user}", leaveEnabled: true, leaveChannelId: LEAVE, leaveMessage: "Bye" };
  assert.deepEqual(effectiveWelcome(site, null), site);
  saveLocalWelcome(GUILD, "join", { enabled: true, channelId: JOIN, message: "Salut {user}\\nbienvenue" }, ADMIN);
  const merged = welcomeFor(GUILD, { welcome: site });
  assert.equal(merged.enabled, true);
  assert.equal(merged.channelId, JOIN);
  assert.equal(merged.message, "Salut {user}\nbienvenue");
  assert.equal(merged.leaveEnabled, true, "côté départ : celui du site");
  assert.equal(merged.leaveChannelId, LEAVE);
  saveLocalWelcome(GUILD, "leave", { enabled: false }, ADMIN);
  assert.equal(welcomeFor(GUILD, { welcome: site }).leaveEnabled, false);
  assert.equal(getLocalWelcome(GUILD).join_channel_id, JOIN, "désactiver un côté ne touche pas l'autre");
  assert.throws(() => saveLocalWelcome(GUILD, "join", { channelId: "abc" }, ADMIN), /Salon invalide/);
});

function interaction(actor, sub, { channel = null, strings = {} } = {}) {
  const sent = [];
  const replies = [];
  const channels = new Map([[JOIN, { id: JOIN, isTextBased: () => true, send: async (payload) => { sent.push([JOIN, payload]); } }], [LEAVE, { id: LEAVE, isTextBased: () => true, send: async (payload) => { sent.push([LEAVE, payload]); } }]]);
  return {
    sent, replies,
    commandName: "accueil",
    isChatInputCommand: () => true,
    guild: { id: GUILD, name: "Serveur", memberCount: 42, channels: { fetch: async (id) => channels.get(id) ?? null } },
    member: actor,
    user: { id: actor.id },
    options: { getSubcommand: () => sub, getChannel: () => channel, getString: (name) => strings[name] ?? null },
    reply: async (payload) => replies.push(payload.content),
    deferReply: async () => {},
    editReply: async (payload) => replies.push(payload.content),
  };
}

test("/accueil : activer, tester, désactiver ; refusé à un simple membre", async () => {
  const denied = interaction(member(MEMBER), "arrivees", { channel: { id: JOIN } });
  await handleWelcomeConfigInteraction(denied, null);
  assert.equal(denied.replies[0], WELCOME_CONFIG_DENIED);
  assert.equal(getLocalWelcome(GUILD), null);

  const admin = member(ADMIN, { manage: true });
  const on = interaction(admin, "arrivees", { channel: { id: JOIN }, strings: { message: "Coucou {user}" } });
  await handleWelcomeConfigInteraction(on, null);
  assert.match(on.replies.at(-1), /Message d'arrivée activé/);
  await handleWelcomeConfigInteraction(interaction(admin, "departs", { channel: { id: LEAVE } }), null);

  const preview = interaction(admin, "test");
  await handleWelcomeConfigInteraction(preview, null);
  assert.deepEqual(preview.sent.map(([id]) => id), [JOIN, LEAVE]);
  assert.match(preview.sent[0][1].embeds[0].data.description, /Coucou <@100000000000000002>/);

  await handleWelcomeConfigInteraction(interaction(admin, "desactiver", { strings: { quoi: "arrivees" } }), null);
  const state = welcomeFor(GUILD, null);
  assert.equal(state.enabled, false);
  assert.equal(state.leaveEnabled, true);
});
