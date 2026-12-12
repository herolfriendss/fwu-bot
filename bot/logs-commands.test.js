import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "fwu-logs-commands-"));
process.env.HER_DB_PATH = join(directory, "runtime.sqlite");
const OWNER = "900000000000000009";
const env = { PND_OWNER_DISCORD_ID: OWNER };

const { runLogsCommand } = await import("./logs-commands.js");
const { logEvent } = await import("./log-events.js");
const config = await import("./logs-config.js");
const { db } = await import("./database.js");
after(() => { db.close(); delete process.env.HER_DB_PATH; rmSync(directory, { recursive: true, force: true }); });

const guild = { id: "1562643485981544559", ownerId: "100000000000000001" };
const staff = { id: "200000000000000002", permissions: { has: () => true }, roles: { cache: { has: () => false } } };
const member = { id: "300000000000000003", permissions: { has: () => false }, roles: { cache: { has: () => false } } };

test("configuration is OWNER-only, search and cases are staff-only", async () => {
  assert.match((await runLogsCommand({ guild, member: staff, userId: staff.id, sub: "hub", serveur: "111111111111111111" }, { env })).content, /OWNER/);
  assert.match((await runLogsCommand({ guild, member, userId: member.id, sub: "rechercher" }, { env })).content, /staff/);
  assert.match((await runLogsCommand({ guild, member, userId: member.id, sub: "dossier", numero: 1 }, { env })).content, /staff/);
  const ok = await runLogsCommand({ guild, member: staff, userId: OWNER, sub: "hub", serveur: "111111111111111111" }, { env });
  assert.match(ok.content, /✅/);
  assert.equal(config.logsHubGuildId(env), "111111111111111111");
  assert.equal(ok.visibility, "private");
});

test("MZ cannot be activated from /logs and a new source gets its own channel set", async () => {
  const refused = await runLogsCommand({ guild, member: staff, userId: OWNER, sub: "source-activer", serveur: "1505904703563894814", actif: true }, { env });
  assert.match(refused.content, /MZ reste désactivé/);
  await runLogsCommand({ guild, member: staff, userId: OWNER, sub: "source-ajouter", serveur: "222222222222222222", nom: "test", libelle: "Test" }, { env });
  await runLogsCommand({ guild, member: staff, userId: OWNER, sub: "source-activer", serveur: "222222222222222222", actif: true }, { env });
  const { logChannelForGuild } = await import("./logs-hub.js");
  assert.equal(logChannelForGuild("222222222222222222", "", "moderation").name, "test-logs-sanctions");
  assert.equal(logChannelForGuild(guild.id, "", "moderation").name, "logs-sanctions");
});

test("/dossier shows the case and /logs rechercher finds it", async () => {
  const { caseNumber } = await logEvent(guild, null, { category: "moderation", action: "ban", severity: "warning", actorId: staff.id, targetId: member.id, reason: "spam" }, { send: async () => true });
  const view = await runLogsCommand({ guild, member: staff, userId: staff.id, sub: "dossier", numero: caseNumber }, { env });
  assert.match(JSON.stringify(view.embeds), /spam/);
  const found = await runLogsCommand({ guild, member: staff, userId: staff.id, sub: "rechercher", membreId: member.id, periode: "7j" }, { env });
  assert.match(found.content, /Bannissement/);
  const timeline = await runLogsCommand({ guild, member: staff, userId: staff.id, sub: "chronologie", membreId: member.id }, { env });
  assert.match(timeline.content, /Chronologie/);
});

// --- /logs configurer dans le serveur de logs (05/12) ---
const { runHubSetup } = await import("./logs-commands.js");

function hubClient() {
  const calls = [];
  const roles = new Map();
  const chans = new Map();
  const finder = (map) => ({ find: (fn) => [...map.values()].find(fn), values: () => map.values(), get: (id) => map.get(id) });
  let next = 5000;
  const everyone = { id: config.logsHubGuildId(env), name: "@everyone" };
  const hub = {
    id: everyone.id,
    members: { me: { id: "990000000000000001", permissions: { has: () => true } } },
    roles: { everyone, cache: finder(roles), create: async (data) => { const r = { id: String(next++), name: data.name, permissions: { has: () => false } }; roles.set(r.id, r); calls.push("role"); return r; } },
    channels: { cache: finder(chans), create: async (data) => { const c = { id: String(next++), name: data.name, type: data.type, parentId: data.parent ?? null, permissionsLocked: true, data, edit: async () => {}, permissionOverwrites: { set: async () => {} }, lockPermissions: async () => {}, setParent: async () => {} }; chans.set(c.id, c); calls.push("channel"); return c; } },
  };
  return { calls, client: { guilds: { cache: { get: (id) => (id === hub.id ? hub : undefined) } } } };
}
const setupInteraction = (userId, apply, client) => ({ user: { id: userId }, client, options: { getBoolean: (name) => (name === "appliquer" ? apply : null) } });

test("scénario A : l'OWNER obtient l'aperçu sans modification, puis l'application crée le serveur de logs", async () => {
  const { calls, client } = hubClient();
  const preview = await runHubSetup(setupInteraction(OWNER, false, client), { env });
  assert.doesNotMatch(preview.content, /⛔|❌/);
  assert.equal(calls.length, 0, "aperçu : rien n'est créé");
  const applied = await runHubSetup(setupInteraction(OWNER, true, client), { env });
  assert.doesNotMatch(applied.content, /⛔/);
  assert.ok(calls.length > 0, "appliquer : rôles et salons créés");
});

test("scénario B : un membre non OWNER reçoit un refus immédiat, sans aucune modification", async () => {
  const { calls, client } = hubClient();
  const refusal = await runHubSetup(setupInteraction(staff.id, true, client), { env });
  assert.match(refusal.content, /réservée à l'OWNER/);
  assert.equal(calls.length, 0);
});

test("/logs configurer donne l'accès à PRIME et au bot qui lance la commande, par leur rôle géré (décision 186)", async () => {
  const { logWritersFor } = await import("./logs-commands.js");
  const SELF = "700000000000000001", PRIME = "700000000000000002";
  const member = (id) => ({ id, user: { username: id === SELF ? "suckme" : "prime" } });
  const roles = (withPrime) => new Map([["m1", { managed: true, tags: { botId: SELF } }], ...(withPrime ? [["m2", { managed: true, tags: { botId: PRIME } }]] : [])]);
  const hub = (withPrime, present = true) => ({ id: "800000000000000001", members: { fetch: async ({ user }) => (user === PRIME && !present ? null : member(user)) }, roles: { cache: { find: (fn) => [...roles(withPrime).values()].find(fn) } } });
  const client = { user: { id: SELF } };
  const both = await logWritersFor(hub(true), client, {}, () => ({ fwu: PRIME }));
  assert.deepEqual(both.writers.map((m) => m.id), [SELF, PRIME]);
  assert.deepEqual(both.warnings, []);
  const noRole = await logWritersFor(hub(false), client, {}, () => ({ fwu: PRIME }));
  assert.deepEqual(noRole.writers.map((m) => m.id), [SELF]);
  assert.match(noRole.warnings[0], /rôle géré/);
  const absent = await logWritersFor(hub(true, false), client, {}, () => ({ fwu: PRIME }));
  assert.match(absent.warnings[0], /PRIME.*invite/);
  const alone = await logWritersFor(hub(false), client, {}, () => ({}));
  assert.deepEqual(alone.writers.map((m) => m.id), [SELF]);
});
