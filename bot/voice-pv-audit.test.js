// Audit §11 (décision 167) : bouton « Bloquer » des demandes /pv, retraits d'accès individuels,
// fiche de demande. Objets Discord simulés : aucun jeton, aucune connexion réelle.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ChannelType, PermissionFlagsBits as P } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "pnd-voice-pv-audit-"));
process.env.HER_DB_PATH = join(directory, "economy.sqlite");
const PND = "900000000000000001";
const previousOwner = process.env.PND_OWNER_DISCORD_ID;
process.env.PND_OWNER_DISCORD_ID = PND;
const { db } = await import("./database.js");
const requests = await import("./voice-access-requests.js");
const { voiceTargetRefusal } = await import("./voice-commands.js");
const { readFileSync } = await import("node:fs");

after(() => {
  db.close();
  delete process.env.HER_DB_PATH;
  if (previousOwner === undefined) delete process.env.PND_OWNER_DISCORD_ID;
  else process.env.PND_OWNER_DISCORD_ID = previousOwner;
  rmSync(directory, { recursive: true, force: true });
});

const GUILD = "100000000000000001";
const CHANNEL = "200000000000000001";
const REQUEST_CHANNEL = "200000000000000002";
const VOICE_OWNER = "300000000000000001";
const GUILD_OWNER = "300000000000000009";
const BOT = "800000000000000001";
const MESSAGE = "700000000000000001";

const bits = (...flags) => ({ has: (flag) => flags.includes(flag) });

function makeMember(id, position, { admin = false } = {}) {
  return { id, user: { id, bot: id === BOT }, roles: { highest: { position }, cache: new Map() }, permissions: bits(...(admin ? [P.Administrator] : [])) };
}

function makeGuild(members, { unreadable = new Set() } = {}) {
  const edits = [];
  const channel = {
    id: CHANNEL, type: ChannelType.GuildVoice, name: "Vocale test",
    permissionsFor: () => bits(P.ManageRoles, P.MoveMembers, P.Connect),
    permissionOverwrites: { cache: new Map(), edit: async (target, perms) => { edits.push([target.id ?? target, perms]); } },
  };
  const guild = {
    id: GUILD, ownerId: GUILD_OWNER,
    channels: { fetch: async (id) => (id === CHANNEL ? channel : null) },
    members: {
      fetch: async (query) => {
        const id = typeof query === "string" ? query : query.user;
        if (unreadable.has(id)) throw Object.assign(new Error("rate limited"), { code: 0 });
        const member = members.get(id);
        if (!member) throw Object.assign(new Error("Unknown Member"), { code: 10007 });
        return member;
      },
      fetchMe: async () => members.get(BOT),
    },
  };
  channel.guild = guild;
  return { guild, channel, edits };
}

function insertRequest(requesterId, requestId = `req${requesterId.slice(-6)}`) {
  db.prepare(`INSERT INTO voice_private_channels(guild_id,channel_id,owner_user_id,source,active,created_at,updated_at,mode)
    VALUES(?,?,?,'pv',1,1,1,'attente') ON CONFLICT(guild_id,channel_id) DO UPDATE SET active=1`).run(GUILD, CHANNEL, VOICE_OWNER);
  db.prepare(`INSERT INTO voice_access_requests(request_id,guild_id,channel_id,requester_id,owner_user_id,status,request_channel_id,message_id,created_at,expires_at)
    VALUES(?,?,?,?,?,'pending',?,?,?,?)`).run(requestId, GUILD, CHANNEL, requesterId, VOICE_OWNER, REQUEST_CHANNEL, MESSAGE, Date.now(), Date.now() + 600_000);
  return requestId;
}

function makeInteraction(guild, actorId, requestId, action) {
  const replies = [];
  return {
    replies,
    isButton: () => true,
    customId: `vreq:${requestId}:${action}`,
    guild,
    channelId: REQUEST_CHANNEL,
    message: { id: MESSAGE, edit: async () => {} },
    user: { id: actorId },
    client: { user: { id: BOT }, channels: { fetch: async () => null }, guilds: { cache: new Map() } },
    reply: async (payload) => { replies.push(payload); },
  };
}

const status = (requestId) => db.prepare("SELECT status FROM voice_access_requests WHERE request_id=?").get(requestId)?.status;

beforeEach(() => {
  for (const table of ["voice_access_requests", "voice_access_blocks", "voice_private_cohosts", "voice_private_channels"]) db.prepare(`DELETE FROM ${table}`).run();
});

