// LE FISC — factures entre membres (décision OWNER du 10/12 : F-1 B, F-2 B, F-4 B, F-5 ; décision 159).
//
// Règles validées :
//  • tout membre peut facturer un autre membre ; une facture ne coûte rien tant qu'elle n'est pas acceptée ;
//  • au plus 3 factures en attente par émetteur et par destinataire ; le destinataire peut bloquer un émetteur ;
//  • montant de 1 à 50 000 PND ; échéance de 1 à 14 jours, comptée à partir de l'acceptation ;
//  • pas de facture à soi-même, à un bot, ni à un compte qui ressemble fortement à l'émetteur (double compte) ;
//  • impayée à l'échéance : pénalité unique de 5 %, puis prélèvement automatique de ce qui est disponible,
//    comme les prêts ; jamais de solde négatif ;
//  • une facture non acceptée expire au bout de 7 jours, sans débit ni pénalité ; émetteur et destinataire
//    sont prévenus ; elle reste dans l'historique (décision OWNER 166) ;
//  • un membre en faillite ne peut pas accepter de facture ; elle reste en attente (décision OWNER 166) ;
//  • chaque mouvement passe par economy_ledger (journal) dans une transaction SQLite (BEGIN IMMEDIATE).
//
// Paiement : le créancier reçoit le montant moins l'impôt sur les transferts éventuel (comme /pay) ; la
// pénalité de retard va à la caisse du serveur (comme pour les prêts) et n'est prélevée qu'après le montant dû
// au créancier. Une facture ne peut être payée qu'une fois : chaque débit est conditionné, dans la même
// transaction, à l'état et au reste dû de la facture.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } from "discord.js";
import { db, transaction } from "../database.js";
import { changeTreasury, transferTax } from "./fisc-config.js";
import { move, seize } from "./fisc.js";
import { ALT, scoreAgainst } from "../guard/alt-detect.js";
import { bankruptcyRefusal } from "./fisc-bankruptcy-state.js";

export const INVOICE_RULES = Object.freeze({ min: 1, max: 50_000, minDays: 1, maxDays: 14, maxPendingPerPair: 3, penalty: 5, reasonMax: 200, pendingDays: 7 });
const PENDING_MS = INVOICE_RULES.pendingDays * 86_400_000;
export const INVOICE_PREFIX = "facture";
export const INVOICE_COMMANDS = new Set(["facture"]);
const fmt = (n) => `${Number(n).toLocaleString("fr-FR")} PND`;

db.exec(`
  CREATE TABLE IF NOT EXISTS fisc_invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, issuer_id TEXT NOT NULL, debtor_id TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK(amount > 0), owed INTEGER NOT NULL CHECK(owed >= 0), reason TEXT NOT NULL,
    days INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending'
      CHECK(status IN ('pending','accepted','defaulted','paid','refused','cancelled','written_off','expired')),
    penalized INTEGER NOT NULL DEFAULT 0, penalty_owed INTEGER NOT NULL DEFAULT 0 CHECK(penalty_owed >= 0),
    created_at INTEGER NOT NULL, accepted_at INTEGER, due_at INTEGER, closed_at INTEGER, updated_at INTEGER NOT NULL,
    expiry_notified_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS fisc_invoices_debtor_idx ON fisc_invoices(guild_id, debtor_id, status);
  CREATE INDEX IF NOT EXISTS fisc_invoices_issuer_idx ON fisc_invoices(guild_id, issuer_id, status);
  CREATE INDEX IF NOT EXISTS fisc_invoices_due_idx ON fisc_invoices(status, due_at);
  CREATE TABLE IF NOT EXISTS fisc_invoice_blocks (
    guild_id TEXT NOT NULL, debtor_id TEXT NOT NULL, issuer_id TEXT NOT NULL, created_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, debtor_id, issuer_id)
  );
`);

