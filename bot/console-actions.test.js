import test from "node:test";
import assert from "node:assert/strict";
import { acceptableActions, executeAction, runConsoleActions, verdict } from "./console-actions.js";

const OWNER = "111111111111111111";
const GUILD = "222222222222222222";
const OTHER = "333333333333333333";
const env = { PND_OWNER_DISCORD_ID: OWNER };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function fakeGuild({ members = {}, ownerId = "999999999999999999" } = {}) {
  const guild = { id: GUILD, ownerId, members: { fetch: async (arg) => { const uid = typeof arg === "object" ? arg.user : arg; if (!members[uid]) throw new Error("unknown"); return { id: uid, guild, user: { id: uid }, permissions: { has: () => members[uid].admin === true } }; } } };
  return guild;
}
const clientWith = (guild) => ({ guilds: { cache: new Map([[guild.id, guild]]) } });
function fakeGuard() {
  const calls = [];
  let locked = false;
  return {
    calls,
    isGuardAdmin: (m, e) => m.id === e.PND_OWNER_DISCORD_ID || m.permissions.has(),
    lockdownState: () => (locked ? { startedAt: 1 } : null),
    startLockdown: async () => { locked = true; calls.push("lock"); return 4; },
    liftLockdown: async () => { locked = false; calls.push("unlock"); return 4; },
    runRaidCommand: async ({ member, sub }) => { calls.push(sub); return member.id === OWNER ? { content: "🚨 Mode raid activé.\nseuils" } : { content: "⛔ Réservé aux administrateurs." }; },
    saveAntiNukeConfig: (g, patch) => calls.push(`nuke:${patch.enabled}`),
  };
}

test("only well-formed orders for this profile and a served guild are accepted, once", () => {
  const seen = new Set([id(9)]);
  const list = [
    { id: id(1), guildId: GUILD, action: "security.raid", params: { on: true }, requestedBy: OWNER },
    { id: id(2), guildId: GUILD, action: "admin.refresh", params: {}, requestedBy: OWNER }, // other profile
    { id: id(3), guildId: OTHER, action: "security.raid", params: {}, requestedBy: OWNER }, // guild not served
    { id: id(4), guildId: GUILD, action: "security.nuke-everything", params: {}, requestedBy: OWNER },
    { id: "nope", guildId: GUILD, action: "security.raid", params: {}, requestedBy: OWNER },
    { id: id(5), guildId: GUILD, action: "security.raid", params: {}, requestedBy: "abc" },
    { id: id(9), guildId: GUILD, action: "security.raid", params: {}, requestedBy: OWNER }, // already run
  ];
  assert.deepEqual(acceptableActions(list, { profile: "guard", guildIds: [GUILD], seen }).map((a) => a.id), [id(1)]);
});

test("the order runs as the author, with the author's Discord rights", async () => {
  const guard = fakeGuard();
  const guild = fakeGuild({ members: { [OWNER]: {}, "444444444444444444": { admin: false } } });
  const ok = await executeAction({ id: id(1), guildId: GUILD, action: "security.raid", params: { on: true }, requestedBy: OWNER }, { client: clientWith(guild), env, guard });
  assert.equal(ok.status, "done");
  const refused = await executeAction({ id: id(2), guildId: GUILD, action: "security.raid", params: { on: true }, requestedBy: "444444444444444444" }, { client: clientWith(guild), env, guard });
  assert.equal(refused.status, "refused");
  const absent = await executeAction({ id: id(3), guildId: GUILD, action: "security.lockdown", params: { on: true }, requestedBy: "555555555555555555" }, { client: clientWith(guild), env, guard });
  assert.equal(absent.status, "refused");
  const lockByNonAdmin = await executeAction({ id: id(4), guildId: GUILD, action: "security.lockdown", params: { on: true }, requestedBy: "444444444444444444" }, { client: clientWith(guild), env, guard });
  assert.equal(lockByNonAdmin.status, "refused");
  assert.ok(!guard.calls.includes("lock"));
});

