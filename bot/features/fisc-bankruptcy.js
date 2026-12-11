// LE FISC — faillite (décision 159 : F-3 B+C, F-3bis).
//
//  • automatique : une dette (prêt ou facture) en retard depuis 14 jours et une fortune nulle
//    (portefeuille + banque, ce que le prélèvement peut saisir) ;
//  • volontaire : `/faillite declarer`, confirmée par un bouton lié à l'auteur ; refusée sans dette, ou si la
//    fortune suffit à tout rembourser ;
//  • au plus une faillite tous les 30 jours ; elle dure 7 jours : ni prêt, ni facture émise, ni mise ;
//  • tout ce que le membre possède est d'abord saisi pour ses dettes (factures des membres d'abord, par
//    échéance, puis prêts), le reste est effacé et **perdu pour les créanciers** ;
//  • F-3bis : aucune compensation automatique ; seul l'OWNER peut activer une compensation par la caisse du
//    serveur, plafonnée à ce que contient la caisse (jamais négative) ;
//  • aucun solde ne devient négatif ; chaque mouvement passe par economy_ledger, dans une seule transaction.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { db, transaction } from "../database.js";
import { parsePndOwnerId } from "../pnd-owner-policy.js";
import { changeTreasury, treasury } from "./fisc-config.js";
import { move, seize, walletOf } from "./fisc.js";
import { applyPayment, invoiceById } from "./fisc-invoices.js";
import {
  BANKRUPTCY_RULES, activeBankruptcy, compensationEnabled, nextBankruptcyAllowedAt, setCompensation,
} from "./fisc-bankruptcy-state.js";

export const BANKRUPTCY_COMMANDS = new Set(["faillite"]);
const DAY = 86_400_000;
const fmt = (n) => `${Number(n).toLocaleString("fr-FR")} PND`;
const ts = (ms, style = "F") => `<t:${Math.floor(Number(ms) / 1000)}:${style}>`;

/** Dettes en cours d'un membre : factures dues aux membres (par échéance), puis prêts. */
export function debtsOf(guildId, userId) {
  const gid = String(guildId);
  const invoices = db.prepare(`SELECT * FROM fisc_invoices WHERE guild_id=? AND debtor_id=? AND status IN ('accepted','defaulted')
    AND owed + penalty_owed > 0 ORDER BY due_at, id`).all(gid, String(userId));
  const loans = db.prepare("SELECT * FROM fisc_loans WHERE guild_id=? AND user_id=? AND status IN ('active','defaulted') AND owed > 0 ORDER BY due_at, id").all(gid, String(userId));
  const total = invoices.reduce((n, i) => n + Number(i.owed) + Number(i.penalty_owed), 0) + loans.reduce((n, l) => n + Number(l.owed), 0);
  const oldestDue = Math.min(...invoices.map((i) => Number(i.due_at)), ...loans.map((l) => Number(l.due_at)), Infinity);
  return { invoices, loans, total, oldestDue };
}

/** Pur : pourquoi une faillite est-elle impossible maintenant ? null si elle est possible. */
export function bankruptcyBlocker({ kind, debts, wealth, active, allowedAt, now }) {
  if (active) return `Tu es déjà en faillite jusqu'au ${ts(active.ends_at)}.`;
  if (allowedAt > now) return `Une seule faillite tous les ${BANKRUPTCY_RULES.cooldownDays} jours : prochaine possible le ${ts(allowedAt)}.`;
  if (debts.total <= 0) return "Tu n'as aucune dette en cours : pas de faillite possible.";
  if (kind === "voluntary" && wealth >= debts.total) return `Ta fortune (${fmt(wealth)}) suffit à rembourser tes dettes (${fmt(debts.total)}) : rembourse-les plutôt.`;
  if (kind === "auto" && (wealth > 0 || debts.oldestDue > now - BANKRUPTCY_RULES.debtDays * DAY)) return "Conditions de la faillite automatique non remplies.";
  return null;
}

/**
 * Prononce une faillite dans une seule transaction. Retourne
 * { bankruptcy, seized, erased, compensated, creditors: [{ id, lost, compensated }] } ou lève une erreur.
 */
