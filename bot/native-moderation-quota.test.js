import assert from "node:assert/strict";
import test from "node:test";
import { actorCountsAgainstQuota, applyNativeQuota, handleNativeVoiceModeration, nativeVoiceActions } from "./native-moderation-quota.js";

const OWNER = "300000000000000003";
const STAFF = "500000000000000005";
const TARGET = "600000000000000006";
process.env.PND_OWNER_DISCORD_ID = OWNER;

const guild = (bot = false) => ({
  id: "100000000000000001", ownerId: "900000000000000009",
  members: { fetch: async ({ user }) => ({ id: user, user: { bot } }), me: { id: "800000000000000008" } },
});

test("only server mute and deafen while in voice count as native voice actions", () => {
  const actions = nativeVoiceActions({ serverMute: false, serverDeaf: false }, { channelId: "1", serverMute: true, serverDeaf: true });
  assert.deepEqual(actions.map((a) => [a.command, a.key]), [["tempmute", "mute"], ["tempmute", "deaf"]]);
  assert.deepEqual(nativeVoiceActions({ serverMute: true }, { channelId: "1", serverMute: true }), []);
  assert.deepEqual(nativeVoiceActions({}, { channelId: null, serverMute: true }), []);
});

test("OWNER, server owner, bots and self actions never consume a quota", () => {
  const base = { targetId: TARGET, guildOwnerId: "9", configuredOwnerId: OWNER };
  assert.equal(actorCountsAgainstQuota({ ...base, actorId: STAFF }), true);
  assert.equal(actorCountsAgainstQuota({ ...base, actorId: OWNER }), false);
  assert.equal(actorCountsAgainstQuota({ ...base, actorId: "9" }), false);
  assert.equal(actorCountsAgainstQuota({ ...base, actorId: STAFF, actorIsBot: true }), false);
  assert.equal(actorCountsAgainstQuota({ ...base, actorId: TARGET }), false);
});

test("within quota the action is counted; over quota it is undone and reported", async () => {
  let undone = 0; const records = []; const reports = [];
  const action = { kind: "micro coupé", command: "tempmute", undo: async () => { undone++; } };
  const ok = await applyNativeQuota({ guild: guild(), targetId: TARGET, actorId: STAFF, action, bot: "suckme", record: (c) => records.push(c), openGate: async () => ({ ok: true, succeed: async () => {} }) });
  assert.deepEqual(ok, { counted: true, reverted: false });
  const over = await applyNativeQuota({
    guild: guild(), targetId: TARGET, actorId: STAFF, action, bot: "suckme", record: (c) => records.push(c), audit: (_g, t) => reports.push(t),
    openGate: async () => ({ ok: false, decision: { allowed: false, reason: "quota", maxUses: 3, windowSeconds: 3600, retryAfterSeconds: 60 } }),
  });
  assert.equal(over.reverted, true);
  assert.equal(undone, 1);
  assert.deepEqual(records, ["native_quota_counted", "native_quota_reverted"]);
  assert.match(reports[0], /annulée/);
});

test("database unavailable: nothing is undone, the event is reported", async () => {
  let undone = 0; const records = [];
  const action = { kind: "micro coupé", command: "tempmute", undo: async () => { undone++; } };
  const result = await applyNativeQuota({ guild: guild(), targetId: TARGET, actorId: STAFF, action, bot: "suckme", record: (c) => records.push(c), openGate: async () => ({ ok: false, decision: { allowed: false, reason: "unavailable" } }) });
  assert.equal(result.reverted, false);
  assert.equal(undone, 0);
  assert.deepEqual(records, ["native_quota_unenforced"]);
});

test("a forced disconnect is attributed through the shared relocation lookup and cannot be undone", async () => {
  const g = guild();
  const oldState = { guild: g, id: TARGET, channelId: "700000000000000007" };
  const newState = { guild: g, id: TARGET, channelId: null, member: { user: { bot: false } } };
  const records = [];
  const results = await handleNativeVoiceModeration(oldState, newState, {
    record: (c) => records.push(c),
    findRelocation: async () => ({ actorId: OWNER }),
  });
  assert.deepEqual(results, [{ counted: false }]); // OWNER: not counted
  assert.deepEqual(records, []);
});

test("bannissement et expulsion au clic droit : quotas « ban » et « kick »", async () => {
  const { handleNativeBan, handleNativeKick } = await import("./native-moderation-quota.js");
  const seen = [];
  const apply = async (args) => { seen.push({ command: args.action.command, actorId: args.actorId, undo: typeof args.action.undo }); return { counted: true }; };
  const removed = [];
  const guild = { id: "g1", bans: { remove: async (id) => removed.push(id) } };
  const env = { PND_NATIVE_MODERATION_QUOTA: "true" };
  await handleNativeBan({ guild, user: { id: "t1" } }, { env, apply, findActor: async () => "staff1" });
  await handleNativeKick({ guild, id: "t2", user: { bot: false } }, { env, apply, findActor: async () => "staff2" });
  assert.deepEqual(seen, [{ command: "ban", actorId: "staff1", undo: "function" }, { command: "kick", actorId: "staff2", undo: "object" }]);
  // Sans auteur dans le journal d'audit (départ volontaire), rien n'est compté.
  assert.equal(await handleNativeKick({ guild, id: "t3", user: { bot: false } }, { env, apply, findActor: async () => null }), null);
  // Désactivé par configuration.
  assert.equal(await handleNativeBan({ guild, user: { id: "t1" } }, { env: { PND_NATIVE_MODERATION_QUOTA: "false" }, apply, findActor: async () => "staff1" }), null);
  assert.equal(seen.length, 2);
});
