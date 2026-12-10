// Mission 04 B-12 : les routeurs extraits de bot/index.js s'attachent au client comme avant
// et le routeur d'interactions garde son refus privé hors des serveurs autorisés.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { registerInteractionRouter } from "./interaction-router.js";
import { registerMessageRouter } from "./message-router.js";
import { registerReadyTasks } from "./ready-tasks.js";
import { registerServerAuditEvents } from "./server-audit-events.js";
import { createSlashLayer } from "./slash-layer.js";
import { registerGuardEvents } from "./guard-events.js";
import { registerMemberEvents } from "./member-events.js";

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
  const guard = new EventEmitter();
  assert.equal(typeof registerGuardEvents(guard, {}).guardWatch, "function");
  assert.deepEqual(listeners(guard), {
    autoModerationActionExecution: 1, channelDelete: 1, guildBanAdd: 1, guildIntegrationsUpdate: 1,
    guildMemberAdd: 2, guildMemberRemove: 2, guildMemberUpdate: 2, roleDelete: 1, roleUpdate: 2,
    userUpdate: 1, webhooksUpdate: 2,
  });
  const members = new EventEmitter();
  assert.equal(typeof registerMemberEvents(members, {}).ghostPing, "function");
  assert.deepEqual(listeners(members), {
    guildMemberAdd: 1, guildMemberRemove: 1, guildMemberUpdate: 1, inviteCreate: 1, inviteDelete: 1,
    messageDelete: 1, messageDeleteBulk: 1, messageReactionAdd: 1, messageReactionRemove: 1,
  });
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

// Un nom lu par un routeur et absent de son appel dans index.js vaudrait undefined sans
// erreur : chaque ctx.X doit être fourni par un accesseur, et toute clé courte réécrite
// ({ record } devenu record: ctx.record) doit lire le même nom.
test("every ctx value a router reads is provided by its call in index.js", () => {
  const index = readFileSync(new URL("../index.js", import.meta.url), "utf8");
  const dir = new URL("./", import.meta.url);
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".js") && !name.endsWith(".test.js"))) {
    const source = readFileSync(new URL(file, dir), "utf8");
    const factory = /export function (\w+)\(client, ctx\)/.exec(source);
    if (!factory) continue;
    const start = index.indexOf(`${factory[1]}(client, {`);
    assert.ok(start > 0, `${factory[1]} is called from index.js`);
    const call = index.slice(start, index.indexOf("\n});", start));
    const provided = new Set([...call.matchAll(/get (\w+)\(\)/g)].map((match) => match[1]));
    const missing = [...new Set([...source.matchAll(/\bctx\.(\w+)/g)].map((match) => match[1]))].filter((name) => !provided.has(name));
    assert.deepEqual(missing, [], `${file}: ctx names not provided`);
    const renamed = [...source.matchAll(/\b(\w+): ctx\.(\w+)\b(?![\w(\[.])/g)]
      .filter(([, key, name]) => name.length > key.length && name.startsWith(key) && key.endsWith(name.slice(key.length)))
      .map(([text]) => text);
    assert.deepEqual(renamed, [], `${file}: shorthand rewritten to another name`);
  }
});