// Migration (décision 166) : une base créée avant l'expiration n'accepte pas le statut 'expired' (contrainte
// CHECK, non modifiable en SQLite). La table est recopiée telle quelle, sans perte, dans une transaction.
const invoiceTableSql = String(db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='fisc_invoices'").get()?.sql ?? "");
if (!invoiceTableSql.includes("'expired'")) {
  transaction(() => {
    const columns = db.prepare("PRAGMA table_info(fisc_invoices)").all().map((c) => c.name).join(",");
    db.exec("ALTER TABLE fisc_invoices RENAME TO fisc_invoices_before_expiry");
    db.exec(invoiceTableSql.replace(/CREATE TABLE "?fisc_invoices"?/, "CREATE TABLE fisc_invoices")
      .replace("'written_off')", "'written_off','expired')")
      .replace(/\)\s*$/, ", expiry_notified_at INTEGER)"));
    db.exec(`INSERT INTO fisc_invoices(${columns}) SELECT ${columns} FROM fisc_invoices_before_expiry`);
    db.exec("DROP TABLE fisc_invoices_before_expiry");
    db.exec(`CREATE INDEX IF NOT EXISTS fisc_invoices_debtor_idx ON fisc_invoices(guild_id, debtor_id, status);
      CREATE INDEX IF NOT EXISTS fisc_invoices_issuer_idx ON fisc_invoices(guild_id, issuer_id, status);
      CREATE INDEX IF NOT EXISTS fisc_invoices_due_idx ON fisc_invoices(status, due_at);`);
  });
}

const plain = (user) => ({ id: user.id, username: user.username ?? "", globalName: user.globalName ?? null, avatar: user.avatar ?? null, createdTimestamp: user.createdTimestamp ?? null });

/** Pur : les deux comptes se ressemblent-ils autant qu'un double compte détecté par /doublecompte ? */
export function looksLikeSameOwner(a, b, now = Date.now()) {
  if (!a || !b) return false;
  return scoreAgainst(plain(a), plain(b), now).score >= ALT.threshold;
}

export function invoiceById(guildId, id) {
  return db.prepare("SELECT * FROM fisc_invoices WHERE guild_id=? AND id=?").get(String(guildId), Number(id)) ?? null;
}

export function isBlocked(guildId, debtorId, issuerId) {
  return Boolean(db.prepare("SELECT 1 FROM fisc_invoice_blocks WHERE guild_id=? AND debtor_id=? AND issuer_id=?").get(String(guildId), String(debtorId), String(issuerId)));
}

export function setBlock(guildId, debtorId, issuerId, blocked, now = Date.now()) {
  if (blocked) db.prepare("INSERT OR IGNORE INTO fisc_invoice_blocks(guild_id,debtor_id,issuer_id,created_at) VALUES(?,?,?,?)").run(String(guildId), String(debtorId), String(issuerId), now);
  else db.prepare("DELETE FROM fisc_invoice_blocks WHERE guild_id=? AND debtor_id=? AND issuer_id=?").run(String(guildId), String(debtorId), String(issuerId));
}

/**
 * Émet une facture. `issuer` et `debtor` sont des utilisateurs Discord (id, bot, username, avatar…).
 * `canIssue(issuerId)` rend un message de refus ou null ; par défaut, un émetteur en faillite est refusé.
 */
