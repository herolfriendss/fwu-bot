import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "fwu-rank-delegates-")), "db.sqlite");
const OWNER = "100000000000000001";
process.env.PND_OWNER_DISCORD_ID = OWNER;
delete process.env.SHARED_DATABASE_URL;

const { addRankDelegate, removeRankDelegate, isRankDelegate, listRankDelegates, MAX_RANK_DELEGATES } = await import("./rank-delegates.js");
const { rankMode, rankAccessReply } = await import("./role-commands.js");
const { roleGrantRefusal } = await import("./role-grant-guard.js");
const { setRoleTiersForTests, forgetTierCache } = await import("./shared/tiers.js");

const G = "200000000000000001";
const G2 = "200000000000000002";
const ADMIN = 1n << 3n;

function interaction(userId, sub, memberId = null, guildId = G) {
  return {
    guild: { id: guildId },
    user: { id: userId },
    options: {
      getSubcommand: () => sub,
      getUser: () => ({ id: memberId, bot: false }),
    },
  };
}

test("délégués /rank : ajout, doublon, isolement par serveur, retrait, limite", () => {
  assert.equal(addRankDelegate(G, "301", OWNER), "added");
  assert.equal(addRankDelegate(G, "301", OWNER), "already");
  assert.equal(isRankDelegate(G, "301"), true);
  assert.equal(isRankDelegate(G2, "301"), false, "une délégation ne vaut que sur son serveur");
  assert.equal(removeRankDelegate(G, "301"), true);
  assert.equal(isRankDelegate(G, "301"), false);
  for (let i = 0; i < MAX_RANK_DELEGATES; i += 1) assert.equal(addRankDelegate(G2, `40${i}`, OWNER), "added");
  assert.equal(addRankDelegate(G2, "499", OWNER), "full");
  assert.equal(listRankDelegates(G2).length, MAX_RANK_DELEGATES);
});

test("/rankacces : OWNER configuré seulement", () => {
  const denied = rankAccessReply(interaction("999", "donner", "302"));
  assert.match(denied.content, /Seul l'OWNER/);
  assert.equal(isRankDelegate(G, "302"), false);
  assert.match(rankAccessReply(interaction(OWNER, "donner", "302")).content, /peut maintenant utiliser \/rank/);
  assert.equal(isRankDelegate(G, "302"), true);
  assert.match(rankAccessReply(interaction(OWNER, "liste")).content, /<@302>/);
  assert.match(rankAccessReply(interaction(OWNER, "retirer", "302")).content, /ne peut plus/);
  assert.equal(isRankDelegate(G, "302"), false);
});

test("mode /rank : le SYS+ donne son propre rôle perso ; sinon droit complet ou refus", () => {
  assert.equal(rankMode({ full: false, sysPlus: true, ownsRole: true }), "personal");
  assert.equal(rankMode({ full: true, sysPlus: true, ownsRole: true }), "personal");
  assert.equal(rankMode({ full: false, sysPlus: true, ownsRole: false }), null, "SYS+ : pas le rôle perso d'un autre");
  assert.equal(rankMode({ full: false, sysPlus: false, ownsRole: true }), null, "rôle perso mais plus SYS+");
  assert.equal(rankMode({ full: true, sysPlus: false, ownsRole: false }), "full");
});

test("garde : rôle à permissions donnable par le palier 0 %, jamais un rôle d'accès ou de palier", async () => {
  const T0 = "500000000000000001";
  const T10 = "500000000000000010";
  setRoleTiersForTests(G, [[T0, 0], [T10, 10]]);
  const guild = { id: G };
  const adminRole = { id: "600", managed: false, permissions: String(ADMIN) };
  const tierRole = { id: T10, managed: false, permissions: "0" };
  const tier0Role = { id: T0, managed: false, permissions: "0" };
  assert.match(await roleGrantRefusal(guild, adminRole, { actorId: "700", actorRoleIds: [] }), /permissions sensibles/);
  assert.equal(await roleGrantRefusal(guild, adminRole, { actorId: "700", actorRoleIds: [T0] }), null);
  assert.match(await roleGrantRefusal(guild, adminRole, { actorId: "700", actorRoleIds: [T0], automatic: true }), /permissions sensibles/, "jamais en automatique");
  assert.match(await roleGrantRefusal(guild, tierRole, { actorId: "700", actorRoleIds: [T0] }), /palier 10/);
  assert.match(await roleGrantRefusal(guild, tier0Role, { actorId: "700", actorRoleIds: [T0] }), /palier 0/, "le palier 0 % ne se clone pas");
  assert.match(await roleGrantRefusal(guild, adminRole, { actorId: "700", actorRoleIds: [T10] }), /permissions sensibles/);
  assert.match(await roleGrantRefusal(guild, { id: "800", managed: false, permissions: "0" }, { actorId: "700", actorRoleIds: [T0], settings: { sysPlus: { roleId: "800" } } }), /SYS\+/);
  forgetTierCache(G);
});

test("source : /rank passe par le mode et la garde avec les rôles actuels de l'acteur", () => {
  const src = readFileSync(new URL("./role-commands.js", import.meta.url), "utf8");
  assert.match(src, /actorRoleIds: roleIdsOf\(freshActor\)/);
  assert.match(src, /if \(mode === "personal"\) return applyPersonalRole/);
  assert.match(src, /grantTo as grantPersonalRole/, "limite d'amis et garde du panneau rôle perso");
});
