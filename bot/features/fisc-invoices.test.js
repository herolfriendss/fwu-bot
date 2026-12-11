import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "fwu-invoices-")), "db.sqlite");
const { db } = await import("../database.js");
const cfg = await import("./fisc-config.js");
const inv = await import("./fisc-invoices.js");
let guildSeq = 100;
let G = "900000000000000100";
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 10, 12);
const user = (id, username, avatar = `av${id}`) => ({ id, username, globalName: null, avatar, bot: false, createdTimestamp: T0 - 400 * DAY });
const ALICE = user("900000000000000111", "alice");
const BOB = user("900000000000000112", "bob");
const CARL = user("900000000000000113", "carl");
const setWallet = (u, balance, bank = 0) => db.prepare("INSERT INTO wallets(guild_id,user_id,balance,bank) VALUES(?,?,?,?) ON CONFLICT(guild_id,user_id) DO UPDATE SET balance=excluded.balance, bank=excluded.bank").run(G, u.id, balance, bank);
const wallet = (u) => ({ ...(db.prepare("SELECT balance, bank FROM wallets WHERE guild_id=? AND user_id=?").get(G, u.id) ?? { balance: 0, bank: 0 }) });
const issue = (over = {}) => inv.issueInvoice({ guildId: G, issuer: ALICE, debtor: BOB, amount: 1000, reason: "Peinture du salon", days: 3, now: T0, ...over });
// Le journal est en ajout seul (déclencheur SQLite) : chaque test travaille sur son propre serveur.
const reset = () => { guildSeq += 1; G = `900000000000000${guildSeq}`; };
const totalMoney = () => Number(db.prepare("SELECT COALESCE(SUM(balance+bank),0) AS n FROM wallets WHERE guild_id=?").get(G).n) + cfg.treasury(G);

test("anti-abus : soi-même, bot, double compte, montant, échéance, motif", () => {
  reset();
  assert.throws(() => issue({ debtor: ALICE }), /toi-même/);
  assert.throws(() => issue({ debtor: { ...BOB, bot: true } }), /bot/);
  assert.throws(() => issue({ debtor: user("900000000000000119", "alice", ALICE.avatar) }), /double compte/);
  assert.throws(() => issue({ amount: 0 }), /Montant/);
  assert.throws(() => issue({ amount: 50_001 }), /Montant/, "plafond F-5 de 50 000 PND");
  assert.throws(() => issue({ amount: 12.5 }), /Montant/);
  assert.equal(issue({ amount: 50_000 }).amount, 50_000, "le plafond lui-même est accepté");
  assert.throws(() => issue({ days: 0 }), /Échéance/);
  assert.throws(() => issue({ days: 15 }), /Échéance/);
  assert.throws(() => issue({ reason: "  " }), /Motif/);
  assert.throws(() => issue({ canIssue: () => "Tu es en faillite." }), /faillite/);
});

test("double compte : simple ressemblance de nom insuffisante, même photo et nom proche refusés", () => {
  assert.equal(inv.looksLikeSameOwner(ALICE, BOB, T0), false);
  assert.equal(inv.looksLikeSameOwner(ALICE, user("1", "alice2"), T0), false, "nom proche seul : 40 < 50");
  assert.equal(inv.looksLikeSameOwner(ALICE, user("1", "zzz", ALICE.avatar), T0), true, "même photo de profil : 60");
});

