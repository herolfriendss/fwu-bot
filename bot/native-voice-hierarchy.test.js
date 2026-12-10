// Hotfix du 06/12 : mute vocal au clic droit, hiérarchie FWU, quotas et bypass OWNER.
import assert from "node:assert/strict";
import test from "node:test";
import {
  applyNativeQuota, findVoiceFlagHistory, handleNativeVoiceModeration, nativeHierarchyRefusal, nativeVoiceLifts,
} from "./native-moderation-quota.js";
import { decideHierarchy, HIERARCHY_MESSAGES } from "./hierarchy-guard.js";
import { memberTierStrict, setRoleTiersForTests, forgetTierCache } from "./shared/tiers.js";

const OWNER = "300000000000000003";
const SYS = "310000000000000031";   // SYS+ (position 50)
const ADMIN = "320000000000000032"; // ADMIN+ (position 40)
const ADMIN2 = "330000000000000033"; // autre ADMIN+ (position 40)
const MOD = "340000000000000034";   // staff inférieur (position 20)
const MEMBER = "350000000000000035"; // membre (position 1)
const BOT = "800000000000000008";
const GUILD_OWNER = "900000000000000009";
process.env.PND_OWNER_DISCORD_ID = OWNER;

// Rang effectif = position du rôle le plus élevé (un membre multi-rôles garde son rôle le plus haut).
const positions = new Map([[OWNER, 99], [SYS, 50], [ADMIN, 40], [ADMIN2, 40], [MOD, 20], [MEMBER, 1]]);

/** Même calcul que checkTargetHierarchy, sans Discord. */
async function check(guild, actorId, targetId) {
  return decideHierarchy({ actorId, targetId, actorPosition: positions.get(actorId), targetPosition: positions.get(targetId), guildOwnerId: guild.ownerId, pndOwnerId: OWNER });
}

const guild = () => ({
  id: "100000000000000001", ownerId: GUILD_OWNER,
  members: { fetch: async ({ user }) => ({ id: user, user: { bot: user === BOT }, send: async () => {} }), me: { id: BOT } },
});

const muteAction = (log) => ({ kind: "micro coupé", command: "tempmute", key: "mute", hierarchy: true, undo: async (reason) => { log.push(["unmute", reason]); } });
const liftAction = (log, appliedBy, appliedByBot = false) => ({ kind: "micro rétabli", command: "unmute", key: "mute", hierarchy: true, lift: true, appliedBy, appliedByBot, undo: async (reason) => { log.push(["remute", reason]); } });

/** Porte de quota en mémoire : compteur par membre et par commande, atomique (un seul fil JS). */
function memoryGate(limit) {
  const used = new Map();
  const calls = [];
  const openGate = async ({ member, command }) => {
    calls.push(member.id);
    const key = `${member.id}:${command}`;
    const n = used.get(key) ?? 0;
    if (n >= limit) return { ok: false, decision: { allowed: false, reason: "quota", tier: 10, maxUses: limit, windowSeconds: 3600, retryAfterSeconds: 60 } };
    used.set(key, n + 1);
    return { ok: true, succeed: async () => {} };
  };
  return { openGate, used, calls };
}

const run = (actorId, targetId, action, extra = {}) => applyNativeQuota({
  guild: guild(), targetId, actorId, action, bot: "suckme",
  checkHierarchy: check, isProtected: async () => false, logUsage: async () => {}, ...extra,
});

test("1-3. OWNER : mute un inférieur et un SYS+, sans quota ni hiérarchie", async () => {
  const log = []; const gate = memoryGate(0);
  assert.deepEqual(await run(OWNER, MEMBER, muteAction(log), { openGate: gate.openGate }), { counted: false });
  assert.deepEqual(await run(OWNER, SYS, muteAction(log), { openGate: gate.openGate }), { counted: false });
  assert.deepEqual(log, [], "rien n'est annulé");
  assert.deepEqual(gate.calls, [], "aucun quota consulté pour l'OWNER (bypass complet)");
});

