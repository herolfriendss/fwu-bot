// /banmot (décision 187, OWNER 12/12) : bannir ou expulser les comptes dont le nom contient un texte.
//
// Réservé à l'OWNER configuré (PND_OWNER_DISCORD_ID), jamais au propriétaire du serveur, aux SYS+ ou
// aux ADMIN+. On cherche le texte dans le nom d'utilisateur, le nom affiché et le pseudo du serveur,
// sans tenir compte des majuscules ni des accents (« É » = « e », lettres stylisées ramenées à la
// lettre simple).
//
// `/banmot ajouter` : aperçu des membres actuels concernés → confirmation (60 s, auteur seul) →
// action espacée → bilan. Le texte est ensuite gardé : tout nouvel arrivant dont le nom le contient
// est banni ou expulsé à son arrivée. Jamais touchés : les bots, l'OWNER, le propriétaire du serveur,
// les membres au palier 0 % et les membres au-dessus du bot.
import { randomBytes } from "node:crypto";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { db } from "./database.js";
import { sendCentralLog, systemLogEmbed } from "./logs.js";
import { fetchAllMembers } from "./member-cache.js";
import { parsePndOwnerId } from "./pnd-owner-policy.js";
import { recordSanction } from "./shared/audit.js";
import { recordSysPlusAudit } from "./systems/sysplus/audit.js";
import { tier0ExplicitDetailed } from "./tier0-shield.js";

db.exec(`CREATE TABLE IF NOT EXISTS banword_rules (
  guild_id TEXT NOT NULL, pattern TEXT NOT NULL, action TEXT NOT NULL CHECK(action IN ('ban','kick')),
  added_by TEXT NOT NULL, added_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, pattern)
);`);

const envNumber = (name, fallback, min = 0) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= min ? value : fallback;
};
export const BANWORD_DENIED = "⛔ /banmot est réservé à l'OWNER.";
export const BANWORD_MIN_LENGTH = 3;
export const BANWORD_MAX_LENGTH = 40;
export const BANWORD_MAX_RULES = 50;
export const BANWORD_PREVIEW_TTL_MS = 60_000;
export const BANWORD_MAX_TARGETS = envNumber("PND_BANWORD_MAX_TARGETS", 500, 1);
export const BANWORD_STEP_DELAY_MS = envNumber("PND_BANWORD_STEP_DELAY_MS", 1_000);
const ACTION_LABEL = Object.freeze({ ban: "banni", kick: "expulsé" });
const ACTION_VERB = Object.freeze({ ban: "Bannir", kick: "Expulser" });

export function isBanwordOwner(userId) {
  const owner = parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID);
  return Boolean(owner && owner === userId);
}