test("au plus 3 factures en attente par paire, blocage par le destinataire", () => {
  reset();
  issue(); issue(); issue();
  assert.throws(() => issue(), /3 factures en attente/);
  assert.equal(issue({ debtor: CARL }).debtor_id, CARL.id, "la limite est par destinataire");
  inv.setBlock(G, BOB.id, ALICE.id, true, T0);
  db.prepare("DELETE FROM fisc_invoices WHERE guild_id=?").run(G);
  assert.throws(() => issue(), /n'accepte plus/);
  inv.setBlock(G, BOB.id, ALICE.id, false);
  assert.ok(issue());
});

test("une facture en attente ne coûte rien ; seul le destinataire répond ; l'échéance part de l'acceptation", () => {
  reset();
  setWallet(BOB, 5000);
  const f = issue();
  assert.equal(f.status, "pending");
  assert.equal(wallet(BOB).balance, 5000);
  assert.throws(() => inv.answerInvoice({ guildId: G, id: f.id, actorId: ALICE.id, answer: "accept" }), /destinataire/);
  assert.throws(() => inv.payInvoice({ guildId: G, id: f.id, actorId: BOB.id, now: T0 }), /pas à payer/);
  const accepted = inv.answerInvoice({ guildId: G, id: f.id, actorId: BOB.id, answer: "accept", now: T0 + DAY });
  assert.equal(accepted.status, "accepted");
  assert.equal(accepted.due_at, T0 + DAY + 3 * DAY);
  assert.throws(() => inv.answerInvoice({ guildId: G, id: f.id, actorId: BOB.id, answer: "refuse" }), /plus en attente/, "pas de double réponse");
});

test("refuser et bloquer, annulation par l'émetteur uniquement tant qu'elle est en attente", () => {
  reset();
  const f = issue();
  assert.equal(inv.answerInvoice({ guildId: G, id: f.id, actorId: BOB.id, answer: "block", now: T0 }).status, "refused");
  assert.equal(inv.isBlocked(G, BOB.id, ALICE.id), true);
  inv.setBlock(G, BOB.id, ALICE.id, false);
  const g = issue();
  assert.throws(() => inv.cancelInvoice({ guildId: G, id: g.id, actorId: BOB.id }), /introuvable/);
  assert.equal(inv.cancelInvoice({ guildId: G, id: g.id, actorId: ALICE.id, now: T0 }).status, "cancelled");
  assert.throws(() => inv.cancelInvoice({ guildId: G, id: g.id, actorId: ALICE.id }), /en attente/);
});

test("paiement atomique : débit, crédit, impôt sur les transferts vers la caisse, journal", () => {
  reset();
  cfg.saveFiscConfig(G, { transferRate: 5 }, "t");
  setWallet(BOB, 3000);
  const f = issue();
  inv.answerInvoice({ guildId: G, id: f.id, actorId: BOB.id, answer: "accept", now: T0 });
  const before = totalMoney();
  const paid = inv.payInvoice({ guildId: G, id: f.id, actorId: BOB.id, now: T0 + DAY });
  assert.equal(paid.status, "paid");
  assert.equal(wallet(BOB).balance, 2000);
  assert.equal(wallet(ALICE).balance, 950);
  assert.equal(cfg.treasury(G), 50);
  assert.equal(totalMoney(), before, "aucun PND créé ni détruit");
  const reasons = db.prepare("SELECT reason, delta FROM economy_ledger WHERE guild_id=? ORDER BY id").all(G).map((r) => `${r.reason}:${r.delta}`);
  assert.deepEqual(reasons, ["invoice_paid:-1000", "invoice_received:950"]);
});

test("pas de double paiement : un second appel échoue sans rien débiter", () => {
  reset();
  setWallet(BOB, 5000);
  const f = issue();
  inv.answerInvoice({ guildId: G, id: f.id, actorId: BOB.id, answer: "accept", now: T0 });
  inv.payInvoice({ guildId: G, id: f.id, actorId: BOB.id, now: T0 });
  assert.throws(() => inv.payInvoice({ guildId: G, id: f.id, actorId: BOB.id, now: T0 }), /déjà payée/);
  assert.equal(wallet(BOB).balance, 4000);
  assert.equal(wallet(ALICE).balance, 1000);
});

test("paiements concurrents : des appels répétés ne versent jamais plus que le dû", async () => {
  reset();
  setWallet(BOB, 10_000);
  const f = issue({ amount: 2500 });
  inv.answerInvoice({ guildId: G, id: f.id, actorId: BOB.id, answer: "accept", now: T0 });
  const results = await Promise.allSettled(Array.from({ length: 8 }, () => Promise.resolve().then(() => inv.payInvoice({ guildId: G, id: f.id, actorId: BOB.id, amount: 1000, now: T0 }))));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 3, "1000 + 1000 + 500");
  assert.equal(wallet(BOB).balance, 7500);
  assert.equal(wallet(ALICE).balance, 2500);
  assert.equal(inv.invoiceById(G, f.id).status, "paid");
});