export function declareBankruptcy({ guildId, userId, kind = "voluntary", now = Date.now() }) {
  const gid = String(guildId);
  const uid = String(userId);
  return transaction(() => {
    const debts = debtsOf(gid, uid);
    const w = walletOf(gid, uid);
    const blocker = bankruptcyBlocker({ kind, debts, wealth: w.balance + w.bank, active: activeBankruptcy(gid, uid, now), allowedAt: nextBankruptcyAllowedAt(gid, uid), now });
    if (blocker) throw new Error(blocker);

    const info = db.prepare("INSERT INTO fisc_bankruptcies(guild_id,user_id,kind,started_at,ends_at) VALUES(?,?,?,?,?)")
      .run(gid, uid, kind, now, now + BANKRUPTCY_RULES.durationDays * DAY);
    const bankruptcyId = Number(info.lastInsertRowid);
    const record = db.prepare("INSERT INTO fisc_bankruptcy_debts(bankruptcy_id,source,ref_id,creditor_id,seized,erased,compensated) VALUES(?,?,?,?,?,?,?)");

    // 1. Tout ce qui peut être saisi l'est, au profit des dettes (jamais de solde négatif).
    let pool = seize(gid, uid, debts.total, "bankruptcy_seized");
    const seizedTotal = pool;
    const canCompensate = compensationEnabled(gid);
    const creditors = new Map();
    let erasedTotal = 0;
    let compensatedTotal = 0;

    for (const row of debts.invoices) {
      let invoice = invoiceById(gid, row.id);
      const due = Number(invoice.owed) + Number(invoice.penalty_owed);
      const part = Math.min(pool, due);
      let received = 0;
      if (part > 0) { received = applyPayment(invoice, part, now, "bankruptcy_seized").toCreditor; pool -= part; invoice = invoiceById(gid, row.id); }
      const lostOwed = Number(invoice.owed); // part due au créancier, perdue
      const lostPenalty = Number(invoice.penalty_owed); // pénalité due à la caisse, perdue
      const erased = lostOwed + lostPenalty;
      if (erased > 0) {
        const changed = db.prepare(`UPDATE fisc_invoices SET status='written_off', owed=0, penalty_owed=0, closed_at=?, updated_at=?
          WHERE id=? AND owed=? AND penalty_owed=? AND status IN ('accepted','defaulted')`).run(now, now, invoice.id, lostOwed, lostPenalty);
        if (!Number(changed.changes)) throw new Error("Une facture vient de changer : réessaie.");
      }
      // 2. F-3bis : compensation de la part du créancier, seulement si l'OWNER l'a activée, dans la limite de la caisse.
      let compensated = 0;
      if (canCompensate && lostOwed > 0) {
        compensated = Math.min(lostOwed, treasury(gid));
        if (compensated > 0) { changeTreasury(gid, -compensated); move(gid, invoice.issuer_id, compensated, "bankruptcy_compensation"); }
      }
      erasedTotal += erased;
      compensatedTotal += compensated;
      record.run(bankruptcyId, "invoice", invoice.id, invoice.issuer_id, part, erased, compensated);
      if (lostOwed > 0 || received > 0) {
        const c = creditors.get(invoice.issuer_id) ?? { id: invoice.issuer_id, received: 0, lost: 0, compensated: 0 };
        c.received += received; c.lost += lostOwed; c.compensated += compensated;
        creditors.set(invoice.issuer_id, c);
      }
    }

    for (const loan of debts.loans) {
      const owed = Number(loan.owed);
      const part = Math.min(pool, owed);
      pool -= part;
      // Même règle que le remboursement d'un prêt : intérêts et pénalité d'abord, vers la caisse ; le capital est détruit.
      const interestShare = Math.min(part, Math.max(0, owed - Number(loan.principal)));
      if (interestShare > 0) changeTreasury(gid, interestShare);
      const erased = owed - part;
      const changed = db.prepare("UPDATE fisc_loans SET owed=0, status=? WHERE id=? AND owed=? AND status IN ('active','defaulted')")
        .run(erased > 0 ? "written_off" : "repaid", loan.id, owed);
      if (!Number(changed.changes)) throw new Error("Un prêt vient de changer : réessaie.");
      erasedTotal += erased;
      record.run(bankruptcyId, "loan", loan.id, null, part, erased, 0);
    }
    if (pool !== 0) throw new Error("Répartition de la saisie incohérente."); // annule tout

    db.prepare("UPDATE fisc_bankruptcies SET seized=?, erased=?, compensated=? WHERE id=?").run(seizedTotal, erasedTotal, compensatedTotal, bankruptcyId);
    const bankruptcy = db.prepare("SELECT * FROM fisc_bankruptcies WHERE id=?").get(bankruptcyId);
    return { bankruptcy, seized: seizedTotal, erased: erasedTotal, compensated: compensatedTotal, creditors: [...creditors.values()] };
  });
}