/** Pur : texte comparable (minuscules, sans accents ni lettres stylisées, espaces réduits). */
export function normalizeBanText(text) {
  return String(text ?? "").normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Pur : texte saisi par l'OWNER, validé. Lève une erreur lisible. */
export function parseBanPattern(text) {
  const pattern = normalizeBanText(text);
  if (pattern.length < BANWORD_MIN_LENGTH) throw new Error(`Le texte doit faire au moins ${BANWORD_MIN_LENGTH} caractères (sinon trop de comptes seraient touchés).`);
  if (pattern.length > BANWORD_MAX_LENGTH) throw new Error(`Le texte doit faire au plus ${BANWORD_MAX_LENGTH} caractères.`);
  return pattern;
}

/** Pur : les trois noms d'un membre (nom d'utilisateur, nom affiché, pseudo du serveur). */
export function memberNames(member) {
  return [member?.user?.username, member?.user?.globalName, member?.nickname].filter((name) => typeof name === "string" && name);
}

/** Pur : le premier texte interdit trouvé dans un des noms du membre, ou null. */
export function matchBanPattern(member, patterns) {
  const names = memberNames(member).map(normalizeBanText);
  for (const pattern of patterns) if (names.some((name) => name.includes(pattern))) return pattern;
  return null;
}

export function listBanRules(guildId) {
  return db.prepare("SELECT pattern, action, added_by, added_at FROM banword_rules WHERE guild_id=? ORDER BY added_at ASC").all(guildId);
}

export function saveBanRule({ guildId, pattern, action, actorId, now = Date.now() }) {
  if (!["ban", "kick"].includes(action)) throw new Error("Action inconnue : bannir ou expulser.");
  const exists = db.prepare("SELECT 1 FROM banword_rules WHERE guild_id=? AND pattern=?").get(guildId, pattern);
  if (!exists && listBanRules(guildId).length >= BANWORD_MAX_RULES) throw new Error(`Liste pleine (${BANWORD_MAX_RULES} textes). Retires-en un avec \`/banmot retirer\`.`);
  db.prepare(`INSERT INTO banword_rules(guild_id,pattern,action,added_by,added_at) VALUES(?,?,?,?,?)
    ON CONFLICT(guild_id,pattern) DO UPDATE SET action=excluded.action, added_by=excluded.added_by, added_at=excluded.added_at`)
    .run(guildId, pattern, action, actorId, now);
  return { updated: Boolean(exists) };
}

export function removeBanRule(guildId, text) {
  const pattern = normalizeBanText(text);
  return Number(db.prepare("DELETE FROM banword_rules WHERE guild_id=? AND pattern=?").run(guildId, pattern).changes) > 0;
}

const roleIdsOf = (member) => [...(member?.roles?.cache?.keys?.() ?? [])];

/**
 * Pur : qui sera touché. `canAct(member)` dit si le bot est au-dessus du membre ; `tiers` est la carte
 * rôle → palier (palier 0 % = jamais touché). Renvoie { targets, protectedCount, bots }.
 */
export function planBanword(members, { pattern, guildOwnerId, ownerId, botId, tiers = new Map(), canAct = () => true }) {
  const targets = [];
  let protectedCount = 0;
  let bots = 0;
  for (const member of members) {
    if (!member?.id || !matchBanPattern(member, [pattern])) continue;
    if (member.user?.bot || member.id === botId) { bots += 1; continue; }
    const tierZero = roleIdsOf(member).some((id) => tiers.get(id) === 0);
    if (member.id === guildOwnerId || member.id === ownerId || tierZero || !canAct(member)) { protectedCount += 1; continue; }
    targets.push(member);
  }
  return { targets, protectedCount, bots };
}

export const BANWORD_UNVERIFIABLE = "Protections du palier 0 % invérifiables (base centrale injoignable, aucun instantané) : aucune sanction n'est appliquée. Réessaie quand la base répond.";

/**
 * Carte rôle → palier sûre pour une sanction : base, cache, ou instantané durable du palier 0.
 * Base injoignable sans instantané → null : l'appelant n'applique AUCUNE sanction (fail-closed).
 */
export async function banwordTiers(guildId, { loadTier0 = tier0ExplicitDetailed } = {}) {
  let result;
  try { result = await loadTier0(guildId); } catch { return null; }
  return result?.source === "none" || !result?.map ? null : result.map;
}

const canActFor = (action) => (member) => (action === "ban" ? member?.bannable : member?.kickable) !== false;

async function planFor(guild, pattern, action) {
  const members = await fetchAllMembers(guild);
  const tiers = await banwordTiers(guild.id);
  if (!tiers) throw new Error(BANWORD_UNVERIFIABLE);
  return planBanword([...members.values()], {
    pattern, guildOwnerId: guild.ownerId, ownerId: parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID),
    botId: guild.client?.user?.id ?? null, tiers, canAct: canActFor(action),
  });
}

const reasonFor = (pattern, actorId) => `Nom interdit (texte « ${pattern} », /banmot par ${actorId})`.slice(0, 500);

async function applyTo(member, action, reason) {
  if (action === "ban") await member.ban({ reason });
  else await member.kick(reason);
}

