import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PermissionFlagsBits as P } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "fwu-tag-"));
process.env.HER_DB_PATH = join(directory, "runtime.sqlite");
const GUILD = "100000000000000001";
const { getServerTagRole, handleServerTagInteraction, membersForServerTagSweep, sweepServerTagRoles, syncServerTagRole, wearsServerTag } = await import("./server-tag-role.js");
const { setRoleTiersForTests } = await import("./shared/tiers.js");
const { db } = await import("./database.js");
after(() => { db.close(); delete process.env.HER_DB_PATH; rmSync(directory, { recursive: true, force: true }); });

test("le tag est reconnu seulement s'il s'agit de ce serveur et qu'il est affiché", () => {
  assert.equal(wearsServerTag({ primaryGuild: { identityGuildId: GUILD, identityEnabled: true, tag: "PND" } }, GUILD), true);
  assert.equal(wearsServerTag({ primaryGuild: { identityGuildId: "autre", identityEnabled: true, tag: "XX" } }, GUILD), false);
  assert.equal(wearsServerTag({ primaryGuild: { identityGuildId: GUILD, identityEnabled: false, tag: "PND" } }, GUILD), false);
  assert.equal(wearsServerTag({ primaryGuild: null }, GUILD), false);
});

test("tag affiché → rôle donné ; tag retiré → rôle retiré", async () => {
  setRoleTiersForTests(GUILD, []);
  const role = { id: "700000000000000001", position: 5, managed: false, permissions: 0n };
  const guild = { id: GUILD, roles: { cache: new Map([[role.id, role]]) }, members: { me: { permissions: { has: (f) => f === P.ManageRoles }, roles: { highest: { position: 10 } } } } };
  const cache = new Map();
  const member = {
    id: "300000000000000001", guild,
    user: { id: "300000000000000001", bot: false, primaryGuild: { identityGuildId: GUILD, identityEnabled: true, tag: "PND" } },
    roles: { cache, add: async (r) => cache.set(r.id, r), remove: async (r) => cache.delete(r.id) },
  };
  db.prepare("INSERT INTO server_tag_roles(guild_id, role_id, configured_by, updated_at) VALUES(?,?,?,?)").run(GUILD, role.id, "x", 1);
  assert.equal(await syncServerTagRole(member), "added");
  assert.ok(cache.has(role.id));
  assert.equal(await syncServerTagRole(member), null, "rien à faire");
  member.user.primaryGuild = null;
  assert.equal(await syncServerTagRole(member), "removed");
  assert.equal(cache.has(role.id), false);
});

test("un rôle à permissions sensibles n'est jamais donné automatiquement", async () => {
  setRoleTiersForTests(GUILD, []);
  const role = { id: "700000000000000002", position: 5, managed: false, permissions: P.Administrator };
  const guild = { id: GUILD, roles: { cache: new Map([[role.id, role]]) }, members: { me: { permissions: { has: () => true }, roles: { highest: { position: 10 } } } } };
  db.prepare("INSERT OR REPLACE INTO server_tag_roles(guild_id, role_id, configured_by, updated_at) VALUES(?,?,?,?)").run(GUILD, role.id, "x", 1);
  const cache = new Map();
  const member = { id: "300000000000000002", guild, user: { id: "300000000000000002", bot: false, primaryGuild: { identityGuildId: GUILD, identityEnabled: true, tag: "PND" } }, roles: { cache, add: async (r) => cache.set(r.id, r), remove: async () => {} } };
  assert.equal(await syncServerTagRole(member), null);
  assert.equal(cache.size, 0);
});