export function issueInvoice({ guildId, issuer, debtor, amount, reason, days, now = Date.now(), canIssue = (issuerId) => bankruptcyRefusal(guildId, issuerId, "émettre une facture", now) }) {
  const gid = String(guildId);
  if (!issuer || !debtor) throw new Error("Membre introuvable.");
  if (debtor.id === issuer.id) throw new Error("Tu ne peux pas te facturer toi-même.");
  if (debtor.bot || issuer.bot) throw new Error("Pas de facture à un bot.");
  if (!Number.isInteger(amount) || amount < INVOICE_RULES.min || amount > INVOICE_RULES.max) throw new Error(`Montant possible : de ${fmt(INVOICE_RULES.min)} à ${fmt(INVOICE_RULES.max)}.`);
  if (!Number.isInteger(days) || days < INVOICE_RULES.minDays || days > INVOICE_RULES.maxDays) throw new Error(`Échéance : de ${INVOICE_RULES.minDays} à ${INVOICE_RULES.maxDays} jours.`);
  const text = String(reason ?? "").trim().replace(/\s+/g, " ");
  if (text.length < 3 || text.length > INVOICE_RULES.reasonMax) throw new Error(`Motif : 3 à ${INVOICE_RULES.reasonMax} caractères.`);
  if (looksLikeSameOwner(issuer, debtor, now)) throw new Error("Facture refusée : ces deux comptes se ressemblent comme un double compte.");
  const refusal = canIssue(issuer.id);
  if (refusal) throw new Error(refusal);
  return transaction(() => {
    if (isBlocked(gid, debtor.id, issuer.id)) throw new Error("Ce membre n'accepte plus tes factures.");
    const pending = Number(db.prepare("SELECT COUNT(*) AS n FROM fisc_invoices WHERE guild_id=? AND issuer_id=? AND debtor_id=? AND status='pending'").get(gid, issuer.id, debtor.id).n);
    if (pending >= INVOICE_RULES.maxPendingPerPair) throw new Error(`Déjà ${INVOICE_RULES.maxPendingPerPair} factures en attente pour ce membre.`);
    const info = db.prepare(`INSERT INTO fisc_invoices(guild_id,issuer_id,debtor_id,amount,owed,reason,days,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(gid, issuer.id, debtor.id, amount, amount, text, days, now, now);
    return invoiceById(gid, info.lastInsertRowid);
  });
}

/** Réponse du destinataire : accepter (l'échéance démarre), refuser, ou refuser et bloquer l'émetteur. */
export function answerInvoice({ guildId, id, actorId, answer, now = Date.now() }) {
  const gid = String(guildId);
  const result = transaction(() => {
    const invoice = invoiceById(gid, id);
    if (!invoice) throw new Error("Facture introuvable.");
    if (invoice.debtor_id !== String(actorId)) throw new Error("Seul le destinataire répond à cette facture.");
    if (invoice.status !== "pending") throw new Error(invoice.status === "expired" ? "Cette facture a expiré." : "Cette facture n'est plus en attente.");
    if (now >= invoice.created_at + PENDING_MS) {
      // Le passage horaire ne l'a pas encore marquée : elle est expirée quand même, quelle que soit la réponse.
      expireOne(invoice, now);
      return EXPIRED; // l'expiration est enregistrée, le refus est levé hors de la transaction
    }
    if (answer === "accept") {
      const refusal = bankruptcyRefusal(gid, invoice.debtor_id, "accepter une facture", now);
      if (refusal) throw new Error(`${refusal} La facture reste en attente jusqu'à son expiration.`);
    }
    const status = answer === "accept" ? "accepted" : "refused";
    const changed = db.prepare(`UPDATE fisc_invoices SET status=?, accepted_at=?, due_at=?, closed_at=?, updated_at=? WHERE id=? AND status='pending'`)
      .run(status, status === "accepted" ? now : null, status === "accepted" ? now + invoice.days * 86_400_000 : null, status === "refused" ? now : null, now, invoice.id);
    if (!Number(changed.changes)) throw new Error("Cette facture n'est plus en attente.");
    if (answer === "block") setBlock(gid, invoice.debtor_id, invoice.issuer_id, true, now);
    return invoiceById(gid, invoice.id);
  });
  if (result === EXPIRED) throw new Error("Cette facture a expiré.");
  return result;
}
const EXPIRED = Symbol("expired");

const expireOne = (invoice, now) => db.prepare("UPDATE fisc_invoices SET status='expired', closed_at=?, updated_at=? WHERE id=? AND status='pending'").run(now, now, invoice.id);

/**
 * Toutes les heures : les factures en attente depuis 7 jours expirent, sans débit ni pénalité.
 * Ne dépend que de la base : un redémarrage ne fait ni perdre ni répéter une expiration.
 */
export function expirePendingInvoices(now = Date.now()) {
  return transaction(() => Number(db.prepare("UPDATE fisc_invoices SET status='expired', closed_at=?, updated_at=? WHERE status='pending' AND created_at<=?").run(now, now, now - PENDING_MS).changes));
}

/** Factures expirées dont l'émetteur et le destinataire n'ont pas encore été prévenus. */
export function expiredToNotify(limit = 50) {
  return db.prepare("SELECT * FROM fisc_invoices WHERE status='expired' AND expiry_notified_at IS NULL ORDER BY id LIMIT ?").all(limit);
}

