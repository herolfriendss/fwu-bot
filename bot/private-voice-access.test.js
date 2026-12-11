import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PermissionFlagsBits as P } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "pnd-private-voice-access-"));
process.env.HER_DB_PATH = join(directory, "economy.sqlite");
const { db } = await import("./database.js");
const pv = await import("./private-voice-access.js");

after(() => { db.close(); delete process.env.HER_DB_PATH; rmSync(directory, { recursive: true, force: true }); });

const GUILD = "100000";
const CHANNEL = "200000";
const OWNER = "300000";
const PND = "900000";
const env = { PND_OWNER_DISCORD_ID: PND };

const bits = (...flags) => ({ has: (flag) => flags.includes(flag) });
function overwrite({ allow = [], deny = [] } = {}) { return { allow: bits(...allow), deny: bits(...deny) }; }
function channel(overwrites = {}) {
  const cache = new Map(Object.entries(overwrites));
  const edits = [];
  return {
    id: CHANNEL, name: "Vocale test", guild: { id: GUILD, ownerId: "111111" },
    permissionOverwrites: { cache, edit: async (id, perms) => { edits.push([id, perms]); } },
    edits,
  };
}
function member(id, { roles = [], admin = false, bot = false } = {}) {
  const calls = { disconnect: 0 };
  return {
    id, user: { bot }, roles: { cache: new Map(roles.map((r) => [r, {}])) },
    permissions: bits(...(admin ? [P.Administrator] : [])),
    voice: { disconnect: async () => { calls.disconnect += 1; } }, calls,
  };
}
function register(mode = "attente") {
  db.prepare(`INSERT INTO voice_private_channels(guild_id,channel_id,owner_user_id,source,active,created_at,updated_at,mode)
    VALUES(?,?,?,'pv',1,1,1,?) ON CONFLICT(guild_id,channel_id) DO UPDATE SET active=1, mode=excluded.mode`).run(GUILD, CHANNEL, OWNER, mode);
  return pv.privateVoiceRow(GUILD, CHANNEL);
}

beforeEach(() => { db.prepare("DELETE FROM voice_private_cohosts").run(); db.prepare("DELETE FROM voice_private_channels").run(); pv.resetDetectionNotices(); });

test("new private voices default to the waiting-room mode", () => {
  db.prepare(`INSERT INTO voice_private_channels(guild_id,channel_id,owner_user_id,source,active,created_at,updated_at) VALUES(?,?,?,'pv',1,1,1)`).run(GUILD, CHANNEL, OWNER);
  assert.equal(pv.privateVoiceRow(GUILD, CHANNEL).mode, "attente");
});

test("only the PV owner, its co-hosts and the configured OWNER decide; guild staff do not", () => {
  const row = register();
  pv.addCohost({ row, actorId: OWNER, target: member("400000"), env });
  assert.equal(pv.canDecidePrivateVoice(OWNER, row, env), true);
  assert.equal(pv.canDecidePrivateVoice(PND, row, env), true);
  assert.equal(pv.canDecidePrivateVoice("400000", row, env), true);
  assert.equal(pv.canDecidePrivateVoice("111111", row, env), false, "guild owner is not a decider");
  assert.equal(pv.canDecidePrivateVoice("500000", row, env), false);
  assert.equal(pv.canConfigurePrivateVoice("400000", row, env), false, "a co-host cannot configure");
  assert.equal(pv.canConfigurePrivateVoice(PND, row, env), true);
});

test("co-hosts: owner-only, no bots, not the owner, at most MAX_COHOSTS", () => {
  const row = register();
  assert.throws(() => pv.addCohost({ row, actorId: "400000", target: member("410000"), env }), /propriétaire/);
  assert.throws(() => pv.addCohost({ row, actorId: OWNER, target: member("420000", { bot: true }), env }), /bot/);
  assert.throws(() => pv.addCohost({ row, actorId: OWNER, target: member(OWNER), env }), /déjà/);
  for (let i = 0; i < pv.MAX_COHOSTS; i += 1) pv.addCohost({ row, actorId: OWNER, target: member(`43000${i}`), env });
  pv.addCohost({ row, actorId: OWNER, target: member("430000"), env }); // already co-host: idempotent
  assert.throws(() => pv.addCohost({ row, actorId: OWNER, target: member("440000"), env }), /Limite/);
  assert.throws(() => pv.removeCohost({ row, actorId: "430000", targetId: "430001", env }), /propriétaire/);
  assert.equal(pv.removeCohost({ row, actorId: OWNER, targetId: "430001", env }), true);
  assert.equal(pv.removeCohost({ row, actorId: OWNER, targetId: "430001", env }), false);
  pv.clearCohosts(GUILD, CHANNEL);
  assert.equal(pv.listCohosts(GUILD, CHANNEL).length, 0);
});