test("lockdown on and off, anti-nuke reserved to OWNER and guild owner", async () => {
  const guard = fakeGuard();
  const admin = "444444444444444444";
  const guild = fakeGuild({ members: { [OWNER]: {}, [admin]: { admin: true } } });
  const deps = { client: clientWith(guild), env, guard };
  assert.equal((await executeAction({ id: id(1), guildId: GUILD, action: "security.lockdown", params: { on: true }, requestedBy: admin }, deps)).status, "done");
  assert.match((await executeAction({ id: id(2), guildId: GUILD, action: "security.lockdown", params: { on: true }, requestedBy: admin }, deps)).result, /déjà/);
  assert.equal((await executeAction({ id: id(3), guildId: GUILD, action: "security.lockdown", params: { on: false }, requestedBy: admin }, deps)).status, "done");
  assert.equal((await executeAction({ id: id(4), guildId: GUILD, action: "security.antinuke", params: { on: false }, requestedBy: admin }, deps)).status, "refused");
  assert.equal((await executeAction({ id: id(5), guildId: GUILD, action: "security.antinuke", params: { on: false }, requestedBy: OWNER }, deps)).status, "done");
  assert.deepEqual(guard.calls, ["lock", "unlock", "nuke:false"]);
});

test("guard replies are turned into done / refused / failed without mentions", () => {
  assert.deepEqual(verdict("⛔ Réservé à <@123456789012345678>.", "x"), { status: "refused", result: "Refusé : Réservé à ." });
  assert.equal(verdict("❌ Boom", "x").status, "failed");
  assert.deepEqual(verdict("✅ Mode raid coupé.\ndétails", "x"), { status: "done", result: "Mode raid coupé." });
});

test("a round fetches, runs once, reports results and keeps them if the site is down", async () => {
  const guard = fakeGuard();
  const guild = fakeGuild({ members: { [OWNER]: {} } });
  const posts = [];
  let second = true;
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    posts.push(body);
    if (body.want) return { ok: true, json: async () => ({ actions: [{ id: id(1), guildId: GUILD, action: "security.panic", params: {}, requestedBy: OWNER }] }) };
    return second ? { ok: false, status: 503 } : { ok: true, json: async () => ({}) };
  };
  const state = { pending: [], seen: new Set() };
  const base = { apiUrl: "https://site.test/", credential: "guard.x", profile: "guard", guildIds: [GUILD], state, fetchImpl, client: clientWith(guild), env, guard };
  assert.equal((await runConsoleActions(base)).executed, 1);
  assert.equal(state.pending.length, 1); // result kept for the next round
  second = false;
  assert.equal((await runConsoleActions(base)).executed, 0); // same order again: never run twice
  assert.equal(posts[2].results.length, 1); // pending result delivered on the next round
  assert.equal(guard.calls.filter((c) => c === "panic").length, 1);
});

