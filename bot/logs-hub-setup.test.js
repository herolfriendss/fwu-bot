import assert from "node:assert/strict";
import test from "node:test";
import { ChannelType, PermissionFlagsBits } from "discord.js";
import { expectedLogSpecs, formatHubReport, missingHubPermissions, syncLogsHub } from "./logs-hub-setup.js";

process.env.PND_OWNER_DISCORD_ID = "100000000000000001";

function finder(map) {
  return { find: (fn) => [...map.values()].find(fn), values: () => map.values(), get: (id) => map.get(id) };
}

function fakeHub({ perms = true, channels = [] } = {}) {
  let next = 1000;
  const roles = new Map();
  const chans = new Map(channels.map((c) => [c.id, c]));
  const calls = [];
  const everyone = { id: "300000000000000001", name: "@everyone" };
  roles.set(everyone.id, everyone);
  const hub = {
    id: "300000000000000001",
    calls,
    members: { me: { id: "900000000000000001", permissions: { has: () => perms } } },
    roles: {
      everyone,
      cache: finder(roles),
      create: async (data) => { const role = { id: String(next++), name: data.name, permissions: { has: () => false } }; roles.set(role.id, role); calls.push(["role", data]); return role; },
    },
    channels: {
      cache: finder(chans),
      create: async (data) => { const channel = { id: String(next++), name: data.name, type: data.type, parentId: data.parent ?? null, permissionsLocked: true, data }; chans.set(channel.id, channel); calls.push(["channel", data]); return channel; },
    },
  };
  return hub;
}

test("aperçu : tout est listé, rien n'est créé", async () => {
  const hub = fakeHub();
  const report = await syncLogsHub(hub, { apply: false });
  assert.equal(hub.calls.length, 0);
  const specs = expectedLogSpecs();
  assert.equal(report.channelsCreated.length, specs.length);
  assert.ok(report.channelsCreated.includes("logs-blacklist-wet"));
  assert.ok(report.rolesCreated.includes("Logs Owner"));
  assert.match(formatHubReport(report, { apply: false }), /appliquer:true/);
});

test("appliquer : rôles sans permission, catégories fermées à @everyone, salons rangés", async () => {
  const stray = { id: "500", name: "logs-ancien", type: ChannelType.GuildText, parentId: null, permissionsLocked: true };
  const misplaced = { id: "501", name: "logs-sanctions", type: ChannelType.GuildText, parentId: null, permissionsLocked: false, setParent: async (id, options) => { misplaced.parentId = id; misplaced.lockedWith = options; } };
  const hub = fakeHub({ channels: [stray, misplaced] });
  const report = await syncLogsHub(hub, { apply: true });
  const roleCalls = hub.calls.filter(([kind]) => kind === "role");
  assert.ok(roleCalls.length >= 6);
  for (const [, data] of roleCalls) assert.deepEqual(data.permissions, [], "un rôle de lecture n'a aucune permission");
  const categories = hub.calls.filter(([kind, data]) => kind === "channel" && data.type === ChannelType.GuildCategory).map(([, data]) => data);
  assert.ok(categories.some((data) => data.name === "MEMBRES") && categories.some((data) => data.name === "COMMUNAUTÉ"));
  for (const data of categories) {
    const everyone = data.permissionOverwrites.find((o) => o.id === hub.roles.everyone.id);
    assert.deepEqual(everyone.deny, [PermissionFlagsBits.ViewChannel]);
    assert.ok(data.permissionOverwrites.some((o) => o.id === hub.members.me.id && o.allow.includes(PermissionFlagsBits.SendMessages)));
  }
  const moderation = categories.find((data) => data.name === "MODERATION");
  const modRole = [...hub.roles.cache.values()].find((role) => role.name === "Logs Modération");
  assert.ok(moderation.permissionOverwrites.some((o) => o.id === modRole.id), "Logs Modération lit MODERATION");
  const economy = categories.find((data) => data.name === "ECONOMIE");
  assert.ok(!economy.permissionOverwrites.some((o) => o.id === modRole.id), "mais pas ECONOMIE");
  assert.ok(report.channelsMoved.includes("logs-sanctions"));
  assert.deepEqual(misplaced.lockedWith.lockPermissions, true);
  const created = hub.calls.filter(([kind, data]) => kind === "channel" && data.type === ChannelType.GuildText).map(([, data]) => data);
  assert.ok(created.every((data) => data.parent), "chaque salon est créé dans sa catégorie");
  assert.ok(!created.some((data) => data.name === "logs-sanctions"), "salon existant replacé, pas dupliqué");
  assert.deepEqual(report.strays, ["logs-ancien"], "ancien salon signalé, jamais supprimé");
});

test("sans « Gérer les salons » ni « Gérer les rôles » : refus clair, rien n'est fait", async () => {
  const hub = fakeHub({ perms: false });
  await assert.rejects(syncLogsHub(hub, { apply: true }), /Gérer les salons, Gérer les rôles/);
  assert.equal(hub.calls.length, 0);
  assert.deepEqual(missingHubPermissions(null), ["Gérer les salons", "Gérer les rôles"]);
});
