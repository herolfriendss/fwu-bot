// LOGS V2 : bot installateur (décision 113).
import test from "node:test";
import assert from "node:assert/strict";
import { ChannelType, PermissionFlagsBits } from "discord.js";
import { LEGACY_LOGS_DEFAULTS } from "./logs-config.js";
import { formatInstallerReport, inviteLink, runLogsInstaller, WRITER_PERMISSIONS } from "./logs-installer.js";

const HUB = LEGACY_LOGS_DEFAULTS.hubGuildId;
const INSTALLER = "900000000000000001";
const WRITER = "900000000000000002";
const OTHER = "900000000000000003";

const finder = (map) => Object.assign(map, { find: (fn) => [...map.values()].find(fn) });
const flag = (bit) => BigInt(typeof bit === "string" ? PermissionFlagsBits[bit] : bit);
const perms = (...bits) => ({ has: (bit) => bits.includes(PermissionFlagsBits.Administrator) || bits.some((b) => (BigInt(b) & flag(bit)) === flag(bit)) });

const PRIME = "900000000000000004";

function world({ installerAdmin = true, writerPresent = true, inHub = true, writerCanWrite = true, managedRoles = [], legacyCategory = null } = {}) {
  let next = 1000;
  const calls = [];
  const roles = finder(new Map());
  const everyone = { id: HUB, name: "@everyone" };
  roles.set(HUB, everyone);
  const channels = finder(new Map());
  const me = { id: INSTALLER, permissions: perms(...(installerAdmin ? [PermissionFlagsBits.Administrator] : [PermissionFlagsBits.ManageChannels])) };
  const writer = { id: WRITER, user: { username: "suckme", bot: true }, permissions: perms(WRITER_PERMISSIONS.bits) };
  const prime = { id: PRIME, user: { username: "prime", bot: true }, permissions: perms(WRITER_PERMISSIONS.bits) };
  for (const botId of managedRoles) roles.set(`managed-${botId}`, { id: `managed-${botId}`, name: botId, managed: true, tags: { botId }, permissions: perms(WRITER_PERMISSIONS.bits) });
  roles.get = Map.prototype.get.bind(roles);
  const hub = {
    id: HUB,
    roles: { everyone, cache: roles, fetch: async () => roles, create: async (data) => { const r = { id: String(next++), name: data.name, permissions: perms() }; roles.set(r.id, r); calls.push(["role", data]); return r; } },
    channels: {
      cache: channels,
      fetch: async () => channels,
      create: async (data) => {
        const c = { id: String(next++), name: data.name, type: data.type, parentId: data.parent ?? null, permissionsLocked: true, data, isTextBased: () => data.type === ChannelType.GuildText, permissionsFor: () => perms(...(writerCanWrite ? [WRITER_PERMISSIONS.bits] : [])) };
        channels.set(c.id, c); calls.push(["channel", data]); return c;
      },
    },
    members: {
      me,
      fetchMe: async () => me,
      fetch: async ({ user }) => { if (user === WRITER && writerPresent) return writer; if (user === PRIME) return prime; if (user === OTHER) return { id: OTHER, permissions: perms(PermissionFlagsBits.Administrator) }; throw new Error("unknown"); },
    },
    fetchIntegrations: async () => new Map([["i1", { type: "discord", name: "Ancien bot", account: { id: OTHER } }], ["i2", { type: "discord", name: "suckme", account: { id: WRITER } }]]),
  };
  if (legacyCategory) {
    // Catégorie d'avant la décision 172 : accès direct (membre) du seul SUCK ME.
    const overwrites = [{ type: 0, id: HUB, allow: perms() }, { type: 1, id: WRITER, allow: perms(WRITER_PERMISSIONS.bits) }];
    const category = {
      id: "legacy", name: legacyCategory, type: ChannelType.GuildCategory, guild: hub, isTextBased: () => false,
      permissionOverwrites: { cache: { values: () => overwrites }, set: async (data) => { calls.push(["set", data]); } },
      permissionsFor: (target) => perms(...(target.id === HUB ? [] : [WRITER_PERMISSIONS.bits])),
    };
    channels.set(category.id, category);
  }
  const client = { user: { id: INSTALLER }, guilds: { fetch: async (id) => { if (inHub && id === HUB) return hub; throw new Error("unknown guild"); } } };
  return { client, hub, calls };
}

