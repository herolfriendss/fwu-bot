import test from "node:test";
import assert from "node:assert/strict";
import { fetchAllMembers, forgetMemberCache } from "./member-cache.js";

function guildWith(fetch) {
  const cache = new Map([["1", { id: "1" }]]);
  return { id: `g${Math.random()}`, members: { cache, fetch } };
}

test("un seul chargement complet par serveur pendant 30 min, appels simultanés partagés", async () => {
  let calls = 0;
  const guild = guildWith(async () => { calls += 1; return guild.members.cache; });
  let clock = 0;
  const now = () => clock;
  await Promise.all([fetchAllMembers(guild, { now }), fetchAllMembers(guild, { now })]);
  assert.equal(calls, 1);
  clock = 29 * 60_000;
  assert.equal(await fetchAllMembers(guild, { now }), guild.members.cache);
  assert.equal(calls, 1);
  clock = 31 * 60_000;
  await fetchAllMembers(guild, { now });
  assert.equal(calls, 2);
  forgetMemberCache(guild);
  await fetchAllMembers(guild, { now });
  assert.equal(calls, 3);
});

test("un échec remonte à l'appelant et n'est pas mis en cache", async () => {
  let fail = true;
  const guild = guildWith(async () => { if (fail) throw new Error("timeout"); return guild.members.cache; });
  await assert.rejects(fetchAllMembers(guild), /timeout/);
  fail = false;
  assert.equal(await fetchAllMembers(guild), guild.members.cache);
});
