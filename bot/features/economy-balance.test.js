import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "pnd-economy-balance-")), "economy.sqlite");
const { db } = await import("../database.js");
const eb = await import("./economy-balance.js");
const { grantPnd } = await import("../economy.js");

const G = "100000000000000001";
const A = "200000000000000001";
const B = "200000000000000002";

test("facteur : 100 % sous le seuil, puis baisse d'un point par point, jamais sous le plancher", () => {
  const config = { thresholdPct: 25, floorPct: 50 };
  assert.equal(eb.factorFor(10, config), 1);
  assert.equal(eb.factorFor(25, config), 1);
  assert.equal(eb.factorFor(45, config), 0.8);
  assert.equal(eb.factorFor(500, config), 0.5);
  assert.equal(eb.factorFor(Infinity, config), 0.5);
});

test("santé : création nette sur 7 jours, virements neutres, sources et dépenses", () => {
  const now = Date.now();
  grantPnd(G, A, 1000, "daily_reward");
  grantPnd(G, B, 1000, "work_reward");
  // Ancien mouvement hors fenêtre : compte dans la masse, pas dans la création récente.
  db.prepare("INSERT INTO economy_ledger(guild_id,user_id,delta,reason,created_at) VALUES(?,?,?,?,?)").run(G, A, 0 + 1, "ancien", now - 30 * eb.DAY);
  grantPnd(G, A, -200, "shop_purchase");
  // Un virement A → B : deux lignes opposées, création nette nulle.
  grantPnd(G, A, -100, "pay_out");
  grantPnd(G, B, 100, "pay_in");
  const health = eb.economyHealth(G, now + 1000);
  assert.equal(health.supply, 1800);
  assert.equal(health.net, 1800);
  assert.equal(health.growthPct, Infinity, "rien avant la fenêtre : croissance infinie");
  assert.deepEqual(health.sources.map((s) => s.reason).slice(0, 2).sort(), ["daily_reward", "work_reward"]);
  assert.deepEqual(health.sinks.map((s) => s.reason), ["shop_purchase", "pay_out"]);
  assert.equal(health.factor, 1, "régulateur désactivé par défaut");
});

test("économie qui démarre (moins de 10 000 PND avant la fenêtre) : ni frein ni alerte", () => {
  eb.saveRegulatorConfig(G, { enabled: true, thresholdPct: 5 });
  assert.equal(eb.economyHealth(G).meaningful, false);
  assert.equal(eb.regulatedReward(G, 200), 200);
  assert.deepEqual(eb.takeInflationAlerts([G]), []);
  eb.saveRegulatorConfig(G, { enabled: false });
});

test("régulateur : désactivé par défaut, bornes, gain réduit puis cache invalidé à chaque réglage", () => {
  // Masse ancienne de 20 000 PND : la création récente (1 800) fait +9 %.
  db.prepare("UPDATE wallets SET balance=balance+20000 WHERE guild_id=? AND user_id=?").run(G, A);
  db.prepare("INSERT INTO economy_ledger(guild_id,user_id,delta,reason,created_at) VALUES(?,?,?,?,?)").run(G, A, 20000, "ancien", Date.now() - 30 * eb.DAY);
  eb._resetRegulatorCache();
  assert.equal(eb.regulatedReward(G, 200), 200);
  assert.throws(() => eb.saveRegulatorConfig(G, { thresholdPct: 2 }), /entre 5 et 200/);
  assert.throws(() => eb.saveRegulatorConfig(G, { floorPct: 5 }), /entre 10 et 100/);
  eb.saveRegulatorConfig(G, { enabled: true, thresholdPct: 25 });
  assert.equal(eb.regulatedReward(G, 200), 200, "+9 % sous le seuil de 25 %");
  eb.saveRegulatorConfig(G, { thresholdPct: 5 });
  const health = eb.economyHealth(G);
  assert.equal(health.meaningful, true);
  assert.equal(eb.regulatedReward(G, 200), Math.round(200 * eb.factorFor(health.growthPct, health.config)));
  assert.ok(eb.regulatedReward(G, 200) < 200);
  eb.saveRegulatorConfig(G, { enabled: false });
  assert.equal(eb.regulatedReward(G, 200), 200);
  assert.equal(eb.regulatedReward(G, 1), 1);
});

test("alerte : seulement au-dessus du seuil, au plus une fois par 24 h", () => {
  const now = Date.now() + 2000;
  const first = eb.takeInflationAlerts([G, "100000000000000002"], now);
  assert.deepEqual(first.map((alert) => alert.guildId), [G]);
  assert.deepEqual(eb.takeInflationAlerts([G], now + 3_600_000), []);
  assert.equal(eb.takeInflationAlerts([G], now + eb.DAY + 1).length, 1, "toujours au-dessus du seuil le lendemain : nouvelle alerte");
});