test("2. cible au palier 0 : la protection du palier 0 reste prioritaire, rien n'est décompté", async () => {
  const log = []; const gate = memoryGate(5);
  const result = await run(SYS, MEMBER, muteAction(log), { openGate: gate.openGate, isProtected: async () => true });
  assert.deepEqual(result, { counted: false, protected: true });
  assert.deepEqual(gate.calls, []);
});

test("4. SYS+ mute ADMIN+ : accepté et compté une fois", async () => {
  const log = []; const gate = memoryGate(3);
  assert.deepEqual(await run(SYS, ADMIN, muteAction(log), { openGate: gate.openGate }), { counted: true, reverted: false });
  assert.equal(gate.used.get(`${SYS}:tempmute`), 1);
  assert.deepEqual(log, []);
});

test("5-7. ADMIN+ → SYS+, ADMIN+ → ADMIN+, inférieur → supérieur : annulés, sans quota consommé", async () => {
  for (const [actor, target] of [[ADMIN, SYS], [ADMIN, ADMIN2], [MOD, ADMIN]]) {
    const log = []; const gate = memoryGate(3);
    const result = await run(actor, target, muteAction(log), { openGate: gate.openGate });
    assert.equal(result.reverted, true);
    assert.equal(result.reason, "hierarchy");
    assert.equal(log.length, 1);
    assert.equal(gate.calls.length, 0, "11. une action refusée ne consomme pas le quota");
  }
});

test("8. démute d'un supérieur, ou d'une sanction posée par un supérieur : remis aussitôt", async () => {
  const log = []; const gate = memoryGate(3);
  const onSuperior = await run(MOD, ADMIN, liftAction(log, SYS), { openGate: gate.openGate });
  assert.equal(onSuperior.reason, "superior_sanction");
  const superiorTarget = await run(MOD, SYS, liftAction(log, OWNER), { openGate: gate.openGate });
  assert.equal(superiorTarget.reverted, true);
  assert.deepEqual(log.map(([kind]) => kind), ["remute", "remute"]);
  assert.equal(gate.calls.length, 0);
  // SYS+ lève une sanction posée par un ADMIN+ sur un membre : accepté (quota « unmute »).
  assert.deepEqual(await run(SYS, MEMBER, liftAction(log, ADMIN), { openGate: gate.openGate }), { counted: true, reverted: false });
  // Une sanction posée par un bot (malus, jeu) se lève selon la hiérarchie sur la cible seule.
  assert.equal((await run(MOD, MEMBER, liftAction(log, BOT, true), { openGate: gate.openGate })).counted, true);
});

test("9. lever sa propre sanction vocale est refusé (sauf OWNER)", async () => {
  const guildObj = guild();
  assert.equal(await nativeHierarchyRefusal({ guild: guildObj, actorId: ADMIN, targetId: ADMIN, action: liftAction([], SYS), check }), "self_lift");
  assert.equal(await nativeHierarchyRefusal({ guild: guildObj, actorId: OWNER, targetId: OWNER, action: liftAction([], SYS), check }), null);
  // Personne ne peut viser l'OWNER (règle centrale), même un SYS+.
  assert.equal(await check(guildObj, SYS, OWNER), HIERARCHY_MESSAGES.owner);
});

test("10 et 13. quota épuisé : l'action autorisée est annulée ; des actions simultanées ne dépassent pas la limite", async () => {
  const log = []; const gate = memoryGate(2);
  const results = await Promise.all([1, 2, 3, 4].map(() => run(SYS, MEMBER, muteAction(log), { openGate: gate.openGate })));
  assert.equal(results.filter((r) => r.counted).length, 2);
  assert.equal(results.filter((r) => r.reverted && r.reason === "quota").length, 2);
  assert.equal(gate.used.get(`${SYS}:tempmute`), 2);
  // Un membre ne consomme jamais le quota d'un autre.
  assert.equal((await run(ADMIN, MEMBER, muteAction(log), { openGate: gate.openGate })).counted, true);
});

