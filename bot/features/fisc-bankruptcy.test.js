import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "fwu-bankruptcy-")), "db.sqlite");
const OWNER = "900000000000000999";
process.env.PND_OWNER_DISCORD_ID = OWNER;
const { db } = await import("../database.js");
const cfg = await import("./fisc-config.js");
const inv = await import("./fisc-invoices.js");
const state = await import("./fisc-bankruptcy-state.js");
const bk = await import("./fisc-bankruptcy.js");
const casino = await import("../casino.js");

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 10, 12);
let seq = 200;
let G = "";
const user = (id, username) => ({ id, username, globalName: null, avatar: `av${id}`, bot: false, createdTimestamp: T0 - 400 * DAY });
const ALICE = user("900000000000000211", "alice");
const BOB = user("900000000000000212", "bob");
const CARL = user("900000000000000213", "carl");
// Le journal est en ajout seul : chaque test travaille sur son propre serveur.
const reset = () => { seq += 1; G = `900000000000000${seq}`; };
const setWallet = (u, balance, bank = 0) => db.prepare("INSERT INTO wallets(guild_id,user_id,balance,bank) VALUES(?,?,?,?) ON CONFLICT(guild_id,user_id) DO UPDATE SET balance=excluded.balance, bank=excluded.bank").run(G, u.id, balance, bank);
const wallet = (u) => ({ ...(db.prepare("SELECT balance, bank FROM wallets WHERE guild_id=? AND user_id=?").get(G, u.id) ?? { balance: 0, bank: 0 }) });
const totalMoney = () => Number(db.prepare("SELECT COALESCE(SUM(balance+bank),0) AS n FROM wallets WHERE guild_id=?").get(G).n) + cfg.treasury(G);
const negatives = () => Number(db.prepare("SELECT COUNT(*) AS n FROM wallets WHERE balance<0 OR bank<0").get().n);
/** Facture acceptée d'`issuer` à `debtor`, échue à `dueAt`. */
const acceptedInvoice = (issuer, debtor, amount, dueAt = T0) => {
  const f = inv.issueInvoice({ guildId: G, issuer, debtor, amount, reason: "Travaux", days: 1, now: dueAt - DAY });
  return inv.answerInvoice({ guildId: G, id: f.id, actorId: debtor.id, answer: "accept", now: dueAt - DAY });
};
const loan = (u, principal, owed, dueAt = T0) => Number(db.prepare("INSERT INTO fisc_loans(guild_id,user_id,principal,owed,due_at,status,created_at) VALUES(?,?,?,?,?,'defaulted',?)").run(G, u.id, principal, owed, dueAt, dueAt - 7 * DAY).lastInsertRowid);

test("faillite volontaire refusée : sans dette, fortune suffisante", () => {
  reset();
  assert.throws(() => bk.declareBankruptcy({ guildId: G, userId: BOB.id, now: T0 }), /aucune dette/);
  setWallet(BOB, 2000);
  acceptedInvoice(ALICE, BOB, 1000);
  assert.throws(() => bk.declareBankruptcy({ guildId: G, userId: BOB.id, now: T0 }), /suffit à rembourser/);
  assert.equal(wallet(BOB).balance, 2000, "rien n'a bougé");
});

test("faillite volontaire : saisie au profit des membres d'abord, reste effacé et perdu, PND conservés, jamais négatif", () => {
  reset();
  setWallet(BOB, 300, 200);
  const f = acceptedInvoice(ALICE, BOB, 1000);
  const loanId = loan(BOB, 1000, 1100);
  const before = totalMoney();
  const r = bk.declareBankruptcy({ guildId: G, userId: BOB.id, now: T0 });
  assert.equal(r.seized, 500);
  assert.equal(r.erased, 500 + 1100);
  assert.equal(r.compensated, 0, "F-3bis : désactivée par défaut");
  assert.deepEqual(wallet(BOB), { balance: 0, bank: 0 });
  assert.equal(wallet(ALICE).balance, 500);
  assert.equal(totalMoney(), before, "la saisie ne crée ni ne détruit de PND");
  assert.equal(negatives(), 0);
  assert.equal(inv.invoiceById(G, f.id).status, "written_off");
  assert.equal(db.prepare("SELECT status, owed FROM fisc_loans WHERE id=?").get(loanId).status, "written_off");
  assert.deepEqual(r.creditors, [{ id: ALICE.id, received: 500, lost: 500, compensated: 0 }]);
  assert.equal(r.bankruptcy.ends_at, T0 + 7 * DAY);
  assert.equal(r.bankruptcy.kind, "voluntary");
  const rows = db.prepare("SELECT source, creditor_id, seized, erased FROM fisc_bankruptcy_debts WHERE bankruptcy_id=? ORDER BY source").all(r.bankruptcy.id).map((x) => ({ ...x }));
  assert.deepEqual(rows, [{ source: "invoice", creditor_id: ALICE.id, seized: 500, erased: 500 }, { source: "loan", creditor_id: null, seized: 0, erased: 1100 }]);
});

