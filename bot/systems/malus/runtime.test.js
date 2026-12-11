import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "pnd-malus-"));
process.env.HER_DB_PATH = join(directory, "economy.sqlite");
const { handleMalusInteraction, handleMalusMessage, activeKinds, expireMalus } = await import("./commands.js");
const { db } = await import("../../database.js");

function makeGuild() {
  const members = new Map();
  const make = (id, sys = false) => ({ id, user: { id, bot: false, username: id }, displayName: id, guild: null,
    roles: { cache: { has: (r) => sys && r === "sys-role", values: () => [] , some: () => false, map: () => [] }, highest: { position: sys ? 5 : 1 } },
    permissions: { has: () => sys } });
  const actor = make("sys", true), target = make("cible");
  members.set(actor.id, actor); members.set(target.id, target);
  const guild = { id: "g1", ownerId: "owner", members: { me: { id: "bot" }, cache: members, fetch: async (q) => members.get(typeof q === "string" ? q : q.user) ?? null }, roles: { cache: new Map() } };
  actor.guild = guild; target.guild = guild;
  return { guild, actor, target };
}

test("/malus perroquet then a message is reposted transformed; stop lifts it", async (context) => {
  context.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const { guild, actor, target } = makeGuild();
  const sent = [];
  const channel = { send: async (p) => { sent.push(p.content); return { react: async () => {}, delete: async () => {} }; }, permissionsFor: () => ({ has: () => true }) };
  const replies = [];
  const interaction = (sub, extra = {}) => ({
    isChatInputCommand: () => true, inGuild: () => true, commandName: "malus", guild, channel, user: { id: actor.id },
    options: { getSubcommand: () => sub, getUser: () => target.user, getInteger: () => extra.minutes ?? null, getString: () => null },
    deferReply: async () => {}, editReply: async (p) => replies.push(p.content), reply: async () => {},
  });
  await handleMalusInteraction(interaction("perroquet", { minutes: 5 }), { sysPlus: { roleId: "sys-role" } });
  assert.match(replies.at(-1), /Perroquet posé/, replies.at(-1));
  assert.deepEqual(activeKinds("g1", "cible"), ["perroquet"]);

  let deleted = false;
  const message = { guild, channel, author: target.user, member: target, content: "abc", attachments: new Map(), delete: async () => { deleted = true; } };
  assert.equal(await handleMalusMessage(message, () => {}, { random: () => 0.5 }), true);
  assert.equal(deleted, true);
  assert.equal(sent.at(-1), "**cible** : cba");

  // Décision 177 : /malus modifier change la durée restante d'un malus actif seulement.
  const edit = (kind, minutes) => ({ ...interaction("modifier"), options: { ...interaction("modifier").options, getString: () => kind, getInteger: () => minutes } });
  const before = Date.now();
  await handleMalusInteraction(edit("perroquet", 30), { sysPlus: { roleId: "sys-role" } });
  assert.match(replies.at(-1), /fin <t:\d+:R> \(30 min\)/, replies.at(-1));
  const row = db.prepare("SELECT expires_at FROM malus_active WHERE guild_id='g1' AND member_id='cible' AND kind='perroquet'").get();
  assert.ok(row.expires_at >= before + 30 * 60_000 && row.expires_at <= Date.now() + 30 * 60_000);
  await handleMalusInteraction(edit("clown", 5), { sysPlus: { roleId: "sys-role" } });
  assert.match(replies.at(-1), /Aucun malus actif de ce type/);
  await handleMalusInteraction(edit("perroquet", 61), { sysPlus: { roleId: "sys-role" } });
  assert.match(replies.at(-1), /entre 1 et 60 minutes/);
  await handleMalusInteraction({ ...edit("perroquet", 5), user: { id: "cible" } }, { sysPlus: { roleId: "sys-role" } });
  assert.match(replies.at(-1), /réservés aux membres SYS\+/);

  await handleMalusInteraction(interaction("stop"), { sysPlus: { roleId: "sys-role" } });
  assert.match(replies.at(-1), /levé/);
  assert.deepEqual(activeKinds("g1", "cible"), []);
  assert.equal(await handleMalusMessage({ ...message, delete: async () => { throw new Error("ne doit pas"); } }), false);

  // Non-SYS+ refused, owner untouchable
  const bad = { ...interaction("clown"), user: { id: "cible" } };
  await handleMalusInteraction(bad, { sysPlus: { roleId: "sys-role" } });
  assert.match(replies.at(-1), /réservés aux membres SYS\+/);

  // Expiry
  db.prepare("INSERT INTO malus_active VALUES ('g1','cible','clown','sys',0,1,NULL)").run();
  assert.equal(await expireMalus({ guilds: { cache: new Map([["g1", guild]]) } }), 1);
  assert.deepEqual(activeKinds("g1", "cible"), []);
});