/** Toutes les heures, après le recouvrement : faillites automatiques. Retourne les faillites prononcées. */
export function runAutoBankruptcies(now = Date.now(), { isAllowedGuild = () => true } = {}) {
  const limit = now - BANKRUPTCY_RULES.debtDays * DAY;
  const candidates = db.prepare(`
    SELECT guild_id, debtor_id AS user_id FROM fisc_invoices WHERE status IN ('accepted','defaulted') AND due_at <= ? AND owed + penalty_owed > 0
    UNION SELECT guild_id, user_id FROM fisc_loans WHERE status IN ('active','defaulted') AND due_at <= ? AND owed > 0`).all(limit, limit);
  const done = [];
  for (const { guild_id: guildId, user_id: userId } of candidates) {
    if (!isAllowedGuild(guildId)) continue;
    const w = walletOf(guildId, userId);
    if (w.balance + w.bank > 0 || activeBankruptcy(guildId, userId, now) || nextBankruptcyAllowedAt(guildId, userId) > now) continue;
    try { done.push({ guildId, userId, ...declareBankruptcy({ guildId, userId, kind: "auto", now }) }); } catch { /* conditions changées entre-temps */ }
  }
  return done;
}

/** Textes des avis privés (créanciers et membre en faillite). Aucun montant d'un autre créancier n'est révélé. */
export function bankruptcyNotices(result, guildName) {
  const where = guildName ? ` sur **${guildName}**` : "";
  const notices = result.creditors.map((c) => ({
    userId: c.id,
    content: `📉 <@${result.bankruptcy.user_id}> est en faillite${where}. Ce que ce membre te devait : **${fmt(c.received)}** saisis et versés${c.lost ? `, **${fmt(c.lost)}** effacés${c.compensated ? `, dont **${fmt(c.compensated)}** compensés par la caisse du serveur` : " et perdus"}` : ""}.`,
  }));
  notices.push({
    userId: result.bankruptcy.user_id,
    content: `📉 Faillite${where}${result.bankruptcy.kind === "auto" ? " prononcée automatiquement (dette en retard depuis 14 jours, fortune nulle)" : ""}. Saisi : **${fmt(result.seized)}** ; dettes effacées : **${fmt(result.erased)}**. Jusqu'au ${ts(result.bankruptcy.ends_at)} : ni prêt, ni facture émise, ni mise.`,
  });
  return notices;
}

export async function sendBankruptcyNotices(client, result, guildName) {
  for (const notice of bankruptcyNotices(result, guildName)) {
    const user = await client.users.fetch(notice.userId).catch(() => null);
    await user?.send({ content: notice.content, allowedMentions: { parse: [] } }).catch(() => {});
  }
}

// ------------------------------------------------------------------ Discord
const isConfiguredOwner = (userId) => {
  const owner = parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID);
  return Boolean(owner) && owner === String(userId);
};

export const confirmButtons = (userId, disabled = false) => [new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`faillite:confirm:${userId}`).setLabel("Je confirme ma faillite").setStyle(ButtonStyle.Danger).setDisabled(disabled),
  new ButtonBuilder().setCustomId(`faillite:cancel:${userId}`).setLabel("Annuler").setStyle(ButtonStyle.Secondary).setDisabled(disabled),
)];

function stateText(guildId, userId, now = Date.now()) {
  const active = activeBankruptcy(guildId, userId, now);
  const debts = debtsOf(guildId, userId);
  const allowedAt = nextBankruptcyAllowedAt(guildId, userId);
  const lines = ["📉 **Faillite**"];
  lines.push(active ? `En faillite jusqu'au ${ts(active.ends_at)} : ni prêt, ni facture émise, ni mise.` : "Pas de faillite en cours.");
  lines.push(`Dettes en cours : **${fmt(debts.total)}**${debts.total ? ` (plus ancienne échéance ${ts(debts.oldestDue, "R")})` : ""}.`);
  if (allowedAt > now) lines.push(`Prochaine faillite possible : ${ts(allowedAt)}.`);
  lines.push(`Compensation des créanciers par la caisse : **${compensationEnabled(guildId) ? "activée" : "désactivée"}**.`);
  return lines.join("\n");
}