test("/tagserveur : réservé à l'OWNER, au propriétaire et aux admins ; etat et desactiver ; autre commande ignorée", async () => {
  const OWNER = "200000000000000009";
  const guild = { id: GUILD, ownerId: "200000000000000001" };
  const call = async (member, sub, commandName = "tagserveur") => {
    let content = null;
    const interaction = {
      commandName, guild, member,
      isChatInputCommand: () => true,
      deferReply: async () => {},
      editReply: async (payload) => { content = payload.content; assert.deepEqual(payload.allowedMentions, { parse: [] }); },
      options: { getSubcommand: () => sub, getRole: () => null },
    };
    const handled = await handleServerTagInteraction(interaction, {}, { env: { PND_OWNER_DISCORD_ID: OWNER } });
    return { handled, content };
  };
  const plain = { id: "200000000000000002", permissions: { has: () => false } };
  const admin = { id: "200000000000000003", permissions: { has: (flag) => flag === P.Administrator } };
  const manageGuildOnly = { id: "200000000000000004", permissions: { has: (flag) => flag === P.ManageGuild } };
  assert.deepEqual(await call(plain, "etat", "autre"), { handled: false, content: null });
  assert.match((await call(plain, "etat")).content, /Réservé/);
  assert.match((await call(manageGuildOnly, "desactiver")).content, /Réservé/, "Gérer le serveur ne suffit pas");
  db.prepare("INSERT OR REPLACE INTO server_tag_roles(guild_id, role_id, configured_by, updated_at) VALUES(?,?,?,?)").run(GUILD, "300000000000000001", OWNER, 1);
  assert.match((await call(admin, "etat")).content, /<@&300000000000000001>/);
  assert.match((await call({ id: OWNER, permissions: { has: () => false } }, "desactiver")).content, /ne donne plus de rôle/);
  assert.equal(getServerTagRole(GUILD), null);
  assert.match((await call({ id: guild.ownerId, permissions: { has: () => false } }, "etat")).content, /Aucun rôle/);
  assert.match((await call(admin, "role")).content, /Choisis un rôle/);
});

test("balayage : le cache complet évite fetch ; un cache incomplet fetch ; un échec retombe sur le cache", async () => {
  setRoleTiersForTests(GUILD, []);
  const role = { id: "700000000000000009", position: 1, managed: false, permissions: 0n };
  db.prepare("INSERT OR REPLACE INTO server_tag_roles(guild_id, role_id, configured_by, updated_at) VALUES(?,?,?,?)").run(GUILD, role.id, "x", 1);
  const makeMember = (id, wears) => {
    const roles = new Map(wears ? [] : [[role.id, role]]);
    return {
      id,
      guild: null,
      user: { id, bot: false, primaryGuild: wears ? { identityGuildId: GUILD, identityEnabled: true, tag: "PND" } : null },
      roles: { cache: roles, add: async (r) => roles.set(r.id, r), remove: async (r) => roles.delete(r.id) },
    };
  };
  const wearing = makeMember("300000000000000011", true);
  const stale = makeMember("300000000000000012", false);
  const members = new Map([[wearing.id, wearing], [stale.id, stale]]);
  let fetches = 0;
  const guild = {
    id: GUILD,
    memberCount: members.size,
    roles: { cache: new Map([[role.id, role]]) },
    members: {
      cache: members,
      me: { permissions: { has: (flag) => flag === P.ManageRoles }, roles: { highest: { position: 10 } } },
      fetch: async () => { fetches += 1; return members; },
    },
  };
  wearing.guild = guild;
  stale.guild = guild;

  assert.equal(fetches, 0);
  const cached = await sweepServerTagRoles(guild);
  assert.equal(fetches, 0, "cache complet : aucun fetch");
  assert.deepEqual(cached, { added: 1, removed: 1 });
  assert.equal(wearing.roles.cache.has(role.id), true);
  assert.equal(stale.roles.cache.has(role.id), false);

  const offline = makeMember("300000000000000013", true);
  offline.guild = guild;
  guild.memberCount = members.size + 1;
  guild.members.fetch = async () => {
    fetches += 1;
    members.set(offline.id, offline);
    guild.memberCount = members.size;
    return members;
  };
  const filled = await sweepServerTagRoles(guild);
  assert.equal(fetches, 1, "cache plus petit que memberCount : un fetch");
  assert.equal(filled.added, 1);
  assert.equal(offline.roles.cache.has(role.id), true);

  guild.memberCount = members.size + 5;
  guild.members.fetch = async () => { fetches += 1; throw new Error("rate limit"); };
  const fallback = await sweepServerTagRoles(guild);
  assert.equal(fetches, 2);
  assert.deepEqual(fallback, { added: 0, removed: 0 }, "échec du fetch : on synchronise le cache déjà là");
  assert.equal(await membersForServerTagSweep({
    memberCount: 99,
    members: { cache: members, fetch: async () => { throw new Error("down"); } },
  }), members);
});