test("solde insuffisant : rien ne bouge, la facture reste due", () => {
  reset();
  setWallet(BOB, 300);
  const f = issue();
  inv.answerInvoice({ guildId: G, id: f.id, actorId: BOB.id, answer: "accept", now: T0 });
  assert.throws(() => inv.payInvoice({ guildId: G, id: f.id, actorId: BOB.id, now: T0 }), /insuffisant/);
  assert.equal(wallet(BOB).balance, 300);
  assert.equal(inv.invoiceById(G, f.id).owed, 1000);
  const partial = inv.payInvoice({ guildId: G, id: f.id, actorId: BOB.id, amount: 300, now: T0 });
  assert.equal(partial.owed, 700);
  assert.equal(partial.status, "accepted");
  assert.equal(wallet(BOB).balance, 0);
  assert.throws(() => inv.payInvoice({ guildId: G, id: f.id, actorId: ALICE.id, now: T0 }), /introuvable/, "seul le débiteur paie");
});

test("recouvrement : pénalité unique de 5 % à la caisse, créancier servi d'abord, jamais de solde négatif", () => {
  reset();
  setWallet(BOB, 400, 200);
  const f = issue();
  inv.answerInvoice({ guildId: G, id: f.id, actorId: BOB.id, answer: "accept", now: T0 });
  assert.equal(inv.runInvoiceCollection(T0 + 2 * DAY), 0, "rien avant l'échéance");
  const before = totalMoney();
  assert.equal(inv.runInvoiceCollection(T0 + 3 * DAY), 600);
  let row = inv.invoiceById(G, f.id);
  assert.equal(row.status, "defaulted");
  assert.equal(row.penalty_owed, 50);
  assert.equal(row.owed, 400);
  assert.deepEqual(wallet(BOB), { balance: 0, bank: 0 });
  assert.equal(wallet(ALICE).balance, 600);
  assert.equal(cfg.treasury(G), 0, "la pénalité attend que le créancier soit payé");
  assert.equal(totalMoney(), before);
  // Nouveau passage sans argent : rien, et la pénalité n'est pas réappliquée.
  inv.runInvoiceCollection(T0 + 4 * DAY);
  assert.equal(inv.invoiceById(G, f.id).penalty_owed, 50);
  setWallet(BOB, 1000);
  inv.runInvoiceCollection(T0 + 5 * DAY);
  row = inv.invoiceById(G, f.id);
  assert.equal(row.status, "paid");
  assert.equal(wallet(BOB).balance, 550);
  assert.equal(wallet(ALICE).balance, 1000);
  assert.equal(cfg.treasury(G), 50);
});

test("journal : mouvements personnels et totaux publics anonymes par catégorie", () => {
  reset();
  setWallet(BOB, 5000);
  const f = issue();
  inv.answerInvoice({ guildId: G, id: f.id, actorId: BOB.id, answer: "accept", now: Date.now() });
  inv.payInvoice({ guildId: G, id: f.id, actorId: BOB.id });
  assert.equal(inv.ledgerOf(G, BOB.id)[0].reason, "invoice_paid");
  const totals = inv.publicDailyTotals(G);
  assert.equal(totals.length, 1);
  assert.equal(totals[0].factures, 2000);
  assert.ok(!JSON.stringify(totals).includes(BOB.id) && !JSON.stringify(totals).includes(ALICE.id), "aucun identifiant de membre");
});

test("commande : le journal d'un autre membre est réservé au staff, la réponse est toujours envoyée", async () => {
  reset();
  const replies = [];
  const make = (sub, options = {}, staff = false) => ({
    commandName: "facture", guild: { id: G }, guildId: G, user: ALICE, member: {}, isChatInputCommand: () => true, isButton: () => false,
    memberPermissions: { has: () => staff },
    options: { getSubcommand: () => sub, getUser: (n) => options[n] ?? null, getInteger: (n) => options[n] ?? null, getString: (n) => options[n] ?? null },
    reply: async (p) => { replies.push(p); },
  });
  await inv.handleInvoiceInteraction(make("journal", { membre: BOB }));
  assert.match(replies.at(-1).content, /staff/);
  assert.equal(replies.at(-1).ephemeral, true);
  await inv.handleInvoiceInteraction(make("journal", { membre: BOB }, true));
  assert.match(replies.at(-1).content, /Mouvements/);
  await inv.handleInvoiceInteraction(make("emettre", { membre: BOB, montant: 200, motif: "Café" }));
  assert.equal(replies.at(-1).ephemeral, false);
  assert.deepEqual(replies.at(-1).allowedMentions, { users: [BOB.id] });
  assert.equal(replies.at(-1).components.length, 1);
});