test("pendant 7 jours : ni prêt, ni facture émise, ni mise ; puis tout redevient possible", () => {
  reset();
  acceptedInvoice(ALICE, BOB, 1000);
  bk.declareBankruptcy({ guildId: G, userId: BOB.id, now: T0 });
  assert.throws(() => inv.issueInvoice({ guildId: G, issuer: BOB, debtor: CARL, amount: 10, reason: "Test", days: 1, now: T0 + DAY }), /faillite/);
  assert.match(state.bankruptcyRefusal(G, BOB.id, "un nouveau prêt", T0 + DAY), /faillite/);
  assert.throws(() => casino.assertCasinoCanStart({ guildId: G, userId: BOB.id, bet: 10, now: T0 + DAY }), /faillite/);
  assert.equal(state.bankruptcyRefusal(G, ALICE.id, "un nouveau prêt", T0 + DAY), null, "les autres membres ne sont pas touchés");
  assert.equal(state.bankruptcyRefusal(G, BOB.id, "un nouveau prêt", T0 + 7 * DAY), null);
  assert.ok(inv.issueInvoice({ guildId: G, issuer: BOB, debtor: CARL, amount: 10, reason: "Test", days: 1, now: T0 + 7 * DAY }));
});

test("une seule faillite tous les 30 jours, pas de double déclaration", () => {
  reset();
  acceptedInvoice(ALICE, BOB, 1000);
  bk.declareBankruptcy({ guildId: G, userId: BOB.id, now: T0 });
  assert.throws(() => bk.declareBankruptcy({ guildId: G, userId: BOB.id, now: T0 }), /déjà en faillite/);
  acceptedInvoice(ALICE, BOB, 400, T0 + 10 * DAY);
  assert.throws(() => bk.declareBankruptcy({ guildId: G, userId: BOB.id, now: T0 + 20 * DAY }), /tous les 30 jours/);
  assert.equal(bk.declareBankruptcy({ guildId: G, userId: BOB.id, now: T0 + 30 * DAY }).erased, 400);
});

test("F-3bis : compensation par la caisse seulement si activée, plafonnée à la caisse, jamais négative", () => {
  reset();
  acceptedInvoice(ALICE, BOB, 1000);
  acceptedInvoice(CARL, BOB, 1000);
  state.setCompensation(G, true, OWNER, T0);
  cfg.changeTreasury(G, 1200);
  const before = totalMoney();
  const r = bk.declareBankruptcy({ guildId: G, userId: BOB.id, now: T0 });
  assert.equal(r.compensated, 1200);
  assert.equal(wallet(ALICE).balance + wallet(CARL).balance, 1200);
  assert.equal(cfg.treasury(G), 0);
  assert.equal(totalMoney(), before, "la compensation déplace des PND de la caisse, n'en crée pas");
  assert.equal(negatives(), 0);
});

test("faillite automatique : dette en retard depuis 14 jours et fortune nulle, serveurs autorisés seulement", () => {
  reset();
  acceptedInvoice(ALICE, BOB, 1000, T0);
  assert.deepEqual(bk.runAutoBankruptcies(T0 + 13 * DAY), [], "13 jours : trop tôt");
  setWallet(BOB, 1);
  assert.deepEqual(bk.runAutoBankruptcies(T0 + 14 * DAY), [], "fortune non nulle");
  setWallet(BOB, 0);
  assert.deepEqual(bk.runAutoBankruptcies(T0 + 14 * DAY, { isAllowedGuild: () => false }), [], "serveur non autorisé");
  const done = bk.runAutoBankruptcies(T0 + 14 * DAY, { isAllowedGuild: (id) => id === G });
  assert.equal(done.length, 1);
  assert.equal(done[0].bankruptcy.kind, "auto");
  assert.equal(done[0].erased, 1000);
  assert.deepEqual(bk.runAutoBankruptcies(T0 + 15 * DAY, { isAllowedGuild: (id) => id === G }), [], "pas deux fois");
  setWallet(BOB, 5000);
  inv.runInvoiceCollection(T0 + 15 * DAY); // le recouvrement porte sur tous les serveurs de la base de test
  assert.equal(wallet(BOB).balance, 5000, "une dette effacée n'est plus recouvrée");
  assert.equal(wallet(ALICE).balance, 0);
});