test("member actions replay the Discord command as the author, on the row the reference points to", async () => {
  const target = "666666666666666666";
  const guild = fakeGuild({ members: { [OWNER]: {}, [target]: {} } });
  const seen = [];
  const memberTools = {
    candidates: async (kind) => (kind === "blr" ? [target] : []),
    resolve: (_g, kind, ref, ids) => (ref === "r".repeat(22) && kind === "blr" ? ids[0] ?? null : null),
    handlers: { blr: async (message) => { seen.push({ content: message.content, author: message.author.id, mention: message.mentions.members.first()?.id }); await message.reply({ content: `✅ <@${target}> n'est plus BLR.` }); return true; } },
    runAs: async (actorId, fn) => { seen.push({ actor: actorId }); return fn(); },
  };
  const deps = { client: clientWith(guild), env, memberTools };
  const ok = await executeAction({ id: id(1), guildId: GUILD, action: "member.blr-lift", params: { ref: "r".repeat(22), restore: true }, requestedBy: OWNER }, deps);
  assert.deepEqual(ok, { id: id(1), status: "done", result: "n'est plus BLR." });
  assert.deepEqual(seen, [{ actor: OWNER }, { content: `=blr lever <@${target}> oui`, author: OWNER, mention: target }]);
  const gone = await executeAction({ id: id(2), guildId: GUILD, action: "member.blr-lift", params: { ref: "x".repeat(22), restore: false }, requestedBy: OWNER }, deps);
  assert.equal(gone.status, "failed");
  assert.match(gone.result, /introuvable/);
  const refused = await executeAction({ id: id(3), guildId: GUILD, action: "member.blr-lift", params: { ref: "r".repeat(22), restore: false }, requestedBy: OWNER },
    { ...deps, memberTools: { ...memberTools, handlers: { blr: async (m) => { await m.reply("⛔ Seuls l'OWNER et les paliers 0 % et 1 % peuvent lever un BLR."); return true; } } } });
  assert.equal(refused.status, "refused");
});

test("guild moderation and roles go through hierarchy and roleGrant before any Discord change", async () => {
  const target = "555555555555555555";
  const above = "444444444444444444";
  const roleId = "666666666666666666";
  const guild = fakeGuild({ members: { [OWNER]: { admin: true } } });
  const calls = [];
  const powers = {
    hierarchy: async (_guild, actor, userId, opts) => {
      calls.push(["hierarchy", actor, userId, opts.path]);
      return userId === above ? "⛔ Tu ne peux agir que sur un membre dont le rôle le plus élevé est en dessous du tien." : null;
    },
    roleGrant: async (_guild, role, opts) => {
      calls.push(["grant", role.id, opts.removal === true, opts.targetId ?? null]);
      return role.id === "777777777777777777" ? "Ce rôle donne le palier 0 % : seul l'OWNER peut le donner." : null;
    },
    fetchRole: async (_guild, id) => ({ id }),
    roleIds: () => ["r1"],
    moderate: async () => { calls.push(["moderate"]); return { status: "done", result: "Membre expulsé." }; },
    setRole: async () => { calls.push(["setRole"]); return { status: "done", result: "Rôle ajouté." }; },
    deleteRole: async () => { calls.push(["deleteRole"]); return { status: "done", result: "Rôle supprimé." }; },
  };
  const deps = { client: clientWith(guild), env, powers };
  const kick = await executeAction({ id: id(30), guildId: GUILD, action: "guild.moderate", params: { userId: target, action: "kick" }, requestedBy: OWNER }, deps);
  assert.equal(kick.status, "done");
  const unban = await executeAction({ id: id(31), guildId: GUILD, action: "guild.moderate", params: { userId: above, action: "unban" }, requestedBy: OWNER }, deps);
  assert.equal(unban.status, "refused");
  assert.match(unban.result, /en dessous/);
  const granted = await executeAction({ id: id(32), guildId: GUILD, action: "guild.member-role", params: { userId: target, roleId, add: true }, requestedBy: OWNER }, deps);
  assert.equal(granted.status, "done");
  const blocked = await executeAction({ id: id(33), guildId: GUILD, action: "guild.delete-role", params: { roleId: "777777777777777777" }, requestedBy: OWNER }, deps);
  assert.equal(blocked.status, "refused");
  assert.match(blocked.result, /palier 0/);
  assert.deepEqual(calls.map((call) => call[0]), ["hierarchy", "moderate", "hierarchy", "grant", "hierarchy", "setRole", "grant"]);
  assert.equal(calls[1][0], "moderate");
  assert.equal(calls[2][3], "ban");
  const blind = await executeAction({ id: id(34), guildId: GUILD, action: "guild.moderate", params: { userId: target, action: "kick" }, requestedBy: OWNER }, { client: clientWith(guild), env });
  assert.equal(blind.status, "failed");
  assert.match(blind.result, /Contrôles indisponibles/);
});