test("boutons : seul le destinataire accepte, puis les boutons sont désactivés", async () => {
  reset();
  const f = issue();
  const calls = [];
  const press = (who, action) => inv.handleInvoiceInteraction({
    customId: `facture:${action}:${f.id}`, guildId: G, user: who, isButton: () => true,
    reply: async (p) => calls.push(["reply", p]), update: async (p) => calls.push(["update", p]), followUp: async (p) => calls.push(["followUp", p]),
  });
  assert.equal(await press(ALICE, "accept"), true);
  assert.match(calls.at(-1)[1].content, /destinataire/);
  await press(BOB, "accept");
  assert.equal(inv.invoiceById(G, f.id).status, "accepted");
  assert.ok(calls.some(([k]) => k === "update"));
  await press(BOB, "refuse");
  assert.match(calls.at(-1)[1].content, /plus en attente/);
});

// ——— Audit de finalisation (10/12, §8) : cas limites demandés par l'OWNER ———

test("facture annulée ou refusée : impossible à payer, rien n'est débité", () => {
  reset();
  setWallet(BOB, 5000);
  const cancelled = issue();
  inv.cancelInvoice({ guildId: G, id: cancelled.id, actorId: ALICE.id, now: T0 });
  assert.throws(() => inv.answerInvoice({ guildId: G, id: cancelled.id, actorId: BOB.id, answer: "accept", now: T0 }), /plus en attente/);
  assert.throws(() => inv.payInvoice({ guildId: G, id: cancelled.id, actorId: BOB.id, now: T0 }), /pas à payer/);
  const refused = issue();
  inv.answerInvoice({ guildId: G, id: refused.id, actorId: BOB.id, answer: "refuse", now: T0 });
  assert.throws(() => inv.payInvoice({ guildId: G, id: refused.id, actorId: BOB.id, now: T0 }), /pas à payer/);
  assert.throws(() => inv.cancelInvoice({ guildId: G, id: refused.id, actorId: ALICE.id, now: T0 }), /en attente/);
  assert.equal(wallet(BOB).balance, 5000);
  assert.equal(wallet(ALICE).balance, 0);
});

test("expiration à 7 jours : sans débit ni pénalité, conservée, ni acceptable ni payable, rejouable sans effet", () => {
  reset();
  setWallet(BOB, 5000);
  const f = issue();
  const money = totalMoney();
  assert.equal(inv.expirePendingInvoices(T0 + 7 * DAY - 1), 0, "pas avant 7 jours");
  inv.runInvoiceCollection(T0 + 60 * DAY);
  assert.equal(inv.invoiceById(G, f.id).status, "pending", "le recouvrement ne touche jamais une facture non acceptée");
  assert.ok(inv.expirePendingInvoices(T0 + 7 * DAY) >= 1);
  const expired = inv.invoiceById(G, f.id);
  assert.equal(expired.status, "expired", "conservée dans l'historique, pas supprimée");
  assert.equal(expired.closed_at, T0 + 7 * DAY);
  inv.expirePendingInvoices(T0 + 8 * DAY); // redémarrage : la tâche horaire repasse
  assert.deepEqual({ ...inv.invoiceById(G, f.id) }, { ...expired }, "redémarrage : rien n'est rejoué");
  assert.throws(() => inv.answerInvoice({ guildId: G, id: f.id, actorId: BOB.id, answer: "accept", now: T0 + 8 * DAY }), /expiré/);
  assert.throws(() => inv.payInvoice({ guildId: G, id: f.id, actorId: BOB.id, now: T0 + 8 * DAY }), /pas à payer/);
  assert.throws(() => inv.cancelInvoice({ guildId: G, id: f.id, actorId: ALICE.id, now: T0 + 8 * DAY }), /en attente/);
  assert.equal(totalMoney(), money);
  assert.deepEqual(wallet(BOB), { balance: 5000, bank: 0 });
  assert.equal(issue({ now: T0 + 8 * DAY }).status, "pending", "une facture expirée ne compte plus dans la limite de 3");
});