export async function handleBankruptcyCommand(interaction, { now = Date.now() } = {}) {
  const sub = interaction.options.getSubcommand();
  const gid = interaction.guild.id;
  const uid = interaction.user.id;
  if (sub === "etat") return stateText(gid, uid, now);
  if (sub === "declarer") {
    const debts = debtsOf(gid, uid);
    const w = walletOf(gid, uid);
    const blocker = bankruptcyBlocker({ kind: "voluntary", debts, wealth: w.balance + w.bank, active: activeBankruptcy(gid, uid, now), allowedAt: nextBankruptcyAllowedAt(gid, uid), now });
    if (blocker) throw new Error(blocker);
    return {
      content: `⚠️ **Faillite volontaire**\nTout ce que tu possèdes (**${fmt(w.balance + w.bank)}**) sera saisi pour tes dettes (**${fmt(debts.total)}**), le reste sera effacé et **perdu pour tes créanciers**, qui seront prévenus.\nPendant ${BANKRUPTCY_RULES.durationDays} jours : ni prêt, ni facture émise, ni mise. Une seule faillite tous les ${BANKRUPTCY_RULES.cooldownDays} jours.`,
      components: confirmButtons(uid),
    };
  }
  if (sub === "compensation") {
    if (!isConfiguredOwner(uid)) throw new Error("Seul l'OWNER peut changer la compensation des créanciers.");
    const enabled = setCompensation(gid, interaction.options.getBoolean("actif", true), uid, now);
    return enabled
      ? "✅ Compensation activée : lors d'une faillite, la caisse du serveur rembourse aux membres créanciers ce qu'ils perdent, dans la limite de ce qu'elle contient."
      : "✅ Compensation désactivée : les dettes effacées par une faillite sont perdues pour les créanciers.";
  }
  return "Action inconnue.";
}

/** Boutons de confirmation : seul l'auteur confirme ; tout est revérifié dans la transaction. */
export async function handleBankruptcyButton(interaction, { notify = sendBankruptcyNotices, now } = {}) {
  const match = /^faillite:(confirm|cancel):(\d+)$/.exec(String(interaction.customId ?? ""));
  if (!interaction.isButton?.() || !match) return false;
  if (interaction.user.id !== match[2]) { await interaction.reply({ ephemeral: true, content: "Seul l'auteur de la demande peut répondre." }); return true; }
  if (match[1] === "cancel") { await interaction.update({ content: "Faillite annulée : rien n'a changé.", components: [] }); return true; }
  let result;
  try {
    result = declareBankruptcy({ guildId: interaction.guildId, userId: interaction.user.id, kind: "voluntary", now: now ?? Date.now() });
  } catch (error) {
    await interaction.update({ content: `❌ ${error instanceof Error ? error.message : "Faillite impossible."}`, components: [] });
    return true;
  }
  await interaction.update({ content: `📉 Faillite prononcée. Saisi : **${fmt(result.seized)}** ; dettes effacées : **${fmt(result.erased)}**${result.compensated ? ` (dont **${fmt(result.compensated)}** compensés aux créanciers par la caisse)` : ""}. Jusqu'au ${ts(result.bankruptcy.ends_at)} : ni prêt, ni facture émise, ni mise.`, components: [] });
  try { await notify(interaction.client, result, interaction.guild?.name); } catch { /* avis privés : au mieux */ }
  return true;
}

export async function handleBankruptcyInteraction(interaction, options = {}) {
  if (await handleBankruptcyButton(interaction, options)) return true;
  if (!interaction.isChatInputCommand?.() || !BANKRUPTCY_COMMANDS.has(interaction.commandName)) return false;
  if (!interaction.guild) { await interaction.reply({ content: "Cette commande s'utilise sur un serveur.", ephemeral: true }); return true; }
  try {
    const result = await handleBankruptcyCommand(interaction, options);
    const payload = typeof result === "string" ? { content: result } : result;
    await interaction.reply({ ...payload, ephemeral: true, allowedMentions: { parse: [] } });
  } catch (error) {
    const content = `❌ ${error instanceof Error ? error.message : "Action impossible."}`;
    if (interaction.replied || interaction.deferred) await interaction.followUp({ content, ephemeral: true }).catch(() => {});
    else await interaction.reply({ content, ephemeral: true }).catch(() => {});
  }
  return true;
}