// Aperçus en attente : en mémoire (un redémarrage les fait expirer, rien n'est appliqué sans clic).
const previews = new Map();

export function createBanwordPreview({ guildId, actorId, pattern, action, targetCount, now = Date.now() }) {
  for (const [id, preview] of previews) if (preview.expiresAt <= now || preview.guildId === guildId) previews.delete(id);
  const id = randomBytes(6).toString("hex");
  const preview = { id, guildId, actorId, pattern, action, targetCount, expiresAt: now + BANWORD_PREVIEW_TTL_MS };
  previews.set(id, preview);
  return preview;
}

/** Retire l'aperçu (un seul clic le consomme). */
export function claimBanwordPreview(id, actorId, now = Date.now()) {
  const preview = previews.get(id);
  if (!preview) return { ok: false, reason: "Cet aperçu a expiré ou a déjà été utilisé. Relance `/banmot ajouter`." };
  if (preview.actorId !== actorId) return { ok: false, reason: "Cette confirmation appartient à quelqu'un d'autre." };
  previews.delete(id);
  if (preview.expiresAt <= now) return { ok: false, reason: "La confirmation a expiré. Relance `/banmot ajouter`." };
  return { ok: true, preview };
}

export function resetBanwordPreviewsForTests() {
  previews.clear();
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function executeBanword({ targets, action, reason, onProgress = async () => {}, sleep = wait, stepDelayMs = BANWORD_STEP_DELAY_MS }) {
  let done = 0;
  let failed = 0;
  const doneIds = [];
  for (const [index, member] of targets.entries()) {
    try {
      await applyTo(member, action, reason);
      done += 1;
      doneIds.push(member.id);
    } catch {
      failed += 1; // Parti entre-temps, ou permission manquante.
    }
    if ((index + 1) % 10 === 0) await onProgress({ processed: index + 1, total: targets.length, done, failed }).catch(() => {});
    if (stepDelayMs && index + 1 < targets.length) await sleep(stepDelayMs);
  }
  return { done, failed, doneIds };
}

/** guildMemberAdd : un arrivant dont le nom contient un texte interdit est banni ou expulsé. */
export async function enforceBanwordOnJoin(member, record = () => {}) {
  // Le bouclier OWNER passe avant tout, même sans base.
  if (member?.id && member.id === parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID)) return null;
  const guild = member?.guild;
  if (!guild || member.user?.bot) return null;
  const rules = listBanRules(guild.id);
  if (!rules.length) return null;
  const pattern = matchBanPattern(member, rules.map((rule) => rule.pattern));
  if (!pattern) return null;
  const rule = rules.find((entry) => entry.pattern === pattern);
  const ownerId = parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID);
  const tiers = await banwordTiers(guild.id);
  if (!tiers) { record("banword_join_unverified"); return null; }
  const plan = planBanword([member], { pattern, guildOwnerId: guild.ownerId, ownerId, botId: guild.client?.user?.id ?? null, tiers, canAct: canActFor(rule.action) });
  if (!plan.targets.length) return null;
  try {
    await applyTo(member, rule.action, reasonFor(pattern, rule.added_by));
    record("banword_join_applied");
    await recordSanction({ guildId: guild.id, targetId: member.id, moderatorId: rule.added_by, action: rule.action, reason: `Nom interdit : ${pattern}`, bot: "guard" }).catch(() => null);
    return { action: rule.action, pattern };
  } catch {
    record("banword_join_error");
    return null;
  }
}

// ---- Surface Discord ----