test("expiration sans passage horaire : une réponse après 7 jours expire la facture au lieu de l'accepter", () => {
  reset();
  const f = issue();
  assert.throws(() => inv.answerInvoice({ guildId: G, id: f.id, actorId: BOB.id, answer: "accept", now: T0 + 7 * DAY }), /expiré/);
  assert.equal(inv.invoiceById(G, f.id).status, "expired");
});

test("avis d'expiration : émetteur et destinataire prévenus une seule fois, même après un redémarrage", async () => {
  reset();
  const f = issue();
  inv.expirePendingInvoices(T0 + 7 * DAY);
  const dms = [];
  const failing = new Set();
  const client = {
    guilds: { cache: new Map([[G, { name: "Serveur test" }]]) },
    users: { fetch: async (id) => ({ send: async (p) => { if (failing.has(id)) throw new Error("MP fermés"); dms.push([id, p]); } }) },
  };
  const errors = [];
  const only = { isAllowedGuild: (id) => id === G, record: (code) => errors.push(code), now: T0 + 7 * DAY };
  failing.add(BOB.id);
  await inv.sendExpiryNotices(client, only);
  assert.deepEqual(dms.map(([id]) => id), [ALICE.id], "l'émetteur est prévenu");
  assert.match(dms[0][1].content, new RegExp(`#${f.id}.*expiré.*Rien n'a été débité`));
  assert.deepEqual(dms[0][1].allowedMentions, { parse: [] }, "aucune mention");
  assert.deepEqual(errors, ["fisc_job_error"], "MP fermé : signalé, l'expiration reste acquise");
  failing.clear();
  await inv.sendExpiryNotices(client, only);
  assert.equal(dms.length, 1, "pas de second envoi");
  assert.ok(inv.invoiceById(G, f.id).expiry_notified_at);
});

test("échec en cours de transaction : le débit du débiteur est annulé avec le reste", () => {
  reset();
  setWallet(BOB, 5000);
  const f = issue();
  inv.answerInvoice({ guildId: G, id: f.id, actorId: BOB.id, answer: "accept", now: T0 });
  const before = totalMoney();
  // Simule une panne après le débit : la facture disparaît entre la lecture et la mise à jour.
  db.exec("CREATE TEMP TRIGGER fisc_test_fail BEFORE UPDATE OF owed ON fisc_invoices BEGIN SELECT RAISE(ABORT, 'panne simulée'); END");
  try {
    assert.throws(() => inv.payInvoice({ guildId: G, id: f.id, actorId: BOB.id, now: T0 }), /panne simulée/);
  } finally {
    db.exec("DROP TRIGGER fisc_test_fail");
  }
  assert.equal(wallet(BOB).balance, 5000, "débit annulé");
  assert.equal(wallet(ALICE).balance, 0, "aucun crédit");
  assert.equal(totalMoney(), before, "aucun PND créé ni perdu");
  assert.equal(inv.invoiceById(G, f.id).owed, 1000);
  assert.equal(inv.ledgerOf(G, BOB.id).filter((r) => r.reason === "invoice_paid").length, 0, "aucune ligne de journal orpheline");
  assert.equal(inv.payInvoice({ guildId: G, id: f.id, actorId: BOB.id, now: T0 }).status, "paid", "reprise normale après l'erreur");
});

test("redémarrage : relancer le recouvrement à la même heure ne pénalise ni ne prélève deux fois", () => {
  reset();
  setWallet(BOB, 400);
  const f = issue();
  inv.answerInvoice({ guildId: G, id: f.id, actorId: BOB.id, answer: "accept", now: T0 });
  const due = T0 + 3 * DAY;
  inv.runInvoiceCollection(due);
  const once = { ...inv.invoiceById(G, f.id) };
  const total = totalMoney();
  inv.runInvoiceCollection(due); // le processus redémarre et rejoue la tâche horaire
  inv.runInvoiceCollection(due + 1);
  const twice = { ...inv.invoiceById(G, f.id) };
  assert.equal(once.penalty_owed + 400, Math.ceil(1000 * 0.05) + 400, "pénalité appliquée une seule fois");
  assert.deepEqual([twice.owed, twice.penalty_owed, twice.penalized], [once.owed, once.penalty_owed, 1]);
  assert.equal(totalMoney(), total);
  assert.equal(wallet(BOB).balance, 0);
});