/**
 * Prévient l'émetteur et le destinataire par message privé, une seule fois par facture (marquée avant l'envoi :
 * un redémarrage ne renvoie rien). Un message privé fermé n'empêche pas l'expiration.
 */
export async function sendExpiryNotices(client, { now = Date.now(), isAllowedGuild = () => true, record = () => {} } = {}) {
  let sent = 0;
  for (const invoice of expiredToNotify()) {
    if (!isAllowedGuild(invoice.guild_id)) continue;
    const claimed = db.prepare("UPDATE fisc_invoices SET expiry_notified_at=? WHERE id=? AND expiry_notified_at IS NULL").run(now, invoice.id);
    if (!Number(claimed.changes)) continue;
    const guildName = client.guilds?.cache?.get(invoice.guild_id)?.name ?? "le serveur";
    const text = (who) => `🧾 La facture **#${invoice.id}** de **${fmt(invoice.amount)}** (${invoice.reason}) ${who} sur **${guildName}** a expiré : elle n'a pas été acceptée en ${INVOICE_RULES.pendingDays} jours. Rien n'a été débité ; elle reste dans l'historique.`;
    for (const [userId, who] of [[invoice.issuer_id, `envoyée à <@${invoice.debtor_id}>`], [invoice.debtor_id, `reçue de <@${invoice.issuer_id}>`]]) {
      const user = await client.users.fetch(userId).catch(() => null);
      const ok = user ? await user.send({ content: text(who), allowedMentions: { parse: [] } }).then(() => true, () => false) : false;
      if (ok) sent += 1; else record("fisc_job_error");
    }
  }
  return sent;
}

/** L'émetteur annule une facture encore en attente. */
export function cancelInvoice({ guildId, id, actorId, now = Date.now() }) {
  const invoice = invoiceById(guildId, id);
  if (!invoice || invoice.issuer_id !== String(actorId)) throw new Error("Facture introuvable parmi les tiennes.");
  const changed = db.prepare("UPDATE fisc_invoices SET status='cancelled', closed_at=?, updated_at=? WHERE id=? AND status='pending'").run(now, now, invoice.id);
  if (!Number(changed.changes)) throw new Error("Seule une facture en attente peut être annulée.");
  return invoiceById(guildId, invoice.id);
}

/**
 * Verse `amount` d'une facture du débiteur au créancier (le montant dû passe avant la pénalité).
 * Doit tourner dans une transaction. Retourne ce qui a été affecté { toCreditor, toPenalty }.
 */
export function applyPayment(invoice, amount, now, reason) {
  const toCreditor = Math.min(amount, invoice.owed);
  const toPenalty = Math.min(amount - toCreditor, invoice.penalty_owed);
  if (toCreditor + toPenalty <= 0) return { toCreditor: 0, toPenalty: 0 };
  const left = invoice.owed - toCreditor;
  const penaltyLeft = invoice.penalty_owed - toPenalty;
  const done = left === 0 && penaltyLeft === 0;
  // Garde contre le double paiement : l'état et le reste dû doivent être exactement ceux qu'on a lus.
  const changed = db.prepare(`UPDATE fisc_invoices SET owed=?, penalty_owed=?, status=?, closed_at=?, updated_at=?
    WHERE id=? AND owed=? AND penalty_owed=? AND status IN ('accepted','defaulted')`)
    .run(left, penaltyLeft, done ? "paid" : invoice.status, done ? now : null, now, invoice.id, invoice.owed, invoice.penalty_owed);
  if (!Number(changed.changes)) throw new Error("Cette facture vient de changer : réessaie.");
  if (toCreditor) {
    const tax = transferTax(invoice.guild_id, toCreditor);
    move(invoice.guild_id, invoice.issuer_id, toCreditor - tax, `${reason}_received`);
    if (tax > 0) changeTreasury(invoice.guild_id, tax);
  }
  if (toPenalty) changeTreasury(invoice.guild_id, toPenalty);
  return { toCreditor, toPenalty };
}

