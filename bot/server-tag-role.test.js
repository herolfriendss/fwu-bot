import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PermissionFlagsBits as P } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "fwu-tag-"));
process.env.HER_DB_PATH = join(directory, "runtime.sqlite");
const GUILD = "100000000000000001";
const { syncServerTagRole, wearsServerTag } = await import("./server-tag-role.js");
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