test("Bloquer: lower member gets Connect denied only, never ViewChannel (a hidden voice stays hidden)", async () => {
  const requester = "400000000000000001";
  const members = new Map([[BOT, makeMember(BOT, 100)], [VOICE_OWNER, makeMember(VOICE_OWNER, 20)], [requester, makeMember(requester, 5)]]);
  const { guild, edits } = makeGuild(members);
  const requestId = insertRequest(requester);
  const interaction = makeInteraction(guild, VOICE_OWNER, requestId, "block");
  assert.equal(await requests.handleVoiceAccessRequestInteraction(interaction), true);
  assert.deepEqual(edits, [[requester, { Connect: false }]]);
  assert.equal(status(requestId), "blocked");
  assert.ok(db.prepare("SELECT 1 FROM voice_access_blocks WHERE guild_id=? AND channel_id=? AND user_id=?").get(GUILD, CHANNEL, requester));
  assert.match(interaction.replies[0].content, /bloqué/);
});

test("Bloquer: the configured OWNER is never blocked, even by the voice owner; the request stays pending", async () => {
  const members = new Map([[BOT, makeMember(BOT, 100)], [VOICE_OWNER, makeMember(VOICE_OWNER, 50)], [PND, makeMember(PND, 1)]]);
  const { guild, edits } = makeGuild(members);
  const requestId = insertRequest(PND);
  const interaction = makeInteraction(guild, VOICE_OWNER, requestId, "block");
  await requests.handleVoiceAccessRequestInteraction(interaction);
  assert.deepEqual(edits, []);
  assert.equal(status(requestId), "pending");
  assert.match(interaction.replies[0].content, /OWNER/);
  assert.equal(interaction.replies[0].ephemeral, true);
});

test("Bloquer: a voice owner or co-host cannot block a hierarchically superior member", async () => {
  const superior = "400000000000000002";
  const cohost = "400000000000000003";
  const members = new Map([[BOT, makeMember(BOT, 100)], [VOICE_OWNER, makeMember(VOICE_OWNER, 10)], [cohost, makeMember(cohost, 10)], [superior, makeMember(superior, 40)]]);
  const { guild, edits } = makeGuild(members);
  const requestId = insertRequest(superior);
  db.prepare("INSERT INTO voice_private_cohosts(guild_id,channel_id,user_id,added_by,created_at) VALUES(?,?,?,?,?)").run(GUILD, CHANNEL, cohost, VOICE_OWNER, Date.now());
  for (const actor of [VOICE_OWNER, cohost]) {
    const interaction = makeInteraction(guild, actor, requestId, "block");
    await requests.handleVoiceAccessRequestInteraction(interaction);
    assert.match(interaction.replies[0].content, /en dessous du tien/);
  }
  assert.deepEqual(edits, []);
  assert.equal(status(requestId), "pending");
  // Refuser reste possible : il ne modifie aucune permission.
  const reject = makeInteraction(guild, VOICE_OWNER, requestId, "reject");
  await requests.handleVoiceAccessRequestInteraction(reject);
  assert.equal(status(requestId), "rejected");
  assert.deepEqual(edits, []);
});

test("Bloquer: unreadable hierarchy fails closed; the configured OWNER may block anyone but the server owner", async () => {
  const target = "400000000000000004";
  const members = new Map([[BOT, makeMember(BOT, 100)], [VOICE_OWNER, makeMember(VOICE_OWNER, 50)], [PND, makeMember(PND, 1)], [target, makeMember(target, 90)]]);
  const unreadable = makeGuild(members, { unreadable: new Set([target]) });
  let requestId = insertRequest(target);
  // Le demandeur est relu pour la demande elle-même : illisible ⇒ annulée sans modification.
  const first = makeInteraction(unreadable.guild, VOICE_OWNER, requestId, "block");
  await requests.handleVoiceAccessRequestInteraction(first);
  assert.deepEqual(unreadable.edits, []);
  assert.notEqual(status(requestId), "blocked");

  db.prepare("DELETE FROM voice_access_requests").run();
  const readable = makeGuild(members);
  requestId = insertRequest(target);
  const byOwner = makeInteraction(readable.guild, PND, requestId, "block");
  await requests.handleVoiceAccessRequestInteraction(byOwner);
  assert.deepEqual(readable.edits, [[target, { Connect: false }]], "the OWNER bypasses the rank rule");
  assert.equal(status(requestId), "blocked");
});

