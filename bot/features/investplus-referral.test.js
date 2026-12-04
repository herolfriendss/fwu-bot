import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "pnd-referral-")), "economy.sqlite");
const { db } = await import("../database.js");
const ip = await import("./investplus.js");
const ref = await import("./investplus-referral.js");
const { pndBalance } = await import("../economy.js");

const G = "100000000000000001";
const PARRAIN = "200000000000000001";
const FILLEUL = "200000000000000002";
const AUTRE = "200000000000000003";
const T0 = Date.UTC(2026, 11, 1, 12);
const { DAY } = ip;
const OLD_ACCOUNT = T0 - 400 * DAY;
const fresh = () => {
  for (const table of ["investplus_plans", "investplus_subscriptions", "investplus_history", "investplus_referral_config", "investplus_referral_codes", "investplus_referrals"]) db.prepare(`DELETE FROM ${table}`).run();
};
const plan = () => ip.createPlan(G, { name: "Gold", price: 100, periodDays: 30, payMode: "manuel" }, T0);

test("désactivé par défaut ; l'administration règle récompense, délai et plafond dans des bornes", () => {
  fresh();
  assert.equal(ref.referralConfig(G).enabled, false);
  const code = ref.referralCodeOf(G, PARRAIN, T0);
  assert.throws(() => ref.useReferralCode({ guildId: G, refereeId: FILLEUL, code, accountCreatedAt: OLD_ACCOUNT, now: T0 }), /pas activé/);
  assert.throws(() => ref.saveReferralConfig(G, { rewardPnd: 100_001 }), /entre 0 et 100000/);
  assert.throws(() => ref.saveReferralConfig(G, { rewardPnd: 0, bonusDays: 0 }), /au moins une récompense/);
  assert.deepEqual(ref.saveReferralConfig(G, { enabled: true, minDays: 3 }), { enabled: true, rewardPnd: 500, bonusDays: 7, minDays: 3, cap: 20 });
});

test("code personnel stable, unique, sans caractères ambigus ; saisie insensible à la casse", () => {
  fresh();
  const code = ref.referralCodeOf(G, PARRAIN, T0);
  assert.match(code, /^[A-HJ-KM-NP-Z2-9]{6}$/);
  assert.equal(ref.referralCodeOf(G, PARRAIN, T0 + DAY), code);
  assert.notEqual(ref.referralCodeOf(G, AUTRE, T0), code);
  assert.equal(ref.referrerByCode(G, ` ${code.toLowerCase().slice(0, 3)}-${code.slice(3)} `), PARRAIN);
});

test("anti-abus : propre code, parrain définitif, déjà abonné, compte récent, parrainage croisé, plafond", () => {
  fresh();
  ref.saveReferralConfig(G, { enabled: true, cap: 1 });
  const code = ref.referralCodeOf(G, PARRAIN, T0);
  const use = (refereeId, extra = {}) => ref.useReferralCode({ guildId: G, refereeId, code, accountCreatedAt: OLD_ACCOUNT, now: T0, ...extra });
  assert.throws(() => use(PARRAIN), /propre code/);
  assert.throws(() => use(FILLEUL, { accountCreatedAt: T0 - 10 * DAY }), /au moins 30 jours/);
  assert.throws(() => ref.useReferralCode({ guildId: G, refereeId: FILLEUL, code: "ZZZZZZ", accountCreatedAt: OLD_ACCOUNT, now: T0 }), /inconnu/);
  ip.grantSubscription({ guildId: G, userId: AUTRE, planId: plan().id }, T0);
  assert.throws(() => use(AUTRE), /jamais été abonnés/);
  assert.equal(use(FILLEUL).referrerId, PARRAIN);
  assert.throws(() => use(FILLEUL), /déjà un parrain/);
  // Le filleul ne peut pas devenir le parrain de son parrain.
  const back = ref.referralCodeOf(G, FILLEUL, T0);
  assert.throws(() => ref.useReferralCode({ guildId: G, refereeId: PARRAIN, code: back, accountCreatedAt: OLD_ACCOUNT, now: T0 }), /mutuellement/);
  assert.throws(() => use("200000000000000004"), /plafond/);
});

