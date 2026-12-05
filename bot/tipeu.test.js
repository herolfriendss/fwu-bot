import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PermissionFlagsBits as P } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "fwu-tipeu-"));
process.env.HER_DB_PATH = join(directory, "runtime.sqlite");
const OWNER = "900000000000000009";
const env = { PND_OWNER_DISCORD_ID: OWNER };
const GUILD = "100000000000000001";

const { applyTipeu, liftTipeu, getTipeu, TIPEU_NICKNAME } = await import("./tipeu.js");
const { setRoleTiersForTests } = await import("./shared/tiers.js");
const { enforceProtectedNickname, handleLocknameMessage } = await import("./systems/lockname/commands.js");
const { publicSensitiveText } = await import("./reply-layer.js");
const { db } = await import("./database.js");
after(() => { db.close(); delete process.env.HER_DB_PATH; rmSync(directory, { recursive: true, force: true }); });

function world() {
  const members = new Map();
  const guild = { id: GUILD, ownerId: "100000000000000099", client: { user: { id: "bot" } }, members: { fetchMe: async () => members.get("bot"), fetch: async (arg) => members.get(typeof arg === "string" ? arg : arg.user) ?? null } };
  const member = (id, position, roleIds = [], perms = []) => {
    const m = {
      id, guild, nickname: null, displayName: id,
      user: { id, tag: `${id}#0`, bot: id === "bot" },
      permissions: { has: (flag) => perms.includes(flag) },
      roles: { highest: { position }, cache: new Map(roleIds.map((r) => [r, { id: r }])) },
      setNickname: async (nick) => { m.nickname = nick; },
    };
    members.set(id, m);
    return m;
  };
  member("bot", 50, [], [P.ManageNicknames]);
  guild.members.me = members.get("bot");
  return { guild, member, members };
}

test("seuls l'OWNER et les paliers 0 % / 1 % peuvent mettre tipeu", async () => {
  const w = world();
  const target = w.member("300000000000000001", 2);
  target.nickname = "Ancien";
  const staff = w.member("300000000000000002", 20, ["role-10"]);
  setRoleTiersForTests(GUILD, [["role-10", 10], ["role-1", 1]]);
  const refused = await applyTipeu({ guild: w.guild, actor: staff, target, env });
  assert.equal(refused.ok, false);
  assert.match(refused.message, /OWNER et aux paliers 0 % et 1 %/);
  assert.equal(target.nickname, "Ancien");

  const high = w.member("300000000000000003", 20, ["role-1"]);
  const done = await applyTipeu({ guild: w.guild, actor: high, target, env });
  assert.equal(done.message, "<@300000000000000001> est maintenant tipeu.");
  assert.equal(target.nickname, TIPEU_NICKNAME);
  assert.ok(getTipeu(GUILD, target.id));

  // Le pseudo est verrouillé : une modification est annulée.
  target.nickname = "Libre";
  assert.equal(await enforceProtectedNickname(target), true);
  assert.equal(target.nickname, "z");

  // /unlockname ne lève pas un tipeu.
  const sys = w.member("300000000000000004", 30, ["sys"], [P.ManageNicknames]);
  const replies = [];
  await handleLocknameMessage({ guild: w.guild, member: sys, author: sys.user, content: `=unlockname <@${target.id}>`, mentions: { members: { first: () => target } }, reply: async (p) => replies.push(p) }, { [GUILD]: { sysPlus: { roleId: "sys" } } });
  assert.match(replies[0].content, /tipeu|réservé/);
  assert.ok(db.prepare("SELECT 1 FROM protected_nicknames WHERE guild_id=? AND member_id=?").get(GUILD, target.id));

  const lifted = await liftTipeu({ guild: w.guild, actor: high, target, env });
  assert.equal(lifted.message, "<@300000000000000001> n'est plus tipeu.");
  assert.equal(target.nickname, "Ancien", "l'ancien pseudo revient");
  assert.equal(db.prepare("SELECT 1 FROM protected_nicknames WHERE guild_id=? AND member_id=?").get(GUILD, target.id), undefined);
});

test("refus : bot, soi-même, rôle égal ou supérieur, déjà tipeu ; l'OWNER passe la hiérarchie", async () => {
  const w = world();
  const owner = w.member(OWNER, 1);
  const bigger = w.member("300000000000000010", 40);
  assert.match((await applyTipeu({ guild: w.guild, actor: owner, target: w.members.get("bot"), env })).message, /bots/);
  assert.match((await applyTipeu({ guild: w.guild, actor: owner, target: owner, env })).message, /OWNER|toi-même|ne peut pas/);
  const done = await applyTipeu({ guild: w.guild, actor: owner, target: bigger, env });
  assert.equal(done.ok, true, "l'OWNER passe malgré un rôle plus haut que le sien");
  assert.match((await applyTipeu({ guild: w.guild, actor: owner, target: bigger, env })).message, /déjà tipeu/);
  setRoleTiersForTests(GUILD, [["role-1", 1]]);
  const tier1 = w.member("300000000000000011", 10, ["role-1"]);
  const above = w.member("300000000000000012", 15);
  assert.match((await applyTipeu({ guild: w.guild, actor: tier1, target: above, env })).message, /égal ou supérieur/);
});

test("un verrou LOCKNAME existant est rendu après /untipeu", async () => {
  const w = world();
  const owner = w.member(OWNER, 1);
  const target = w.member("300000000000000020", 2);
  target.nickname = "Verrouillé";
  db.prepare("INSERT INTO protected_nicknames(guild_id,member_id,nickname,owner_id,created_at) VALUES(?,?,?,?,?)").run(GUILD, target.id, "Verrouillé", "x", 1);
  await applyTipeu({ guild: w.guild, actor: owner, target, env });
  assert.equal(db.prepare("SELECT nickname FROM protected_nicknames WHERE guild_id=? AND member_id=?").get(GUILD, target.id).nickname, "z");
  await liftTipeu({ guild: w.guild, actor: owner, target, env });
  assert.equal(db.prepare("SELECT nickname FROM protected_nicknames WHERE guild_id=? AND member_id=?").get(GUILD, target.id).nickname, "Verrouillé");
});

test("réponse publique : « @membre est maintenant tipeu. » ; blr en minuscules", () => {
  assert.equal(publicSensitiveText("tipeu", "1", "2"), "<@1> est maintenant tipeu (par <@2>).");
  assert.equal(publicSensitiveText("untipeu", "1", "2"), "<@1> n'est plus tipeu (levé par <@2>).");
  assert.match(publicSensitiveText("blr poser", "1", "2"), /a été blr par/);
});
