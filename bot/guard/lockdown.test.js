import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PermissionsBitField } from "discord.js";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "fwu-lockdown-")), "db.sqlite");
const { getAntiNukeConfig, saveAntiNukeConfig, lockdownFor, registerBotIdentity } = await import("./anti-nuke.js");
const { handleBotAdded, handleRoleDrift, handleWebhookCreated } = await import("./raid-protection.js");

const OWNER = "900000000000000001";
const GUILD_OWNER = "900000000000000002";
const TRUSTED = "900000000000000003";
const ATTACKER = "900000000000000004";
const FWU_BOT = "900000000000000005";
const now = Date.now();
const auditBy = (executorId, targetId = null) => async () => ({ entries: [{ executor: { id: executorId }, target: { id: targetId }, createdTimestamp: now }] });
const guildFor = (id, executorId, targetId = null) => ({ id, ownerId: GUILD_OWNER, fetchAuditLogs: auditBy(executorId, targetId), channels: { cache: new Map() } });

test("verrou : coupé par défaut, réglage gardé avec le reste de l'anti-nuke", () => {
  const g = "800000000000000001";
  assert.equal(getAntiNukeConfig(g).lockdown, false);
  assert.equal(lockdownFor({ id: g, ownerId: GUILD_OWNER }), null);
  saveAntiNukeConfig(g, { lockdown: true, trusted: [TRUSTED] }, OWNER);
  assert.equal(getAntiNukeConfig(g).lockdown, true);
  saveAntiNukeConfig(g, { threshold: 5 }, OWNER);
  assert.equal(getAntiNukeConfig(g).lockdown, true, "un autre réglage ne coupe pas le verrou");
  registerBotIdentity("guard", FWU_BOT);
  const untrusted = lockdownFor({ id: g, ownerId: GUILD_OWNER }, { ownerId: OWNER, selfId: "900000000000000099" });
  assert.equal(untrusted(ATTACKER), true);
  for (const id of [OWNER, GUILD_OWNER, TRUSTED, FWU_BOT, "900000000000000099"]) assert.equal(untrusted(id), false, id);
  assert.equal(untrusted(null), false, "exécuteur inconnu : on n'annule pas");
});

test("verrou : bot ajouté par une personne non autorisée → expulsé ; sinon seulement signalé", async () => {
  const kicks = [];
  const bot = (guild) => ({ id: "700000000000000001", user: { bot: true }, guild, kick: async (reason) => kicks.push(reason) });
  await handleBotAdded(bot(guildFor("800000000000000002", ATTACKER, "700000000000000001")), { untrusted: (id) => id === ATTACKER });
  assert.equal(kicks.length, 1);
  assert.match(kicks[0], /Verrou GUARD/);
  await handleBotAdded(bot(guildFor("800000000000000002", GUILD_OWNER, "700000000000000001")), { untrusted: (id) => id === ATTACKER });
  await handleBotAdded(bot(guildFor("800000000000000002", ATTACKER, "700000000000000001")), { untrusted: null });
  assert.equal(kicks.length, 1, "propriétaire ou verrou coupé : pas d'expulsion");
});

test("verrou : permission dangereuse ajoutée → remise comme avant", async () => {
  const before = new PermissionsBitField([]);
  const after = new PermissionsBitField([PermissionsBitField.Flags.Administrator]);
  const restored = [];
  const role = (guild) => ({ id: "700000000000000002", guild, permissions: after, members: new Map(), setPermissions: async (value) => restored.push(value) });
  await handleRoleDrift({ permissions: before }, role(guildFor("800000000000000003", ATTACKER, "700000000000000002")), { untrusted: (id) => id === ATTACKER });
  assert.equal(restored.length, 1);
  assert.equal(restored[0], before);
  await handleRoleDrift({ permissions: before }, role(guildFor("800000000000000003", TRUSTED, "700000000000000002")), { untrusted: (id) => id === ATTACKER });
  assert.equal(restored.length, 1, "personne de confiance : rien n'est annulé");
});

test("verrou : webhook créé par une personne non autorisée → supprimé, seulement les siens et récents", async () => {
  const deleted = [];
  const hook = (id, ownerId, age) => ({ id, owner: { id: ownerId }, createdTimestamp: now - age, delete: async () => deleted.push(id) });
  const hooks = new Map([["h1", hook("h1", ATTACKER, 5_000)], ["h2", hook("h2", TRUSTED, 5_000)], ["h3", hook("h3", ATTACKER, 600_000)]]);
  const channel = { id: "700000000000000003", guild: guildFor("800000000000000004", ATTACKER), fetchWebhooks: async () => hooks };
  await handleWebhookCreated(channel, { untrusted: (id) => id === ATTACKER, now });
  assert.deepEqual(deleted, ["h1"]);
});