test("récompense après le délai d'abonnement actif : PND et jours bonus sur la formule du parrain", () => {
  fresh();
  ref.saveReferralConfig(G, { enabled: true, rewardPnd: 300, bonusDays: 5, minDays: 7 });
  const gold = plan();
  ip.grantSubscription({ guildId: G, userId: PARRAIN, planId: gold.id }, T0 - 40 * DAY + 10 * DAY);
  const before = ip.subscriptionOf(G, PARRAIN).expiresAt;
  ref.useReferralCode({ guildId: G, refereeId: FILLEUL, code: ref.referralCodeOf(G, PARRAIN, T0), accountCreatedAt: OLD_ACCOUNT, now: T0 });
  assert.deepEqual(ref.processReferrals(T0 + DAY), [], "sans abonnement : en attente");
  ip.grantSubscription({ guildId: G, userId: FILLEUL, planId: gold.id }, T0 + DAY);
  assert.deepEqual(ref.processReferrals(T0 + 7 * DAY), [], "délai pas encore atteint");
  const balance = pndBalance(G, PARRAIN).balance;
  const [result] = ref.processReferrals(T0 + 8 * DAY);
  assert.deepEqual(result, { guildId: G, referrerId: PARRAIN, refereeId: FILLEUL, outcome: "rewarded", pnd: 300, days: 5 });
  assert.equal(pndBalance(G, PARRAIN).balance, balance + 300);
  assert.equal(ip.subscriptionOf(G, PARRAIN).expiresAt, before + 5 * DAY);
  assert.deepEqual(ref.referralStats(G, PARRAIN), { pending: 0, rewarded: 1, voided: 0, pnd: 300, days: 5 });
  assert.deepEqual(ref.processReferrals(T0 + 30 * DAY), [], "récompensé une seule fois");
});

test("abonnement arrêté avant le délai ou jamais pris : parrainage annulé sans récompense", () => {
  fresh();
  ref.saveReferralConfig(G, { enabled: true });
  const code = ref.referralCodeOf(G, PARRAIN, T0);
  ref.useReferralCode({ guildId: G, refereeId: FILLEUL, code, accountCreatedAt: OLD_ACCOUNT, now: T0 });
  ref.useReferralCode({ guildId: G, refereeId: AUTRE, code, accountCreatedAt: OLD_ACCOUNT, now: T0 });
  ip.grantSubscription({ guildId: G, userId: FILLEUL, planId: plan().id }, T0);
  ip.cancelSubscription(G, FILLEUL, PARRAIN, "", T0 + 2 * DAY);
  const balance = pndBalance(G, PARRAIN).balance;
  assert.deepEqual(ref.processReferrals(T0 + 3 * DAY).map((r) => [r.refereeId, r.outcome]), [[FILLEUL, "void"]]);
  assert.deepEqual(ref.processReferrals(T0 + 91 * DAY).map((r) => [r.refereeId, r.outcome, r.reason]), [[AUTRE, "void", "aucun abonnement"]]);
  assert.equal(pndBalance(G, PARRAIN).balance, balance);
});

test("parrainage coupé : les parrainages en attente sont gardés, pas traités", () => {
  fresh();
  ref.saveReferralConfig(G, { enabled: true, minDays: 1 });
  ref.useReferralCode({ guildId: G, refereeId: FILLEUL, code: ref.referralCodeOf(G, PARRAIN, T0), accountCreatedAt: OLD_ACCOUNT, now: T0 });
  ip.grantSubscription({ guildId: G, userId: FILLEUL, planId: plan().id }, T0);
  ref.saveReferralConfig(G, { enabled: false });
  assert.deepEqual(ref.processReferrals(T0 + 5 * DAY), []);
  assert.equal(ref.referralOf(G, FILLEUL).status, "pending");
});
