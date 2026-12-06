import assert from "node:assert/strict";
import test from "node:test";
import { GuildBanManager, GuildChannelManager, GuildMemberManager, GuildMemberRoleManager, PermissionFlagsBits, PermissionOverwriteManager } from "discord.js";
import { HIERARCHY_UNREADABLE_MESSAGE, OwnerShieldError, harmfulMemberEdit, installOwnerShield, overwritesHarmOwner, runAsActor } from "./owner-shield.js";

const OWNER = "100000000000000001";
process.env.PND_OWNER_DISCORD_ID = OWNER;
const blocked = [];
installOwnerShield({ report: (action) => blocked.push(action) });

const client = { users: { resolveId: (u) => (typeof u === "string" ? u : u?.id) } };
const fake = (Proto, extra = {}) => { const o = Object.create(Proto.prototype); for (const [k, v] of Object.entries({ client, ...extra })) Object.defineProperty(o, k, { value: v }); return o; };
const members = () => fake(GuildMemberManager, { cache: new Map([[OWNER, { roles: { cache: new Map([["r1", {}], ["r2", {}]]) } }]]) });

// A call that passes the shield reaches the real discord.js code, which fails on the fake: not a shield error.
async function passes(fn) {
  try { await fn(); } catch (error) { assert.ok(!(error instanceof OwnerShieldError), `bloqué à tort : ${error.message}`); }
}
const refuses = (fn) => assert.rejects(fn, OwnerShieldError);

test("harmful changes to the OWNER are refused before reaching Discord", async () => {
  await refuses(() => members().edit(OWNER, { nick: "x" }));
  await refuses(() => members().edit(OWNER, { communicationDisabledUntil: Date.now() + 60_000 }));
  await refuses(() => members().edit(OWNER, { mute: true }));
  await refuses(() => members().edit(OWNER, { channel: null }));
  await refuses(() => members().edit(OWNER, { roles: ["r1"] }));
  await refuses(() => members().kick(OWNER));
  await refuses(() => fake(GuildBanManager).create(OWNER, {}));
  await refuses(() => fake(GuildMemberRoleManager, { member: { id: OWNER } }).remove("r1"));
  await refuses(() => fake(PermissionOverwriteManager, { channel: {} }).upsert(OWNER, { Connect: false }, { type: 1 }));
  await refuses(() => fake(GuildChannelManager).create({ name: "pv", permissionOverwrites: [{ id: OWNER, deny: [PermissionFlagsBits.Connect] }] }));
  await refuses(() => fake(GuildChannelManager).edit("1", { permissionOverwrites: [{ id: OWNER, deny: [PermissionFlagsBits.ViewChannel] }] }));
  const ownerGuild = {
    id: "900000000000000000",
    members: {
      cache: new Map([[OWNER, { id: OWNER, roles: { cache: new Map([["owner-staff", {}]]) } }]]),
      fetch: async ({ user }) => {
        const member = ownerGuild.members.cache.get(user);
        if (member) return member;
        const error = new Error("Unknown Member");
        error.code = 10007;
        throw error;
      },
    },
  };
  await refuses(() => fake(PermissionOverwriteManager, { channel: { guild: ownerGuild } }).upsert("owner-staff", { Connect: false }, { type: 0 }));
  await refuses(() => fake(GuildChannelManager, { guild: ownerGuild }).create({
    name: "private",
    permissionOverwrites: [{ id: "owner-staff", type: 0, deny: [PermissionFlagsBits.ViewChannel] }],
  }));
  assert.ok(blocked.length >= 13);
});

test("harmless changes and other members are not affected", async () => {
  await passes(() => members().edit(OWNER, { roles: ["r1", "r2", "r3"] }));
  await passes(() => members().edit(OWNER, { communicationDisabledUntil: null, mute: false }));
  await passes(() => fake(PermissionOverwriteManager, { channel: {} }).upsert(OWNER, { Connect: true }, { type: 1 }));
  await passes(() => members().kick("200000000000000002"));
  await passes(() => fake(GuildBanManager).create("200000000000000002", {}));
});