/** Le débiteur paie (tout par défaut) depuis son portefeuille. Jamais de solde négatif. */
export function payInvoice({ guildId, id, actorId, amount = null, now = Date.now() }) {
  const gid = String(guildId);
  return transaction(() => {
    const invoice = invoiceById(gid, id);
    if (!invoice || invoice.debtor_id !== String(actorId)) throw new Error("Facture introuvable parmi celles que tu dois.");
    if (!["accepted", "defaulted"].includes(invoice.status)) throw new Error(invoice.status === "paid" ? "Cette facture est déjà payée." : "Cette facture n'est pas à payer.");
    const due = invoice.owed + invoice.penalty_owed;
    const wanted = amount === null ? due : Math.min(due, amount);
    if (!Number.isInteger(wanted) || wanted <= 0) throw new Error("Montant invalide.");
    move(gid, invoice.debtor_id, -wanted, "invoice_paid"); // échoue si le portefeuille ne suffit pas
    applyPayment(invoice, wanted, now, "invoice");
    return invoiceById(gid, invoice.id);
  });
}

/** Toutes les heures : pénalité unique à l'échéance, puis prélèvement de ce qui est disponible. */
export function runInvoiceCollection(now = Date.now()) {
  let collected = 0;
  for (const due of db.prepare("SELECT id, guild_id FROM fisc_invoices WHERE status IN ('accepted','defaulted') AND due_at <= ?").all(now)) {
    collected += transaction(() => {
      let invoice = invoiceById(due.guild_id, due.id);
      if (!invoice || !["accepted", "defaulted"].includes(invoice.status)) return 0;
      if (!invoice.penalized) {
        const penalty = Math.ceil((invoice.owed * INVOICE_RULES.penalty) / 100);
        db.prepare("UPDATE fisc_invoices SET penalized=1, penalty_owed=penalty_owed+?, status='defaulted', updated_at=? WHERE id=? AND penalized=0").run(penalty, now, invoice.id);
        invoice = invoiceById(due.guild_id, due.id);
      }
      const total = invoice.owed + invoice.penalty_owed;
      const taken = seize(invoice.guild_id, invoice.debtor_id, total, "invoice_collected");
      if (taken > 0) applyPayment(invoice, taken, now, "invoice_collected");
      return taken;
    });
  }
  return collected;
}

export function invoicesOf(guildId, userId) {
  return db.prepare(`SELECT * FROM fisc_invoices WHERE guild_id=? AND (issuer_id=? OR debtor_id=?) AND status IN ('pending','accepted','defaulted')
    ORDER BY id DESC LIMIT 20`).all(String(guildId), String(userId), String(userId));
}

// ------------------------------------------------------------------ journal (F-4 B)
const CATEGORIES = Object.freeze({
  impots: ["wealth_tax", "wealth_tax_bank"],
  prets: ["loan_granted", "loan_repaid", "loan_collected", "loan_collected_bank"],
  factures: ["invoice_paid", "invoice_received", "invoice_collected", "invoice_collected_bank", "invoice_collected_received"],
  faillites: ["bankruptcy_seized", "bankruptcy_seized_bank", "bankruptcy_seized_received", "bankruptcy_compensation"],
});

/** Mouvements d'un membre : visibles par lui-même, ou par le staff. */
export function ledgerOf(guildId, userId, limit = 15) {
  return db.prepare("SELECT delta, reason, created_at FROM economy_ledger WHERE guild_id=? AND user_id=? ORDER BY id DESC LIMIT ?").all(String(guildId), String(userId), limit);
}

/** Journal public anonymisé : totaux par jour et par catégorie, sans aucun identifiant de membre. */
export function publicDailyTotals(guildId, days = 7, now = Date.now()) {
  const since = now - days * 86_400_000;
  const rows = db.prepare("SELECT reason, delta, created_at FROM economy_ledger WHERE guild_id=? AND created_at>=?").all(String(guildId), since);
  const out = new Map();
  for (const row of rows) {
    const category = Object.entries(CATEGORIES).find(([, reasons]) => reasons.includes(row.reason))?.[0];
    if (!category) continue;
    const day = new Date(Number(row.created_at)).toISOString().slice(0, 10);
    const entry = out.get(day) ?? { day, impots: 0, prets: 0, factures: 0, faillites: 0 };
    entry[category] += Math.abs(Number(row.delta));
    out.set(day, entry);
  }
  return [...out.values()].sort((a, b) => b.day.localeCompare(a.day));
}