test("authorization: individual deny wins (except native Administrator), @everyone never authorizes, role and member allows do", () => {
  const row = register("detection");
  const ch = channel({
    [GUILD]: overwrite({ allow: [P.Connect] }),
    "510000": overwrite({ allow: [P.Connect] }),
    "520000": overwrite({ deny: [P.Connect] }),
    "530000": overwrite({ allow: [P.Connect] }),
    [OWNER]: overwrite({ deny: [P.Connect] }),
  });
  assert.equal(pv.isAuthorizedInPrivateVoice({ channel: ch, member: member("500000"), row, env }), false, "@everyone allow is not access");
  assert.equal(pv.isAuthorizedInPrivateVoice({ channel: ch, member: member("510000"), row, env }), true);
  assert.equal(pv.isAuthorizedInPrivateVoice({ channel: ch, member: member("520000", { admin: true }), row, env }), true, "décision 170 : la permission Administrator passe avant un refus individuel");
  assert.equal(pv.isAuthorizedInPrivateVoice({ channel: ch, member: member("540000", { roles: ["530000"] }), row, env }), true);
  assert.equal(pv.isAuthorizedInPrivateVoice({ channel: ch, member: member("550000", { roles: [GUILD] }), row, env }), false);
  assert.equal(pv.isAuthorizedInPrivateVoice({ channel: ch, member: member("560000", { admin: true }), row, env }), true);
  assert.equal(pv.isAuthorizedInPrivateVoice({ channel: ch, member: member(PND), row, env }), true);
  pv.addCohost({ row, actorId: PND, target: member("570000"), env });
  assert.equal(pv.isAuthorizedInPrivateVoice({ channel: ch, member: member("570000"), row, env }), true);
});

test("authorization (§11 audit): an individual deny never disconnects the configured OWNER or the server owner", () => {
  const row = register("detection");
  const ch = channel({
    [PND]: overwrite({ deny: [P.Connect] }),
    "111111": overwrite({ deny: [P.Connect] }),
    "580000": overwrite({ deny: [P.Connect] }),
  });
  assert.equal(pv.isAuthorizedInPrivateVoice({ channel: ch, member: member(PND), row, env }), true, "OWNER bypass beats an individual deny");
  assert.equal(pv.isAuthorizedInPrivateVoice({ channel: ch, member: member("111111"), row, env }), true, "server owner is untouchable");
  assert.equal(pv.isAuthorizedInPrivateVoice({ channel: ch, member: member("580000", { bot: true }), row, env }), false, "a blocked bot stays blocked");
  assert.equal(pv.isAuthorizedInPrivateVoice({ channel: ch, member: member(PND), row, env: {} }), false, "without configured OWNER, the deny applies");
});

test("mode switch: owner or OWNER only, edits @everyone Connect only", async () => {
  const row = register();
  const ch = channel();
  await assert.rejects(pv.setPrivateVoiceMode({ channel: ch, row, mode: "detection", actorId: "400000", env }), /propriétaire/);
  await assert.rejects(pv.setPrivateVoiceMode({ channel: ch, row, mode: "public", actorId: OWNER, env }), /Mode inconnu/);
  assert.equal(await pv.setPrivateVoiceMode({ channel: ch, row, mode: "detection", actorId: OWNER, env }), true);
  assert.deepEqual(ch.edits, [[GUILD, { Connect: true }]]);
  assert.equal(pv.privateVoiceRow(GUILD, CHANNEL).mode, "detection");
  assert.equal(await pv.setPrivateVoiceMode({ channel: ch, row: pv.privateVoiceRow(GUILD, CHANNEL), mode: "detection", actorId: OWNER, env }), false);
  await pv.setPrivateVoiceMode({ channel: ch, row: pv.privateVoiceRow(GUILD, CHANNEL), mode: "attente", actorId: PND, env });
  assert.deepEqual(ch.edits[1], [GUILD, { Connect: false }]);
});