test("Bloquer: only the voice owner, co-hosts and the configured OWNER decide (guild Administrator refused)", async () => {
  const requester = "400000000000000005";
  const admin = "400000000000000006";
  const members = new Map([[BOT, makeMember(BOT, 100)], [VOICE_OWNER, makeMember(VOICE_OWNER, 20)], [requester, makeMember(requester, 5)], [admin, makeMember(admin, 99, { admin: true })]]);
  const { guild, edits } = makeGuild(members);
  const requestId = insertRequest(requester);
  const interaction = makeInteraction(guild, admin, requestId, "block");
  await requests.handleVoiceAccessRequestInteraction(interaction);
  assert.match(interaction.replies[0].content, /Seuls le propriétaire/);
  assert.deepEqual(edits, []);
  assert.equal(status(requestId), "pending");
});

test("voiceTargetRefusal: OWNER untouchable, no superior, absent member cleanable, fail-closed when unreadable", async () => {
  const low = "400000000000000007";
  const high = "400000000000000008";
  const flaky = "400000000000000010";
  const members = new Map([[VOICE_OWNER, makeMember(VOICE_OWNER, 20)], [low, makeMember(low, 5)], [high, makeMember(high, 60)], [PND, makeMember(PND, 1)]]);
  const { guild } = makeGuild(members, { unreadable: new Set([flaky]) });
  const env = { PND_OWNER_DISCORD_ID: PND };
  assert.equal(await voiceTargetRefusal(guild, VOICE_OWNER, low, env), null);
  assert.match(await voiceTargetRefusal(guild, VOICE_OWNER, high, env), /en dessous du tien/);
  assert.match(await voiceTargetRefusal(guild, VOICE_OWNER, PND, env), /OWNER/);
  assert.match(await voiceTargetRefusal(guild, VOICE_OWNER, GUILD_OWNER, env), /propriétaire du serveur/);
  assert.match(await voiceTargetRefusal(guild, VOICE_OWNER, flaky, env), /illisible/);
  assert.equal(await voiceTargetRefusal(guild, VOICE_OWNER, "400000000000000099", env), null, "a member who left has no rank: cleaning a stale overwrite is allowed");
  assert.equal(await voiceTargetRefusal(guild, PND, high, env), null, "the OWNER keeps the hierarchy bypass");
  assert.equal(await voiceTargetRefusal(guild, VOICE_OWNER, VOICE_OWNER, env), null, "self is not a hierarchy target");
});

test("removal paths (=unaccess, panel unallow/block, =pv revoquer) all run the hierarchy check before editing", () => {
  const source = readFileSync(new URL("./voice-commands.js", import.meta.url), "utf8");
  const unaccess = source.slice(source.indexOf("Accès vocal retiré par ${message.author.tag} avec =unaccess") - 400, source.indexOf("Accès vocal retiré par ${message.author.tag} avec =unaccess"));
  assert.match(unaccess, /voiceTargetRefusal\(message\.guild, message\.author\.id, target\.id\)/);
  const revoke = source.slice(source.indexOf("Utilisation : `=pv revoquer @membre`."), source.indexOf("clearAccessExpiry({ guildId: row.guild_id"));
  assert.match(revoke, /voiceTargetRefusal\(message\.guild, actor\.id, targetId, env\)/);
  const unallow = source.slice(source.indexOf('action === "unallow"'), source.indexOf("Accès vocal retiré depuis le panneau"));
  assert.match(unallow, /voiceTargetRefusal\(interaction\.guild, member\.id, targetId\)/);
  const block = source.slice(source.indexOf('(action === "allow" || action === "block")'), source.indexOf("Accès vocal depuis le panneau par"));
  assert.match(block, /voiceTargetRefusal\(interaction\.guild, member\.id, target\.id\)/);
  assert.match(block, /: \{ Connect: false \}/, "panel block never grants ViewChannel");
});

test("request card shows avatar and a sanitized display name (§11: avatar, nom, salon, date)", () => {
  const member = { displayName: "**Léa** <@123> `x`", displayAvatarURL: ({ size }) => `https://cdn.example/avatar.png?size=${size}` };
  assert.equal(requests.requestDisplayName(member, null), "Léa 123 x");
  assert.equal(requests.requestDisplayName(null, { globalName: null, username: "pseudo_1" }), "pseudo1");
  assert.equal(requests.requestDisplayName(null, null), null);
  assert.equal(requests.requestAvatarUrl(member, null), "https://cdn.example/avatar.png?size=128");
  assert.equal(requests.requestAvatarUrl({ displayAvatarURL: () => { throw new Error("boom"); } }, null), null);
  const source = readFileSync(new URL("./voice-access-requests.js", import.meta.url), "utf8");
  assert.match(source, /if \(requesterAvatar\) embed\.setThumbnail\(requesterAvatar\);/);
  assert.match(source, /\.setTimestamp\(new Date\(now\)\)/);
  assert.match(source, /name: "Vocale", value: `<#\$\{channel\.id\}>`/);
});