test("12. annulation impossible côté Discord : signalée, jamais comptée comme réussite", async () => {
  const records = []; const gate = memoryGate(3);
  const failing = { ...muteAction([]), undo: async () => { const e = new Error("Missing Permissions"); e.code = 50013; throw e; } };
  const result = await run(MOD, SYS, failing, { openGate: gate.openGate, record: (c) => records.push(c) });
  assert.deepEqual([result.reverted, result.counted], [false, false]);
  assert.deepEqual(records, ["native_hierarchy_revert_error"]);
});

test("14 et 17. rang effectif = rôle le plus élevé, relu à chaque action", async () => {
  const guildObj = guild();
  positions.set(MOD, 45); // promu (un rôle de plus, au-dessus d'ADMIN+)
  assert.equal(await check(guildObj, MOD, ADMIN), null);
  positions.set(MOD, 20); // rôle retiré
  assert.equal(await check(guildObj, MOD, ADMIN), HIERARCHY_MESSAGES.notLower);
});

test("15-16. nos propres corrections (bot) ne relancent rien : pas de boucle mute/démute", async () => {
  const log = []; const gate = memoryGate(3);
  assert.deepEqual(await run(BOT, MEMBER, muteAction(log), { openGate: gate.openGate }), { counted: false });
  const g = guild();
  const oldState = { guild: g, id: MEMBER, channelId: "7", serverMute: true };
  const newState = { guild: g, id: MEMBER, channelId: "7", serverMute: false, member: { user: { bot: false } }, setMute: async () => log.push("setMute") };
  const results = await handleNativeVoiceModeration(oldState, newState, {
    env: { PND_NATIVE_MODERATION_QUOTA: "true" },
    findHistory: async () => ({ liftedBy: BOT, appliedBy: SYS, appliedByBot: false }),
    applyDeps: { checkHierarchy: check, isProtected: async () => false, openGate: gate.openGate, logUsage: async () => {} },
  });
  assert.deepEqual(results, [{ counted: false }]);
  assert.deepEqual(log, []);
});

test("un départ du salon n'est jamais pris pour une levée", () => {
  assert.deepEqual(nativeVoiceLifts({ channelId: "7", serverMute: true }, { channelId: null, serverMute: true }), []);
  assert.deepEqual(nativeVoiceLifts({ channelId: "7", serverMute: true }, { channelId: "7", serverMute: false }).map((l) => l.command), ["unmute"]);
});

test("journal d'audit : auteur de la levée et auteur du mute d'origine", async () => {
  const now = 1_000_000;
  const entry = (id, executor, value, at, bot = false) => [id, { target: { id: MEMBER }, executor: { id: executor, bot }, createdTimestamp: at, changes: [{ key: "mute", old: !value, new: value }] }];
  const g = { fetchAuditLogs: async () => ({ entries: new Map([entry("3", MOD, false, now - 1000), entry("2", SYS, true, now - 60_000), entry("1", ADMIN, true, now - 90_000)]) }) };
  assert.deepEqual(await findVoiceFlagHistory(g, MEMBER, "mute", { waits: [0], now: () => now }), { liftedBy: MOD, appliedBy: SYS, appliedByBot: false });
});

test("18. palier illisible malgré un cache local = refus strict ; OWNER toujours palier 0", async () => {
  const env = { PND_OWNER_DISCORD_ID: OWNER, SHARED_DATABASE_URL: "postgres://user@127.0.0.1:1/none" };
  forgetTierCache();
  const g = { id: "190000000000000019" };
  assert.equal(await memberTierStrict({ id: OWNER, guild: g, roles: { cache: new Map() } }, env), 0);
  setRoleTiersForTests(g.id, [["r10", 10]]);
  await assert.rejects(
    memberTierStrict({ id: MOD, guild: g, roles: { cache: new Map([["r10", { id: "r10", name: "x" }]]) } }, env),
    (error) => error?.code === "SHARED_DB_UNAVAILABLE",
    "une lecture stricte ne doit jamais utiliser un cache local périmé",
  );
  forgetTierCache();
});