test("avis privés : chaque créancier ne voit que sa propre perte", () => {
  reset();
  setWallet(BOB, 100);
  acceptedInvoice(ALICE, BOB, 1000, T0 - DAY);
  acceptedInvoice(CARL, BOB, 700, T0);
  const r = bk.declareBankruptcy({ guildId: G, userId: BOB.id, now: T0 });
  const notices = bk.bankruptcyNotices(r, "Serveur test");
  const alice = notices.find((n) => n.userId === ALICE.id).content;
  const carl = notices.find((n) => n.userId === CARL.id).content;
  assert.match(alice, /100 PND\*\* saisis/);
  assert.match(alice, /900 PND\*\* effacés/);
  assert.doesNotMatch(alice, /700/);
  assert.match(carl, /700 PND\*\* effacés et perdus/);
  assert.ok(notices.some((n) => n.userId === BOB.id && /ni prêt, ni facture émise, ni mise/.test(n.content)));
  assert.ok(!notices.some((n) => /FWU/.test(n.content)));
});

test("journal public : la catégorie faillites est comptée sans identifiant", () => {
  reset();
  setWallet(BOB, 100);
  acceptedInvoice(ALICE, BOB, 1000, Date.now() - DAY);
  bk.declareBankruptcy({ guildId: G, userId: BOB.id });
  const [day] = inv.publicDailyTotals(G);
  assert.equal(day.faillites, 200, "100 saisis + 100 reçus");
  assert.ok(!JSON.stringify(day).includes(BOB.id));
});