test("sensitive voice access changes are logged centrally (identifiers only, no message content)", () => {
  const source = readFileSync(new URL("./voice-commands.js", import.meta.url), "utf8");
  for (const title of ["Accès vocal révoqué (=pv revoquer)", "Accès vocal retiré (=unaccess)", "Accès vocal retiré (panneau)", "Membre bloqué sur une vocale (panneau)"]) {
    assert.ok(source.includes(`"🎙️ ${title}"`) || source.includes(`"🚫 ${title}"`), `missing log: ${title}`);
  }
  const helper = source.slice(source.indexOf("function logVoiceAccessChange"), source.indexOf("export async function voiceTargetRefusal"));
  assert.doesNotMatch(helper, /message\.content|\.content\b/);
  const requestsSource = readFileSync(new URL("./voice-access-requests.js", import.meta.url), "utf8");
  assert.match(requestsSource, /logAccessEvent\(interaction\.client, interaction\.guild, "🎙️ Décision d'accès vocal"/);
});

test("ownership transfer keeps the detection mode (channel never silently opened) and drops the old owner's co-hosts", () => {
  const NEXT = "300000000000000002";
  const COHOST = "400000000000000011";
  for (const table of ["voice_private_cohosts", "voice_private_channels"]) db.prepare(`DELETE FROM ${table}`).run();
  requests.registerPrivateVoiceChannel({ guildId: GUILD, channelId: CHANNEL, ownerUserId: VOICE_OWNER });
  db.prepare("UPDATE voice_private_channels SET mode='detection' WHERE guild_id=? AND channel_id=?").run(GUILD, CHANNEL);
  db.prepare("INSERT INTO voice_private_cohosts(guild_id,channel_id,user_id,added_by,created_at) VALUES(?,?,?,?,?)").run(GUILD, CHANNEL, COHOST, VOICE_OWNER, 1);
  requests.registerPrivateVoiceChannel({ guildId: GUILD, channelId: CHANNEL, ownerUserId: NEXT, source: "temp_voice", keepMode: true });
  const row = db.prepare("SELECT owner_user_id,mode,active FROM voice_private_channels WHERE guild_id=? AND channel_id=?").get(GUILD, CHANNEL);
  assert.deepEqual({ ...row }, { owner_user_id: NEXT, mode: "detection", active: 1 });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM voice_private_cohosts WHERE guild_id=? AND channel_id=?").get(GUILD, CHANNEL).n, 0);
  // Même propriétaire : les co-hôtes restent. Un nouveau =pv réapplique la salle d'attente.
  db.prepare("INSERT INTO voice_private_cohosts(guild_id,channel_id,user_id,added_by,created_at) VALUES(?,?,?,?,?)").run(GUILD, CHANNEL, COHOST, NEXT, 2);
  requests.registerPrivateVoiceChannel({ guildId: GUILD, channelId: CHANNEL, ownerUserId: NEXT });
  assert.equal(db.prepare("SELECT mode FROM voice_private_channels WHERE guild_id=? AND channel_id=?").get(GUILD, CHANNEL).mode, "attente");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM voice_private_cohosts WHERE guild_id=? AND channel_id=?").get(GUILD, CHANNEL).n, 1);
  // Une vocale réactivée après déverrouillage repart en salle d'attente, même via un transfert.
  requests.deactivatePrivateVoiceChannel({ guildId: GUILD, channelId: CHANNEL });
  db.prepare("UPDATE voice_private_channels SET mode='detection' WHERE guild_id=? AND channel_id=?").run(GUILD, CHANNEL);
  requests.registerPrivateVoiceChannel({ guildId: GUILD, channelId: CHANNEL, ownerUserId: VOICE_OWNER, keepMode: true });
  assert.equal(db.prepare("SELECT mode FROM voice_private_channels WHERE guild_id=? AND channel_id=?").get(GUILD, CHANNEL).mode, "attente");
});