test("detection join: unauthorized member is disconnected and one request is sent per window", async () => {
  register("detection");
  const ch = channel({ [GUILD]: overwrite({ allow: [P.Connect] }) });
  const intruder = member("600000");
  const events = [];
  const requests = [];
  const opts = (now) => ({ env, now, record: (e) => events.push(e), requestAccess: (m, c) => { requests.push([m.id, c.id]); } });
  assert.equal(await pv.handlePrivateVoiceJoin({ channelId: null }, { channel: ch, channelId: CHANNEL, member: intruder }, opts(1_000)), true);
  assert.equal(intruder.calls.disconnect, 1);
  assert.deepEqual(requests, [["600000", CHANNEL]]);
  await pv.handlePrivateVoiceJoin({ channelId: null }, { channel: ch, channelId: CHANNEL, member: intruder }, opts(1_000 + 30_000));
  assert.equal(intruder.calls.disconnect, 2, "still disconnected every time");
  assert.equal(requests.length, 1, "no request spam inside the window");
  await pv.handlePrivateVoiceJoin({ channelId: null }, { channel: ch, channelId: CHANNEL, member: intruder }, opts(1_000 + pv.DETECTION_NOTICE_MS + 1));
  assert.equal(requests.length, 2);
  assert.deepEqual(events, Array(3).fill("private_voice_detection_disconnect"));
});

test("detection join: no action for authorized members, waiting mode, same-channel updates; failing request is contained", async () => {
  register("detection");
  const ch = channel({ [GUILD]: overwrite({ allow: [P.Connect] }), "610000": overwrite({ allow: [P.Connect] }) });
  const friend = member("610000");
  assert.equal(await pv.handlePrivateVoiceJoin({}, { channel: ch, channelId: CHANNEL, member: friend }, { env }), false);
  assert.equal(friend.calls.disconnect, 0);
  const muted = member("620000");
  assert.equal(await pv.handlePrivateVoiceJoin({ channelId: CHANNEL }, { channel: ch, channelId: CHANNEL, member: muted }, { env }), false);
  const failing = member("630000");
  assert.equal(await pv.handlePrivateVoiceJoin({}, { channel: ch, channelId: CHANNEL, member: failing }, { env, requestAccess: () => { throw new Error("boom"); } }), true);
  register("attente");
  const other = member("640000");
  assert.equal(await pv.handlePrivateVoiceJoin({}, { channel: ch, channelId: CHANNEL, member: other }, { env }), false);
  assert.equal(other.calls.disconnect, 0);
});

test("décision 170 : en détection, un administrateur Discord visé par un refus reste et c'est journalisé ; non-admin et rôle ADMIN+ sont sortis (palier 0 : décision 171)", async () => {
  register("detection");
  const ADMIN_PLUS_ROLE = "650001";
  const TIER0_ROLE = "650002";
  const ch = channel({
    [GUILD]: overwrite({ allow: [P.Connect] }),
    "660000": overwrite({ deny: [P.Connect] }), // administrateur Discord bloqué à la main
    "660001": overwrite({ deny: [P.Connect] }), // non-administrateur bloqué
    "660002": overwrite({ deny: [P.Connect] }), // rôle ADMIN+ (FWU) sans permission native
    "660003": overwrite({ deny: [P.Connect] }), // rôle nommé comme un palier, sans association palier 0 réelle
  });
  const events = [];
  const audits = [];
  const opts = { env, now: 1_000, record: (e) => events.push(e), audit: (guild, title, description) => audits.push([guild.id, title, description]), requestAccess: () => {}, isTier0: async () => false };
  const admin = member("660000", { admin: true });
  assert.equal(await pv.handlePrivateVoiceJoin({}, { channel: ch, channelId: CHANNEL, member: admin }, opts), false);
  assert.equal(admin.calls.disconnect, 0, "Administrator natif : jamais déconnecté par la détection");
  assert.deepEqual(events, ["private_voice_detection_admin_exempt"]);
  assert.equal(audits.length, 1);
  assert.match(audits[0][2], /<@660000>/);
  assert.doesNotMatch(audits[0][1] + audits[0][2], /FWU/);

  const plain = member("660001");
  const adminPlus = member("660002", { roles: [ADMIN_PLUS_ROLE] });
  const tier0 = member("660003", { roles: [TIER0_ROLE] });
  for (const m of [plain, adminPlus, tier0]) {
    assert.equal(await pv.handlePrivateVoiceJoin({}, { channel: ch, channelId: CHANNEL, member: m }, opts), true);
    assert.equal(m.calls.disconnect, 1, `${m.id} : aucune exemption sans la permission native`);
  }
  assert.equal(audits.length, 1, "seule l'exemption est journalisée comme telle");

  // Un administrateur sans refus individuel entre sans bruit (pas de journal à chaque arrivée).
  const quietAdmin = member("660004", { admin: true });
  assert.equal(await pv.handlePrivateVoiceJoin({}, { channel: ch, channelId: CHANNEL, member: quietAdmin }, opts), false);
  assert.equal(audits.length, 1);
  // L'exemption n'accorde aucun droit de décision sur la vocale.
  assert.equal(pv.canDecidePrivateVoice("660000", pv.privateVoiceRow(GUILD, CHANNEL), env), false);
  assert.deepEqual(ch.edits, [], "aucune permission Discord modifiée");
});