test("commande : compensation réservée à l'OWNER configuré, confirmation liée à l'auteur", async () => {
  reset();
  const replies = [];
  const command = (sub, who, options = {}) => ({
    commandName: "faillite", guild: { id: G, ownerId: who.id, name: "Test" }, guildId: G, user: who, isChatInputCommand: () => true, isButton: () => false,
    options: { getSubcommand: () => sub, getBoolean: (n) => options[n] ?? null },
    reply: async (p) => { replies.push(p); },
  });
  await bk.handleBankruptcyInteraction(command("compensation", BOB, { actif: true }));
  assert.match(replies.at(-1).content, /Seul l'OWNER/, "le propriétaire du serveur n'est pas l'OWNER");
  assert.equal(state.compensationEnabled(G), false);
  await bk.handleBankruptcyInteraction(command("compensation", { id: OWNER }, { actif: true }));
  assert.equal(state.compensationEnabled(G), true);
  state.setCompensation(G, false, OWNER);

  setWallet(BOB, 100);
  acceptedInvoice(ALICE, BOB, 1000);
  await bk.handleBankruptcyInteraction(command("declarer", BOB));
  assert.equal(replies.at(-1).ephemeral, true);
  assert.match(replies.at(-1).content, /perdu pour tes créanciers/);
  assert.equal(state.activeBankruptcy(G, BOB.id), null, "rien n'est prononcé sans confirmation");

  const calls = [];
  const notified = [];
  const press = (who, action) => bk.handleBankruptcyInteraction({
    customId: `faillite:${action}:${BOB.id}`, guildId: G, guild: { name: "Test" }, user: who, isButton: () => true, client: {},
    reply: async (p) => calls.push(["reply", p]), update: async (p) => calls.push(["update", p]),
  }, { notify: async (_c, r) => { notified.push(r); } });
  await press(ALICE, "confirm");
  assert.match(calls.at(-1)[1].content, /Seul l'auteur/);
  await press(BOB, "cancel");
  assert.equal(state.activeBankruptcy(G, BOB.id), null);
  await press(BOB, "confirm");
  assert.ok(state.activeBankruptcy(G, BOB.id));
  assert.equal(notified.length, 1);
  await press(BOB, "confirm");
  assert.match(calls.at(-1)[1].content, /déjà en faillite/, "un second clic ne prononce rien");
});

test("pendant une faillite, /pret demander et /duel sont refusés par les commandes elles-mêmes", async () => {
  reset();
  const { handleFiscInteraction } = await import("./fisc.js");
  acceptedInvoice(ALICE, BOB, 1000, Date.now() - DAY);
  bk.declareBankruptcy({ guildId: G, userId: BOB.id });
  const replies = [];
  const command = (commandName, sub, who, options = {}) => ({
    commandName, guild: { id: G }, guildId: G, user: who, isChatInputCommand: () => true, isButton: () => false,
    options: { getSubcommand: () => sub, getInteger: (n) => options[n] ?? null, getUser: (n) => options[n] ?? null, getString: (n) => options[n] ?? null },
    reply: async (p) => { replies.push(p); },
  });
  await handleFiscInteraction(command("pret", "demander", BOB, { montant: 500 }));
  assert.match(replies.at(-1).content, /faillite/);
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM fisc_loans WHERE guild_id=? AND status='active'").get(G).n), 0);
  setWallet(ALICE, 1000);
  await handleFiscInteraction(command("duel", null, ALICE, { membre: BOB, mise: 100 }));
  assert.match(replies.at(-1).content, /en faillite/, "on ne peut pas défier un membre en faillite");
  await handleFiscInteraction(command("duel", null, BOB, { membre: ALICE, mise: 100 }));
  assert.match(replies.at(-1).content, /faillite/);
});

// ——— Audit de finalisation (10/12, §8) ———

test("déclenchements simultanés : faillite volontaire et automatique au même instant, une seule est créée", async () => {
  reset();
  acceptedInvoice(ALICE, BOB, 1000, T0);
  setWallet(BOB, 0);
  const at = T0 + 14 * DAY;
  const before = totalMoney();
  const results = await Promise.allSettled([
    Promise.resolve().then(() => bk.declareBankruptcy({ guildId: G, userId: BOB.id, now: at })),
    Promise.resolve().then(() => bk.runAutoBankruptcies(at, { isAllowedGuild: (id) => id === G })),
    Promise.resolve().then(() => bk.declareBankruptcy({ guildId: G, userId: BOB.id, now: at })),
  ]);
  const count = Number(db.prepare("SELECT COUNT(*) AS n FROM fisc_bankruptcies WHERE guild_id=? AND user_id=?").get(G, BOB.id).n);
  assert.equal(count, 1, "une seule faillite enregistrée");
  assert.equal(results.filter((r) => r.status === "rejected").length >= 1, true, "les doublons sont refusés");
  assert.equal(totalMoney(), before, "aucun PND créé");
  assert.equal(negatives(), 0);
});

test("en faillite, accepter une facture est refusé ; elle reste en attente et peut être acceptée après la faillite", () => {
  reset();
  db.prepare("INSERT INTO fisc_bankruptcies(guild_id,user_id,kind,started_at,ends_at) VALUES(?,?,'voluntary',?,?)").run(G, BOB.id, T0 - DAY, T0 + 2 * DAY);
  const f = inv.issueInvoice({ guildId: G, issuer: ALICE, debtor: BOB, amount: 500, reason: "Travaux", days: 3, now: T0 });
  assert.throws(() => inv.answerInvoice({ guildId: G, id: f.id, actorId: BOB.id, answer: "accept", now: T0 + DAY }), /faillite.*reste en attente/);
  assert.equal(inv.invoiceById(G, f.id).status, "pending", "rien n'est supprimé");
  const accepted = inv.answerInvoice({ guildId: G, id: f.id, actorId: BOB.id, answer: "accept", now: T0 + 3 * DAY });
  assert.equal(accepted.status, "accepted", "faillite terminée avant l'expiration : acceptation possible");

  const g = inv.issueInvoice({ guildId: G, issuer: CARL, debtor: BOB, amount: 500, reason: "Travaux", days: 3, now: T0 });
  db.prepare("INSERT INTO fisc_bankruptcies(guild_id,user_id,kind,started_at,ends_at) VALUES(?,?,'voluntary',?,?)").run(G, BOB.id, T0 + 4 * DAY, T0 + 11 * DAY);
  assert.equal(inv.answerInvoice({ guildId: G, id: g.id, actorId: BOB.id, answer: "refuse", now: T0 + 5 * DAY }).status, "refused", "refuser reste possible en faillite");
});