function previewPayload(preview, plan) {
  const sample = plan.targets.slice(0, 15).map((member) => `• ${String(member.user?.username ?? member.id).slice(0, 40)}`).join("\n");
  const verb = ACTION_VERB[preview.action];
  const lines = [
    `⚠️ **/banmot — aperçu** · texte « ${preview.pattern} » · action : **${verb.toLowerCase()}**`,
    `Membres actuels concernés : **${plan.targets.length}**${plan.targets.length > BANWORD_MAX_TARGETS ? ` (seuls les ${BANWORD_MAX_TARGETS} premiers seront traités)` : ""}`,
    `Jamais touchés : **${plan.protectedCount}** protégé(s) (OWNER, propriétaire, palier 0 %, au-dessus du bot) · **${plan.bots}** bot(s).`,
    sample ? `${sample}${plan.targets.length > 15 ? `\n… et ${plan.targets.length - 15} autre(s).` : ""}` : "Aucun membre actuel n'a ce texte dans son nom.",
    "En confirmant, le texte est aussi gardé : les prochains arrivants dont le nom le contient seront traités automatiquement. Confirme dans les 60 secondes.",
  ];
  const label = plan.targets.length ? `${verb} ${Math.min(plan.targets.length, BANWORD_MAX_TARGETS)} membre(s) et garder le texte` : "Garder le texte pour les arrivants";
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`banmot:confirm:${preview.id}`).setLabel(label.slice(0, 80)).setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`banmot:abort:${preview.id}`).setLabel("Annuler").setStyle(ButtonStyle.Secondary),
  );
  return { content: lines.join("\n").slice(0, 2000), components: [row], allowedMentions: { parse: [] } };
}

function listText(guildId) {
  const rules = listBanRules(guildId);
  if (!rules.length) return "La liste /banmot est vide.";
  return `🚫 **Textes interdits dans les noms (${rules.length})**\n${rules.map((rule) => `• « ${rule.pattern} » → ${ACTION_VERB[rule.action].toLowerCase()} · <t:${Math.floor(rule.added_at / 1000)}:R>`).join("\n")}`.slice(0, 2000);
}

async function editInPlace(interaction, payload) {
  try { await interaction.editReply(payload); }
  catch { await interaction.message?.edit?.(payload).catch(() => {}); }
}