test("liens d'invitation : serveur imposé, permissions minimales pour le bot qui écrit", () => {
  const link = new URL(inviteLink(WRITER, HUB, WRITER_PERMISSIONS.bits));
  assert.equal(link.searchParams.get("guild_id"), HUB);
  assert.equal(link.searchParams.get("disable_guild_select"), "true");
  assert.equal(link.searchParams.get("permissions"), "84992");
  assert.equal(BigInt(link.searchParams.get("permissions")) & PermissionFlagsBits.Administrator, 0n);
  assert.throws(() => inviteLink("abc", HUB, 1), /invalide/);
});

test("installateur absent du serveur : bloquant + lien d'invitation, rien d'autre", async () => {
  const { client } = world({ inHub: false });
  const report = await runLogsInstaller({ client, hubId: HUB, writerId: WRITER, apply: true });
  assert.match(report.blocking[0], /pas dans le serveur de logs/);
  assert.match(report.invites.installer, /permissions=8&/);
  assert.match(formatInstallerReport(report), /Inviter l'installateur/);
});

test("aperçu : tout est listé, rien n'est créé ; le bot en trop est signalé", async () => {
  const { client, calls } = world();
  const report = await runLogsInstaller({ client, hubId: HUB, writerId: WRITER });
  assert.equal(calls.length, 0);
  assert.ok(report.sync.channelsCreated.includes("logs-sanctions"));
  assert.deepEqual(report.extraBots.map((b) => b.id), [OTHER]);
  assert.equal(report.extraBots[0].admin, true);
  const text = formatInstallerReport(report);
  assert.match(text, /aperçu/);
  assert.match(text, /Bot en trop : Ancien bot/);
});

test("sans Administrateur ou sans le bot qui écrit : --appliquer ne modifie rien", async () => {
  for (const options of [{ installerAdmin: false }, { writerPresent: false }]) {
    const { client, calls } = world(options);
    const report = await runLogsInstaller({ client, hubId: HUB, writerId: WRITER, apply: true });
    assert.equal(calls.length, 0, JSON.stringify(options));
    assert.ok(report.blocking.length);
    assert.match(report.warnings.join(" "), /Rien n'a été modifié/);
  }
  const { client } = world({ writerPresent: false });
  const report = await runLogsInstaller({ client, hubId: HUB, writerId: WRITER });
  assert.match(report.invites.writers[0].link, /permissions=84992/);
});

test("appliquer : catégories fermées à @everyone, écriture donnée au seul bot désigné, salons vérifiés", async () => {
  const { client, calls } = world();
  const report = await runLogsInstaller({ client, hubId: HUB, writerId: WRITER, apply: true });
  const categories = calls.filter(([kind, data]) => kind === "channel" && data.type === ChannelType.GuildCategory);
  assert.ok(categories.length > 0);
  for (const [, data] of categories) {
    const ids = data.permissionOverwrites.map((o) => o.id);
    assert.ok(ids.includes(WRITER), "le bot qui écrit a accès");
    assert.ok(!ids.includes(INSTALLER), "l'installateur ne se donne aucun accès propre");
    assert.ok(data.permissionOverwrites.some((o) => o.id === HUB && o.deny.includes(PermissionFlagsBits.ViewChannel)));
  }
  assert.ok(report.channels.ok > 0);
  assert.deepEqual(report.channels.failing, []);
  assert.equal(calls.filter(([kind]) => kind === "delete").length, 0);
});

test("permissions insuffisantes du bot qui écrit : salons listés à corriger", async () => {
  const { client } = world({ writerCanWrite: false });
  const report = await runLogsInstaller({ client, hubId: HUB, writerId: WRITER, apply: true });
  assert.ok(report.channels.failing.some((item) => item.reason === "permissions"));
  assert.match(formatInstallerReport(report), /permissions insuffisantes/);
});

test("décision 172 : PRIME et SUCK ME écrivent tous deux, par leur rôle géré, sans être signalés en trop", async () => {
  const { client, calls } = world({ managedRoles: [PRIME, WRITER] });
  const report = await runLogsInstaller({ client, hubId: HUB, writerIds: [PRIME, WRITER], apply: true });
  assert.deepEqual(report.blocking, []);
  assert.deepEqual(report.writers.map((w) => w.id), [PRIME, WRITER]);
  assert.deepEqual(report.extraBots.map((b) => b.id), [OTHER], "seul l'ancien bot est en trop");
  const categories = calls.filter(([kind, data]) => kind === "channel" && data.type === ChannelType.GuildCategory);
  assert.ok(categories.length > 0);
  for (const [, data] of categories) {
    const ids = data.permissionOverwrites.map((o) => o.id);
    assert.ok(ids.includes(`managed-${PRIME}`) && ids.includes(`managed-${WRITER}`), "les deux rôles gérés ont accès");
    assert.ok(!ids.includes(PRIME) && !ids.includes(WRITER) && !ids.includes(INSTALLER), "aucun accès direct de membre");
    for (const o of data.permissionOverwrites.filter((item) => item.id.startsWith("managed-"))) {
      assert.deepEqual(o.allow, [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory]);
    }
  }
  const text = formatInstallerReport(report);
  assert.match(text, /Bot qui écrit les journaux : prime/);
  assert.match(text, /Bot qui écrit les journaux : suckme/);
  assert.doesNotMatch(text, /Bot en trop : (prime|suckme)/);
});

test("décision 172 : l'ancien accès direct de SUCK ME est remplacé par les rôles gérés", async () => {
  const { client, calls } = world({ managedRoles: [PRIME, WRITER], legacyCategory: "MODERATION" });
  const report = await runLogsInstaller({ client, hubId: HUB, writerIds: [PRIME, WRITER], apply: true });
  assert.ok(report.sync.categoriesFixed.includes("MODERATION"));
  const [, data] = calls.find(([kind]) => kind === "set");
  const ids = data.map((o) => o.id);
  assert.ok(ids.includes(`managed-${PRIME}`) && ids.includes(`managed-${WRITER}`));
  assert.ok(!ids.includes(WRITER), "l'accès direct est retiré");
});

test("décision 172 : bot qui écrit sans rôle géré : bloquant et lien d'invitation, rien n'est modifié", async () => {
  const { client, calls } = world({ managedRoles: [WRITER] });
  const report = await runLogsInstaller({ client, hubId: HUB, writerIds: [PRIME, WRITER], apply: true });
  assert.match(report.blocking.join(" "), /prime n'a pas de rôle géré/);
  assert.equal(report.invites.writers[0].id, PRIME);
  assert.match(report.invites.writers[0].link, /permissions=84992/);
  assert.equal(calls.length, 0);
});

test("--ecrivain invalide : refus clair", async () => {
  const { client } = world();
  await assert.rejects(runLogsInstaller({ client, hubId: HUB, writerIds: [PRIME, "abc"] }), /--ecrivain/);
  await assert.rejects(runLogsInstaller({ client, hubId: HUB, writerIds: [undefined] }), /--ecrivain/);
});

test("décision 172 : /logs configurer qui répare une catégorie garde l'accès de PRIME par son rôle géré", async () => {
  const { syncLogsHub } = await import("./logs-hub-setup.js");
  const { LOG_WRITER_BITS } = await import("./logs-hub.js");
  const { hub, calls } = world({ managedRoles: [PRIME], legacyCategory: "MODERATION" });
  const category = hub.channels.cache.get("legacy");
  const current = [...category.permissionOverwrites.cache.values()];
  // Un membre humain ajouté à la main casse l'isolation : la catégorie doit être réparée.
  current.push({ type: 1, id: "123456789012345678", allow: { has: () => true } });
  current.push({ type: 0, id: `managed-${PRIME}`, allow: { bitfield: LOG_WRITER_BITS, has: () => true } });
  category.permissionOverwrites.cache.values = () => current;
  hub.members.me = { id: WRITER, permissions: perms(PermissionFlagsBits.ManageChannels | PermissionFlagsBits.ManageRoles) };
  const report = await syncLogsHub(hub, { apply: true });
  assert.ok(report.categoriesFixed.includes("MODERATION"));
  const [, data] = calls.find(([kind]) => kind === "set");
  const ids = data.map((o) => o.id);
  assert.ok(ids.includes(`managed-${PRIME}`), "PRIME garde l'écriture");
  assert.ok(ids.includes(WRITER), "SUCK ME, qui lance la commande, aussi");
  assert.ok(!ids.includes("123456789012345678"), "le membre ajouté à la main est retiré");
});
