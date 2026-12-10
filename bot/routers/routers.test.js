// Mission 04 B-12 : les routeurs extraits de bot/index.js s'attachent au client comme avant
// et le routeur d'interactions garde son refus privé hors des serveurs autorisés.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { registerInteractionRouter } from "./interaction-router.js";
import { registerMessageRouter } from "./message-router.js";
import { registerReadyTasks } from "./ready-tasks.js";
import { registerServerAuditEvents } from "./server-audit-events.js";
import { createSlashLayer } from "./slash-layer.js";

const listeners = (client) => Object.fromEntries(client.eventNames().map((name) => [name, client.listenerCount(name)]));

test("each router attaches exactly the listeners index.js attached before", () => {
  const client = new EventEmitter();
  registerServerAuditEvents(client, {});
  assert.deepEqual(listeners(client), {
    channelCreate: 1, channelDelete: 1, channelUpdate: 1, guildBanAdd: 1, guildBanRemove: 1, guildDelete: 1,
    guildUpdate: 1, messageUpdate: 1, roleCreate: 1, roleDelete: 1, roleUpdate: 1, shardReady: 1,
    shardResume: 1, threadCreate: 1, threadDelete: 1,
  });
  for (const [register, event] of [
    [registerInteractionRouter, "interactionCreate"],
    [registerMessageRouter, "messageCreate"],
    [registerReadyTasks, "clientReady"],
  ]) {
    const single = new EventEmitter();
    register(single, {});
    assert.deepEqual(listeners(single), { [event]: 1 }, event);
  }
  const slash = new EventEmitter();
  const layer = createSlashLayer(slash, {});
  assert.deepEqual(listeners(slash), {}, "the slash layer only returns functions");
  assert.deepEqual(Object.keys(layer).sort(), [
    "commandGroupsForThisBot", "commandPanelContext", "handleCoreSlashInteraction", "handleSavedSlashCommand",
    "helpContextFor", "panelCanSee", "personalHelpFor", "registerSlashCommands", "reportToStaff",
    "slashifyInteractionReplies",
  ]);
  for (const fn of Object.values(layer)) assert.equal(typeof fn, "function");
});

test("an interaction from a guild that is not allowed gets a private refusal through the extracted router", async () => {
  const client = new EventEmitter();
  const recorded = [];
  const replies = [];
  registerInteractionRouter(client, {
    MONOBOT: false,
    ALLOWED_GUILDS: ["100000000000000001"],
    RUNTIME: { profile: "fwu" },
    HOSTED: new Set(),
    record: (code) => recorded.push(code),
    slashifyInteractionReplies: () => {},
  });
  const interaction = {
    guildId: "100000000000000099",
    guild: { id: "100000000000000099" },
    user: { id: "200000000000000002" },
    replied: false,
    deferred: false,
    isChatInputCommand: () => true,
    isAutocomplete: () => false,
    isButton: () => false,
    isRepliable: () => true,
    commandName: "aide",
    async reply(payload) { replies.push(payload); this.replied = true; },
    async followUp(payload) { replies.push(payload); },
    async deferReply() { this.deferred = true; },
  };
  client.emit("interactionCreate", interaction);
  for (let i = 0; i < 50 && !replies.length; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(recorded, ["guild_not_allowed"], "the gate refusal is recorded, nothing else ran");
  assert.equal(replies.length, 1, "exactly one reply");
  const payload = replies[0];
  assert.ok(payload.ephemeral === true || (Number(payload.flags) & 64) === 64, "the refusal is private");
  assert.doesNotMatch(String(payload.content), /erreur est survenue/, "a refusal, not the generic error reply");
});