test("the OWNER's own commands are never blocked", async () => {
  await runAsActor(OWNER, async () => {
    await passes(() => members().edit(OWNER, { nick: "moi" }));
    await passes(() => fake(GuildMemberRoleManager, { member: { id: OWNER } }).remove("r1"));
  });
  await runAsActor("300000000000000003", () => refuses(() => members().edit(OWNER, { nick: "x" })));
});

test("pure helpers", () => {
  assert.deepEqual(harmfulMemberEdit({ roles: ["a"] }, new Set(["a"])), []);
  assert.deepEqual(harmfulMemberEdit({ roles: ["a"] }, new Set(["a", "b"])), ["retrait de rôle"]);
  assert.equal(overwritesHarmOwner([{ id: OWNER, allow: ["Connect"] }], OWNER), false);
  assert.equal(overwritesHarmOwner([{ id: OWNER, deny: ["Connect"] }], OWNER), true);
  assert.equal(overwritesHarmOwner([{ id: OWNER, deny: [] }], OWNER), false);
  assert.equal(overwritesHarmOwner([{ id: "staff", deny: ["Connect"] }], OWNER, ["staff"]), true);
  assert.equal(overwritesHarmOwner([{ id: "other", deny: ["Connect"] }], OWNER, ["staff"]), false);
});

test("between members: a harmful change needs a strictly higher role (any path)", async () => {
  const { rankAllows, RANK_SHIELD_MESSAGE } = await import("./owner-shield.js");
  const GUILD_OWNER = "900000000000000009";
  const positions = { "2": 10, "3": 20, "4": 10, "5": 5 };
  const memberCache = new Map(Object.entries(positions).map(([id, p]) => [id, { id, roles: { highest: { position: p } } }]));
  const guild = {
    ownerId: GUILD_OWNER,
    members: {
      cache: memberCache,
      fetch: async ({ user }) => {
        const member = memberCache.get(user);
        if (member) return member;
        const error = new Error("Unknown Member");
        error.code = 10007;
        throw error;
      },
    },
  };
  const mgr = (Proto, extra = {}) => fake(Proto, { guild, cache: guild.members.cache, ...extra });
  const rank = (fn) => assert.rejects(fn, (e) => e instanceof OwnerShieldError && e.message === RANK_SHIELD_MESSAGE);
  await runAsActor("2", async () => {
    await rank(() => mgr(GuildMemberManager).kick("3"));                       // higher
    await rank(() => mgr(GuildMemberManager).kick("4"));                       // same level
    await rank(() => mgr(GuildBanManager).create("3", {}));
    await rank(() => mgr(GuildMemberManager).edit("3", { communicationDisabledUntil: Date.now() + 1000 }));
    await rank(() => mgr(GuildMemberRoleManager, { member: { id: "3", guild } }).remove("r1"));
    await passes(() => mgr(GuildMemberManager).kick("5"));                     // lower: allowed
    await passes(() => mgr(GuildBanManager).create("404", {}));                // not on the server (ban by ID)
  });
  const unknownActorGuild = {
    ownerId: GUILD_OWNER,
    members: {
      cache: new Map(),
      fetch: async () => {
        const error = new Error("Unknown Member");
        error.code = 10007;
        throw error;
      },
    },
  };
  await runAsActor("404", () => assert.rejects(
    () => fake(GuildBanManager, { guild: unknownActorGuild }).create("405", {}),
    (error) => error instanceof OwnerShieldError && error.message === HIERARCHY_UNREADABLE_MESSAGE,
  ));
  await runAsActor(GUILD_OWNER, () => passes(() => mgr(GuildMemberManager).kick("3")));
  await runAsActor(OWNER, () => passes(() => mgr(GuildMemberManager).kick("3")));
  await passes(() => mgr(GuildMemberManager).kick("3"));                       // automatic protection, no member behind it
  assert.equal(rankAllows({ actorId: "2", targetId: "2", actorPosition: 1, targetPosition: 9 }), true);
  assert.equal(rankAllows({ actorId: "2", targetId: "404", actorPosition: 10, targetPosition: null }), false);
  assert.equal(rankAllows({ actorId: "2", targetId: "404", actorPosition: 10, targetPosition: null, allowMissingTarget: true }), true);
  assert.equal(rankAllows({ actorId: "2", targetId: GUILD_OWNER, actorPosition: 99, targetPosition: 1, guildOwnerId: GUILD_OWNER }), false);

  const unavailableGuild = {
    ownerId: GUILD_OWNER,
    members: {
      cache: new Map(),
      fetch: async ({ user }) => {
        if (user === "2") return { id: "2", roles: { highest: { position: 10 } } };
        throw new Error("Discord API unavailable");
      },
    },
  };
  await runAsActor("2", () => assert.rejects(
    () => fake(GuildMemberManager, { guild: unavailableGuild }).kick("3"),
    (error) => error instanceof OwnerShieldError && error.message === HIERARCHY_UNREADABLE_MESSAGE,
  ));
});