// ------------------------------------------------------------------ Discord
const STATUS = { pending: "en attente", accepted: "acceptée", defaulted: "en retard", paid: "payée", refused: "refusée", cancelled: "annulée", written_off: "effacée", expired: "expirée" };

export function invoiceButtons(id, disabled = false) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`${INVOICE_PREFIX}:accept:${id}`).setLabel("Accepter").setStyle(ButtonStyle.Success).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`${INVOICE_PREFIX}:refuse:${id}`).setLabel("Refuser").setStyle(ButtonStyle.Secondary).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`${INVOICE_PREFIX}:block:${id}`).setLabel("Refuser et bloquer").setStyle(ButtonStyle.Danger).setDisabled(disabled),
  )];
}

function line(invoice, viewerId) {
  const role = invoice.issuer_id === viewerId ? `à <@${invoice.debtor_id}>` : `de <@${invoice.issuer_id}>`;
  const due = invoice.due_at ? ` · échéance <t:${Math.floor(invoice.due_at / 1000)}:R>` : "";
  const penalty = invoice.penalty_owed ? ` + ${fmt(invoice.penalty_owed)} de pénalité` : "";
  return `#${invoice.id} ${role} · **${fmt(invoice.owed)}**${penalty} · ${STATUS[invoice.status]}${due} · ${invoice.reason}`;
}

/** /facture … — `isStaff(member)` décide qui peut consulter le journal d'un autre membre. */
export async function handleInvoiceCommand(interaction, { isStaff = () => false, canIssue } = {}) {
  const sub = interaction.options.getSubcommand();
  const gid = interaction.guild.id;
  const me = interaction.user;
  if (sub === "emettre") {
    const debtor = interaction.options.getUser("membre", true);
    const invoice = issueInvoice({ guildId: gid, issuer: me, debtor, amount: interaction.options.getInteger("montant", true), reason: interaction.options.getString("motif", true), days: interaction.options.getInteger("jours") ?? 7, canIssue });
    return { public: true, mentions: [debtor.id], content: `🧾 <@${debtor.id}>, <@${me.id}> t'envoie la facture **#${invoice.id}** de **${fmt(invoice.amount)}** : ${invoice.reason}\nÉchéance : ${invoice.days} jour(s) après acceptation. Tant que tu n'acceptes pas, elle ne te coûte rien ; sans réponse, elle expire dans ${INVOICE_RULES.pendingDays} jours.`, components: invoiceButtons(invoice.id) };
  }
  if (sub === "accepter" || sub === "refuser") {
    const invoice = answerInvoice({ guildId: gid, id: interaction.options.getInteger("id", true), actorId: me.id, answer: sub === "accepter" ? "accept" : "refuse" });
    return invoice.status === "accepted" ? `✅ Facture #${invoice.id} acceptée : à payer avant <t:${Math.floor(invoice.due_at / 1000)}:F> (\`/facture payer\`).` : `✖️ Facture #${invoice.id} refusée.`;
  }
  if (sub === "payer") {
    const invoice = payInvoice({ guildId: gid, id: interaction.options.getInteger("id", true), actorId: me.id, amount: interaction.options.getInteger("montant") ?? null });
    return invoice.status === "paid" ? `✅ Facture #${invoice.id} entièrement payée.` : `✅ Paiement enregistré. Reste **${fmt(invoice.owed + invoice.penalty_owed)}** sur la facture #${invoice.id}.`;
  }
  if (sub === "annuler") {
    const invoice = cancelInvoice({ guildId: gid, id: interaction.options.getInteger("id", true), actorId: me.id });
    return `✅ Facture #${invoice.id} annulée.`;
  }
  if (sub === "bloquer" || sub === "debloquer") {
    const issuer = interaction.options.getUser("membre", true);
    setBlock(gid, me.id, issuer.id, sub === "bloquer");
    return sub === "bloquer" ? `🚫 <@${issuer.id}> ne peut plus te facturer.` : `✅ <@${issuer.id}> peut de nouveau te facturer.`;
  }
  if (sub === "liste") {
    const rows = invoicesOf(gid, me.id);
    return rows.length ? `🧾 **Tes factures en cours**\n${rows.map((r) => line(r, me.id)).join("\n")}` : "🧾 Aucune facture en cours.";
  }
  if (sub === "journal") {
    const target = interaction.options.getUser("membre") ?? me;
    if (target.id !== me.id && !isStaff(interaction.member)) throw new Error("Seul le staff consulte le journal d'un autre membre.");
    const rows = ledgerOf(gid, target.id);
    const totals = publicDailyTotals(gid);
    const own = rows.length ? rows.map((r) => `${r.delta > 0 ? "+" : ""}${fmt(r.delta)} · ${r.reason} · <t:${Math.floor(r.created_at / 1000)}:R>`).join("\n") : "Aucun mouvement.";
    const pub = totals.length ? totals.map((t) => `${t.day} · impôts ${fmt(t.impots)} · prêts ${fmt(t.prets)} · factures ${fmt(t.factures)} · faillites ${fmt(t.faillites)}`).join("\n") : "Aucun mouvement sur 7 jours.";
    return `📒 **Mouvements de <@${target.id}>**\n${own}\n\n📊 **Journal public du serveur (anonyme, 7 jours)**\n${pub}`;
  }
  return "Action inconnue.";
}