test("décision 171 : en détection, un palier 0 non autorisé n'est pas déconnecté, sans droit ni permission en plus ; journalisé seulement quand cela change le résultat", async () => {
  pv.resetDetectionNotices();
  register("detection");
  const TIER0_ROLE = "670009";
  const ch = channel({ [GUILD]: overwrite({ allow: [P.Connect] }), "670001": overwrite({ deny: [P.Connect] }) });
  const events = [];
  const audits = [];
  const requests = [];
  const tier0Ids = new Set(["670000", "670001", "670003"]);
  const opts = {
    env, now: 5_000, record: (e) => events.push(e), requestAccess: (m) => requests.push(m.id),
    audit: (guild, title, description) => audits.push(title + description),
    isTier0: async (m) => tier0Ids.has(m.id),
  };
  const t0 = member("670000", { roles: [TIER0_ROLE] });
  assert.equal(await pv.handlePrivateVoiceJoin({}, { channel: ch, channelId: CHANNEL, member: t0 }, opts), false);
  assert.equal(t0.calls.disconnect, 0, "palier 0 : jamais déconnecté par la détection");
  const blockedT0 = member("670001", { roles: [TIER0_ROLE] });
  assert.equal(await pv.handlePrivateVoiceJoin({}, { channel: ch, channelId: CHANNEL, member: blockedT0 }, opts), false);
  assert.equal(blockedT0.calls.disconnect, 0, "même visé par un refus individuel");
  assert.deepEqual(events, ["private_voice_detection_tier0_exempt", "private_voice_detection_tier0_exempt"]);
  assert.equal(audits.length, 2);
  assert.doesNotMatch(audits.join(""), /FWU/);
  assert.deepEqual(requests, [], "aucune demande d'accès envoyée pour le palier 0");
  // Aucun accès ni droit accordé : il reste non autorisé et ne décide pas.
  const row = pv.privateVoiceRow(GUILD, CHANNEL);
  assert.equal(pv.isAuthorizedInPrivateVoice({ channel: ch, member: t0, row, env }), false);
  assert.equal(pv.canDecidePrivateVoice("670000", row, env), false);
  assert.deepEqual(ch.edits, [], "aucune permission Discord modifiée");

  // Membre ordinaire : déconnecté comme avant.
  const plain = member("670002");
  assert.equal(await pv.handlePrivateVoiceJoin({}, { channel: ch, channelId: CHANNEL, member: plain }, opts), true);
  assert.equal(plain.calls.disconnect, 1);
  // Palier 0 déjà autorisé (propriétaire de la vocale) : rien à journaliser, le résultat ne change pas.
  const ownerT0 = member(OWNER, { roles: [TIER0_ROLE] });
  const before = audits.length;
  assert.equal(await pv.handlePrivateVoiceJoin({}, { channel: ch, channelId: CHANNEL, member: ownerT0 }, { ...opts, isTier0: async () => true }), false);
  assert.equal(ownerT0.calls.disconnect, 0);
  assert.equal(audits.length, before, "palier 0 déjà autorisé : aucun journal");
  // Erreur de lecture du palier : comportement normal (déconnexion), pas d'exemption.
  const unreadable = member("670004");
  const out = await pv.handlePrivateVoiceJoin({}, { channel: ch, channelId: CHANNEL, member: unreadable }, { ...opts, isTier0: async () => { throw new Error("db"); } });
  assert.equal(out, true);
  assert.equal(unreadable.calls.disconnect, 1);
});