test("paliers (décision 123) : palier égal ou plus fort intouchable, même placé plus bas ; déplacer un supérieur refusé", async () => {
  const { tierAllows, TIER_SHIELD_MESSAGE, RANK_SHIELD_MESSAGE } = await import("./owner-shield.js");
  const { setRoleTiersForTests, forgetTierCache } = await import("./shared/tiers.js");
  assert.equal(tierAllows(5, 10), true);
  assert.equal(tierAllows(10, 10), false, "même palier : intouchable");
  assert.equal(tierAllows(10, 5), false);
  assert.equal(tierAllows(null, 50), false, "sans palier : aucun membre à palier");
  assert.equal(tierAllows(50, null), true);
  assert.equal(tierAllows(null, null), true);

  const G = "910000000000000001";
  setRoleTiersForTests(G, [["t1", 1], ["t10", 10], ["t50", 50]]);
  // Positions Discord favorables à l'acteur « 50 % » (20) face au « 10 % » (5) : le palier l'emporte.
  const data = {
    "50": { position: 20, roles: ["t50"] },
    "10": { position: 5, roles: ["t10"] },
    "10b": { position: 4, roles: ["t10"] },
    "free": { position: 3, roles: [] },
    "high": { position: 30, roles: [] },
  };
  const cache = new Map(Object.entries(data).map(([id, d]) => [id, { id, roles: { highest: { position: d.position }, cache: new Map(d.roles.map((r) => [r, {}])) } }]));
  const guild = { id: G, ownerId: "999", members: { cache, fetch: async ({ user }) => cache.get(user) } };
  const mgr = (Proto, extra = {}) => fake(Proto, { guild, cache, ...extra });
  const tierRefused = (fn) => assert.rejects(fn, (e) => e instanceof OwnerShieldError && e.message === TIER_SHIELD_MESSAGE);
  await runAsActor("50", async () => {
    await tierRefused(() => mgr(GuildMemberManager).kick("10"));
    await tierRefused(() => mgr(GuildMemberManager).edit("10", { mute: true }));
    await tierRefused(() => mgr(GuildMemberManager).edit("10", { channel: "123" }));
    await passes(() => mgr(GuildMemberManager).edit("free", { channel: "123" }));
    await assert.rejects(() => mgr(GuildMemberManager).edit("high", { channel: "123" }), (e) => e.message === RANK_SHIELD_MESSAGE, "déplacer un rôle plus haut : refusé");
  });
  await runAsActor("10", async () => {
    await tierRefused(() => mgr(GuildMemberManager).kick("10b"));
    await passes(() => mgr(GuildMemberManager).kick("free"));
    await passes(() => mgr(GuildMemberManager).edit("10", { channel: "123" }), "se déplacer soi-même reste libre");
  });
  forgetTierCache(G);
});