/** Boutons d'une facture : seul le destinataire répond, l'état est revérifié dans la transaction. */
export async function handleInvoiceButton(interaction) {
  const match = /^facture:(accept|refuse|block):(\d+)$/.exec(String(interaction.customId ?? ""));
  if (!interaction.isButton?.() || !match) return false;
  try {
    const invoice = answerInvoice({ guildId: interaction.guildId, id: Number(match[2]), actorId: interaction.user.id, answer: match[1] });
    await interaction.update({ components: invoiceButtons(invoice.id, true) }).catch(() => {});
    await interaction.followUp({ ephemeral: true, content: invoice.status === "accepted" ? `✅ Facture #${invoice.id} acceptée : à payer avant <t:${Math.floor(invoice.due_at / 1000)}:F>.` : `✖️ Facture #${invoice.id} refusée${match[1] === "block" ? " ; cet émetteur est bloqué" : ""}.` }).catch(() => {});
  } catch (error) {
    const content = `❌ ${error instanceof Error ? error.message : "Action impossible."}`;
    if (interaction.replied || interaction.deferred) await interaction.followUp({ ephemeral: true, content }).catch(() => {});
    else await interaction.reply({ ephemeral: true, content }).catch(() => {});
  }
  return true;
}

const staffDefault = (interaction) => Boolean(interaction.memberPermissions?.has?.(PermissionFlagsBits.ManageGuild));

/** Point d'entrée du routeur : /facture et ses boutons. Toujours une réponse, même en cas de refus. */
export async function handleInvoiceInteraction(interaction, { isStaff = staffDefault, canIssue } = {}) {
  if (await handleInvoiceButton(interaction)) return true;
  if (!interaction.isChatInputCommand?.() || !INVOICE_COMMANDS.has(interaction.commandName)) return false;
  if (!interaction.guild) { await interaction.reply({ content: "Cette commande s'utilise sur un serveur.", ephemeral: true }); return true; }
  try {
    const result = await handleInvoiceCommand(interaction, { isStaff: () => isStaff(interaction), canIssue });
    const payload = typeof result === "string" ? { content: result } : { ...result };
    const isPublic = Boolean(payload.public);
    const users = payload.mentions ?? [];
    delete payload.public; delete payload.mentions;
    await interaction.reply({ ...payload, ephemeral: !isPublic, allowedMentions: { users } });
  } catch (error) {
    const content = `❌ ${error instanceof Error ? error.message : "Action impossible."}`;
    if (interaction.replied || interaction.deferred) await interaction.followUp({ content, ephemeral: true }).catch(() => {});
    else await interaction.reply({ content, ephemeral: true }).catch(() => {});
  }
  return true;
}
