import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runtimeSource } from "./runtime-source.js";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "fwu-voice-extras-")), "db.sqlite");

const extras = await import("./voice-access-extras.js");
const { buildPlan } = await import("./v4-commands.js");
const { voiceCommand } = await import("./voice-permissions.js");
const {
  parseAccessDuration, scheduleAccessExpiry, clearAccessExpiry, accessExpiriesFor, dueAccessExpiries, sweepVoiceAccessExpiries,
  individualAccessIds, formatAccessList, addVoiceFriend, removeVoiceFriend, listVoiceFriends, applyVoiceFriends, voiceFriendsReply,
  MAX_VOICE_FRIENDS,
} = extras;

const G = "200000000000000001";
const C = "210000000000000001";
const CONNECT = 1n << 20n;
const VIEW = 1n << 10n;

test("durée d'accès : 30m, 2h, 1j ; hors limites ou illisible refusée", () => {
  assert.equal(parseAccessDuration(""), null);
  assert.equal(parseAccessDuration("30m"), 30 * 60_000);
  assert.equal(parseAccessDuration("90min"), 90 * 60_000);
  assert.equal(parseAccessDuration("2h"), 2 * 3_600_000);
  assert.equal(parseAccessDuration("1j"), 86_400_000);
  assert.equal(parseAccessDuration("7d"), 7 * 86_400_000);
  assert.throws(() => parseAccessDuration("8j"), /hors limites/);
  assert.throws(() => parseAccessDuration("0m"), /hors limites/);
  assert.throws(() => parseAccessDuration("demain"), /Durée invalide/);
});

test("accès temporaire : retiré à l'échéance pour ce seul membre, puis oublié", async () => {
  scheduleAccessExpiry({ guildId: G, channelId: C, memberId: "301", grantedBy: "300", expiresAt: 1_000 });
  scheduleAccessExpiry({ guildId: G, channelId: C, memberId: "302", grantedBy: "300", expiresAt: 10_000 });
  assert.deepEqual([...accessExpiriesFor(G, C).keys()].sort(), ["301", "302"]);
  const edits = [];
  const channel = { permissionOverwrites: { edit: async (id, perms) => { edits.push([id, perms]); } } };
  const client = { guilds: { cache: new Map([[G, { channels: { fetch: async (id) => (id === C ? channel : null) } }]]) } };
  assert.equal(await sweepVoiceAccessExpiries(client, { now: 5_000 }), 1);
  assert.deepEqual(edits, [["301", { ViewChannel: null, Connect: null }]], "seul l'accès arrivé à échéance est retiré, jamais @everyone");
  assert.deepEqual([...accessExpiriesFor(G, C).keys()], ["302"]);
  clearAccessExpiry({ guildId: G, channelId: C, memberId: "302" });
  assert.equal(dueAccessExpiries(Number.MAX_SAFE_INTEGER).length, 0);
});

test("accès temporaire d'un serveur absent : gardé, sauf après un jour de retard", async () => {
  scheduleAccessExpiry({ guildId: "299", channelId: C, memberId: "303", grantedBy: "300", expiresAt: 1_000 });
  const client = { guilds: { cache: new Map() } };
  await sweepVoiceAccessExpiries(client, { now: 2_000 });
  assert.equal(dueAccessExpiries(2_000).length, 1);
  await sweepVoiceAccessExpiries(client, { now: 1_000 + 2 * 86_400_000 });
  assert.equal(dueAccessExpiries(Number.MAX_SAFE_INTEGER).length, 0);
});