export async function handleBanwordInteraction(interaction, settings = {}) {
  if (interaction.isChatInputCommand?.() && interaction.commandName === "banmot") {
    if (!interaction.guild) {
      await interaction.reply({ content: "Cette commande s'utilise sur un serveur.", ephemeral: true });
      return true;
    }
    if (!isBanwordOwner(interaction.user.id)) {
      await interaction.reply({ content: BANWORD_DENIED, ephemeral: true });
      return true;
    }
    const sub = interaction.options.getSubcommand(false) ?? "liste";
    if (sub === "liste") {
      await interaction.reply({ content: listText(interaction.guild.id), ephemeral: true, allowedMentions: { parse: [] } });
      return true;
    }
    if (sub === "retirer") {
      const text = interaction.options.getString("texte", true);
      const removed = removeBanRule(interaction.guild.id, text);
      if (removed) {
        recordSysPlusAudit(interaction.guild.id, interaction.user.id, "owner.banmot.remove", null, { pattern: normalizeBanText(text) });
        await sendCentralLog(interaction.guild, settings, systemLogEmbed({ category: "moderation", title: "✅ /banmot — texte retiré", description: `Texte : « ${normalizeBanText(text)} »\nPar : <@${interaction.user.id}>\nLes arrivants ne sont plus contrôlés sur ce texte. Les sanctions déjà faites restent.`, color: 0x22c55e })).catch(() => {});
      }
      await interaction.reply({ content: removed ? `✅ Texte « ${normalizeBanText(text)} » retiré : les prochains arrivants ne seront plus contrôlés dessus. Les bannissements déjà faits restent (débannis avec \`/unban\` si besoin).` : `ℹ️ « ${normalizeBanText(text)} » n'est pas dans la liste.`, ephemeral: true, allowedMentions: { parse: [] } });
      return true;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const pattern = parseBanPattern(interaction.options.getString("texte", true));
      const action = interaction.options.getString("action", true) === "kick" ? "kick" : "ban";
      const plan = await planFor(interaction.guild, pattern, action);
      const preview = createBanwordPreview({ guildId: interaction.guild.id, actorId: interaction.user.id, pattern, action, targetCount: plan.targets.length });
      await interaction.editReply(previewPayload(preview, plan));
    } catch (error) {
      await interaction.editReply({ content: `❌ ${error instanceof Error ? error.message : "Action impossible."}`, components: [] }).catch(() => {});
    }
    return true;
  }
  if (!interaction.isButton?.() || !interaction.customId?.startsWith("banmot:")) return false;
  const [, action, id] = interaction.customId.split(":");
  if (!interaction.guild || !isBanwordOwner(interaction.user.id)) {
    await interaction.reply({ content: BANWORD_DENIED, ephemeral: true });
    return true;
  }
  const claim = claimBanwordPreview(id, interaction.user.id);
  if (!claim.ok || claim.preview.guildId !== interaction.guild.id) {
    await interaction.reply({ content: claim.ok ? "Cet aperçu concerne un autre serveur." : claim.reason, ephemeral: true });
    return true;
  }
  if (action === "abort") {
    await interaction.update({ content: "✖️ /banmot annulé : personne n'a été touché et le texte n'est pas gardé.", components: [], allowedMentions: { parse: [] } });
    return true;
  }
  if (action !== "confirm") {
    await interaction.reply({ content: "Bouton inconnu.", ephemeral: true });
    return true;
  }
  const { preview } = claim;
  await interaction.deferUpdate();
  try {
    saveBanRule({ guildId: interaction.guild.id, pattern: preview.pattern, action: preview.action, actorId: interaction.user.id });
    // Recalculé au clic : un membre qui a changé de nom ou qui est parti n'est pas touché.
    const plan = await planFor(interaction.guild, preview.pattern, preview.action);
    const targets = plan.targets.slice(0, BANWORD_MAX_TARGETS);
    await editInPlace(interaction, { content: `⏳ /banmot en cours : 0/${targets.length}…`, components: [], allowedMentions: { parse: [] } });
    const result = await executeBanword({
      targets, action: preview.action, reason: reasonFor(preview.pattern, interaction.user.id),
      onProgress: (p) => editInPlace(interaction, { content: `⏳ /banmot en cours : ${p.processed}/${p.total} · ${ACTION_LABEL[preview.action]}s ${p.done} · échecs ${p.failed}`, allowedMentions: { parse: [] } }),
    });
    for (const targetId of result.doneIds) {
      await recordSanction({ guildId: interaction.guild.id, targetId, moderatorId: interaction.user.id, action: preview.action, reason: `Nom interdit : ${preview.pattern}`, bot: "guard" }).catch(() => null);
    }
    recordSysPlusAudit(interaction.guild.id, interaction.user.id, "owner.banmot.add", null, { pattern: preview.pattern, action: preview.action, done: result.done, failed: result.failed });
    const summary = [
      `✅ **/banmot terminé** · texte « ${preview.pattern} »`,
      `${ACTION_VERB[preview.action]} : **${result.done}** fait(s) · échecs : **${result.failed}** · protégés non touchés : **${plan.protectedCount}**`,
      `Les prochains arrivants dont le nom contient « ${preview.pattern} » seront ${ACTION_LABEL[preview.action]}s automatiquement. Retirer : \`/banmot retirer\`.`,
    ].join("\n");
    await sendCentralLog(interaction.guild, settings, systemLogEmbed({ category: "moderation", title: "🚫 /banmot — texte interdit dans les noms", description: `Par : <@${interaction.user.id}>\n${summary}`, color: 0xef4444 })).catch(() => {});
    await editInPlace(interaction, { content: summary, components: [], allowedMentions: { parse: [] } });
  } catch (error) {
    await editInPlace(interaction, { content: `❌ ${error instanceof Error ? error.message : "/banmot interrompu."}`, components: [], allowedMentions: { parse: [] } });
  }
  return true;
}
