import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "pnd-personal-role-style-"));
process.env.HER_DB_PATH = join(directory, "economy.sqlite");
const { db } = await import("../../database.js");
const style = await import("./personal-role-style.js");

after(() => { db.close(); delete process.env.HER_DB_PATH; rmSync(directory, { recursive: true, force: true }); });

const G = "100000";
function addRole(memberId, roleId) {
  db.prepare("INSERT INTO sysplus_member_roles(guild_id,member_id,role_id,created_by,created_at,updated_at) VALUES(?,?,?,?,1,1)").run(G, memberId, roleId, memberId);
  db.prepare("INSERT INTO personal_role_protection(guild_id,role_id,owner_id,enabled,name,color,icon,updated_at) VALUES(?,?,?,1,'r',0,NULL,1)").run(G, roleId, memberId);
}

test("templates only change colour and icon, never the name, never a permission", () => {
  assert.ok(style.ROLE_TEMPLATES.length >= 8);
  for (const template of style.ROLE_TEMPLATES) {
    assert.match(template.color, /^#[\dA-F]{6}$/);
    for (const edit of [style.templateEdit(template), style.templateEdit(template, { roleIcons: true })]) {
      assert.deepEqual(edit.permissions, []);
      assert.equal("name" in edit, false);
      assert.deepEqual(Object.keys(edit).filter((k) => !["color", "permissions", "unicodeEmoji", "icon"].includes(k)), []);
    }
  }
  assert.equal("unicodeEmoji" in style.templateEdit(style.templateByKey("royal")), false, "no icon change without ROLE_ICONS");
  assert.deepEqual(style.templateEdit(style.templateByKey("sobre"), { roleIcons: true }), { color: 0x9E9E9E, permissions: [], unicodeEmoji: null, icon: null });
  assert.throws(() => style.templateEdit(style.templateByKey("nope")), /inconnu/);
});

test("durations: permanent or 7/30/90 days, anything else refused", () => {
  assert.equal(style.expiryFor("permanent", 1000), null);
  assert.equal(style.expiryFor("7j", 0), 7 * 86_400_000);
  assert.equal(style.expiryFor("90j", 0), 90 * 86_400_000);
  assert.throws(() => style.expiryFor("1000j"), /Durée inconnue/);
});

test("the owner sets their own duration, but cannot override one set by staff", () => {
  addRole("200000", "900001");
  assert.deepEqual(style.personalRoleExpiry(G, "200000"), { expiresAt: null, setBy: null });
  assert.equal(style.setPersonalRoleExpiry({ guildId: G, memberId: "200000", actorId: "200000", value: "7j", now: 0 }), 7 * 86_400_000);
  assert.equal(style.setPersonalRoleExpiry({ guildId: G, memberId: "200000", actorId: "200000", value: "permanent" }), null);
  style.setPersonalRoleExpiry({ guildId: G, memberId: "200000", actorId: "300000", value: "30j", byStaff: true, now: 0 });
  assert.throws(() => style.setPersonalRoleExpiry({ guildId: G, memberId: "200000", actorId: "200000", value: "permanent" }), /staff/);
  style.setPersonalRoleExpiry({ guildId: G, memberId: "200000", actorId: "300000", value: "permanent", byStaff: true });
  assert.equal(style.setPersonalRoleExpiry({ guildId: G, memberId: "200000", actorId: "200000", value: "90j", now: 0 }), 90 * 86_400_000, "staff made it permanent: owner may choose again");
  assert.throws(() => style.setPersonalRoleExpiry({ guildId: G, memberId: "999999", actorId: "999999", value: "7j" }), /pas de rôle perso/);
});

test("sweep deletes due roles only, forgets their data, keeps roles the bot cannot manage", async () => {
  db.prepare("DELETE FROM sysplus_member_roles").run();
  addRole("210000", "910000"); addRole("220000", "920000"); addRole("230000", "930000"); addRole("240000", "940000");
  const set = (member, at) => db.prepare("UPDATE sysplus_member_roles SET expires_at=? WHERE member_id=?").run(at, member);
  set("210000", 100); set("220000", 100); set("230000", 10_000); set("240000", 100);
  const deleted = [];
  const roles = {
    910000: { editable: true, delete: async () => { deleted.push("910000"); } },
    920000: { editable: false, delete: async () => { deleted.push("920000"); } },
    // 940000: already gone on Discord → data cleaned up anyway
  };
  const client = { guilds: { cache: new Map([[G, { roles: { fetch: async (id) => roles[id] ?? null } }]]) } };
  const events = [];
  assert.equal(await style.sweepExpiredPersonalRoles(client, { now: 1_000, record: (e) => events.push(e) }), 2);
  assert.deepEqual(deleted, ["910000"]);
  assert.deepEqual(events.sort(), ["personal_role_expired", "personal_role_expired", "personal_role_expiry_error"]);
  const left = db.prepare("SELECT member_id FROM sysplus_member_roles ORDER BY member_id").all().map((r) => r.member_id);
  assert.deepEqual(left, ["220000", "230000"]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM personal_role_protection WHERE role_id IN ('910000','940000')").get().n, 0);
  assert.equal(await style.sweepExpiredPersonalRoles(client, { now: 1_000, allowedGuild: () => false }), 0, "unserved guilds untouched");
});