test("liste des accès : membres avec Connect autorisé seulement, bot exclu", () => {
  const overwrites = [
    { id: G, type: 0, allow: "0" },
    { id: "401", type: 1, allow: String(CONNECT | VIEW) },
    { id: "402", type: 1, allow: String(VIEW) },
    { id: "403", type: 0, allow: String(CONNECT) },
    { id: "bot", type: 1, allow: { bitfield: CONNECT } },
  ];
  assert.deepEqual(individualAccessIds(overwrites, { exclude: ["bot"] }), ["401"]);
  const text = formatAccessList("Salon", ["401"], new Map([["401", 3_600_000]]));
  assert.match(text, /<@401> — jusqu'à <t:3600:R>/);
  assert.match(formatAccessList("Salon", []), /Personne/);
});

test("amis vocaux : par membre et par serveur, limite, jamais soi-même", () => {
  assert.equal(addVoiceFriend(G, "500", "500"), "self");
  assert.equal(addVoiceFriend(G, "500", "501"), "added");
  assert.equal(addVoiceFriend(G, "500", "501"), "already");
  assert.deepEqual(listVoiceFriends(G, "500"), ["501"]);
  assert.deepEqual(listVoiceFriends("299", "500"), [], "isolé par serveur");
  assert.deepEqual(listVoiceFriends(G, "501"), [], "isolé par propriétaire");
  for (let i = 0; i < MAX_VOICE_FRIENDS - 1; i += 1) addVoiceFriend(G, "500", `6${String(i).padStart(2, "0")}`);
  assert.equal(addVoiceFriend(G, "500", "699"), "full");
  assert.equal(removeVoiceFriend(G, "500", "501"), true);
  assert.match(voiceFriendsReply({ guildId: G, ownerId: "500", action: "ajouter", friendId: "700", friendIsBot: true }), /bot/);
  assert.match(voiceFriendsReply({ guildId: G, ownerId: "777", action: "liste" }), /vide/);
});

test("amis vocaux : accès individuel (voir + rejoindre) donné au passage en privé, membres partis ignorés", async () => {
  addVoiceFriend(G, "800", "801");
  addVoiceFriend(G, "800", "802");
  addVoiceFriend(G, "800", "803");
  const edits = [];
  const members = new Map([["801", { id: "801", user: { bot: false } }], ["803", { id: "803", user: { bot: true } }]]);
  const channel = {
    guild: { id: G, members: { fetch: async (id) => members.get(id) ?? Promise.reject(new Error("absent")) } },
    permissionOverwrites: { edit: async (member, perms) => { edits.push([member.id, perms]); } },
  };
  assert.equal(await applyVoiceFriends(channel, "800", { botId: "999" }), 1);
  assert.deepEqual(edits, [["801", { ViewChannel: true, Connect: true }]]);
});

test("commandes : /access durée, /accesliste, /amis, /voc demander passent par le gestionnaire vocal", () => {
  const user = { id: "300000000000000001" };
  const make = (commandName, extra = {}) => ({ commandName, options: { getUser: () => user, getString: () => extra.duree ?? null, getChannel: () => ({ id: C }), getSubcommandGroup: () => null, getSubcommand: () => extra.sub ?? null } });
  assert.equal(buildPlan(make("access", { duree: "2 h" })).content, "=access <@300000000000000001> 2h");
  assert.equal(buildPlan(make("access")).content, "=access <@300000000000000001>");
  assert.equal(buildPlan(make("accesliste")).content, "=accesliste");
  assert.equal(buildPlan(make("amis", { sub: "ajouter" })).content, "=amis ajouter <@300000000000000001>");
  assert.equal(buildPlan(make("amis", { sub: "liste" })).content, "=amis liste");
  for (const name of ["=accesliste", "=amis", "=demandevocal"]) assert.equal(voiceCommand(`${name} x`), name);
});

test("source : panneau vocal (donner, retirer, qui a accès), durée et amis branchés, rien pour @everyone", () => {
  const source = readFileSync(new URL("./voice-commands.js", import.meta.url), "utf8");
  assert.match(source, /voice:\$\{panelId\}:list/);
  assert.match(source, /voice:\$\{panelId\}:unallow/);
  assert.match(source, /action === "allow" \? \{ ViewChannel: true, Connect: true \}/);
  assert.match(source, /scheduleAccessExpiry\(/);
  assert.match(source, /applyVoiceFriends\(channel, member\.id/);
  const extrasSource = readFileSync(new URL("./voice-access-extras.js", import.meta.url), "utf8");
  assert.doesNotMatch(extrasSource, /roles\.everyone/);
  const index = runtimeSource();
  assert.match(index, /guardedJob\("voice_access_expiry_error", .*sweepVoiceAccessExpiries\(client\)/);
});

test("/access reset (décision 173) : seuls les accès individuels, jamais le bot, l'auteur ni le propriétaire du vocal", () => {
  const C = 1n << 20n;
  const overwrites = [
    { id: "everyone", type: 0, allow: { bitfield: 0n } },
    { id: "role", type: 0, allow: { bitfield: C } },
    { id: "bot", type: 1, allow: { bitfield: C } },
    { id: "actor", type: 1, allow: { bitfield: C } },
    { id: "owner", type: 1, allow: { bitfield: C } },
    { id: "guest1", type: 1, allow: { bitfield: C } },
    { id: "guest2", type: 1, allow: { bitfield: C | 1024n } },
    { id: "denied", type: 1, allow: { bitfield: 1024n } },
  ];
  assert.deepEqual(extras.accessResetTargets(overwrites, { botId: "bot", actorId: "actor", ownerId: "owner" }), ["guest1", "guest2"]);
  assert.deepEqual(extras.accessResetTargets([], { botId: "bot" }), []);
  assert.deepEqual(extras.accessResetTargets(overwrites).sort(), ["actor", "bot", "guest1", "guest2", "owner"]);
  const plan = buildPlan({ commandName: "accesreset", options: { getUser: () => null, getString: () => null, getSubcommandGroup: () => null, getSubcommand: () => null } });
  assert.equal(plan.handler, "voice");
  assert.equal(plan.content, "=accesreset");
  assert.ok(voiceCommand("=accesreset"), "=accesreset est une commande vocale soumise aux droits =access");
  const src = readFileSync(new URL("./voice-commands.js", import.meta.url), "utf8");
  assert.match(src, /accessResetTargets\(/);
  assert.match(src, /voiceTargetRefusal/);
});
