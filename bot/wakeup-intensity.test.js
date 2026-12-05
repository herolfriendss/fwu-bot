import test from "node:test";
import assert from "node:assert/strict";
import { PermissionFlagsBits as P } from "discord.js";
import { eligibleWakeupChannels, normalizeWakeupConfig, parseWakeupIntensity, wakeupIntensity, WAKEUP_MAX_CHANNELS } from "./wakeup.js";

test("les trois intensités sont reconnues, sans accent ni casse ; le reste vaut forte (tous les salons)", () => {
  assert.equal(parseWakeupIntensity("Forte"), "forte");
  assert.equal(parseWakeupIntensity("DOUCE"), "douce");
  assert.equal(parseWakeupIntensity("debout"), null);
  assert.equal(parseWakeupIntensity("__proto__"), null);
  assert.equal(wakeupIntensity(null).label, "forte");
  assert.equal(wakeupIntensity("douce").maxChannels, 3);
  assert.equal(wakeupIntensity("normale").maxChannels, 8);
  assert.equal(wakeupIntensity("forte").maxChannels, WAKEUP_MAX_CHANNELS);
});

test("le rythme suit l'intensité : douce plus lente, forte plus rapide", () => {
  const previous = process.env.PND_WAKEUP_STEP_DELAY_MS;
  process.env.PND_WAKEUP_STEP_DELAY_MS = "1000";
  try {
    assert.equal(wakeupIntensity("douce").stepDelayMs, 2000);
    assert.equal(wakeupIntensity("normale").stepDelayMs, 1000);
    assert.equal(wakeupIntensity("forte").stepDelayMs, 600);
  } finally {
    if (previous === undefined) delete process.env.PND_WAKEUP_STEP_DELAY_MS; else process.env.PND_WAKEUP_STEP_DELAY_MS = previous;
  }
});

test("le parcours est limité par l'intensité et ne repasse jamais par le salon de départ", () => {
  const everyone = { name: "@everyone" };
  const bot = { id: "b" };
  const target = { id: "t", voice: { channelId: "c0" } };
  const grant = (flags) => ({ has: (flag) => flags.includes(flag) });
  const cache = new Map();
  for (let i = 0; i < 12; i++) {
    cache.set(`c${i}`, { id: `c${i}`, name: `Vocal ${i}`, type: 2, rawPosition: i, permissionsFor: () => grant([P.ViewChannel, P.Connect, P.MoveMembers]) });
  }
  const guild = { id: "g", afkChannelId: null, roles: { everyone }, channels: { cache } };
  const config = normalizeWakeupConfig({});
  const douce = eligibleWakeupChannels({ guild, target, bot, config, maxChannels: 3 });
  assert.deepEqual(douce.map((c) => c.id), ["c1", "c2", "c3"]);
  assert.equal(eligibleWakeupChannels({ guild, target, bot, config, maxChannels: 8 }).length, 8);
  assert.equal(eligibleWakeupChannels({ guild, target, bot, config }).length, 11);
});
