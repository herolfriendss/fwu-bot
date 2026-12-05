// TIPEU (décision OWNER du 05/12) : `/tipeu @membre` renomme le membre « z » et verrouille ce
// pseudo (même mécanisme que LOCKNAME) ; `/untipeu @membre` rend son ancien pseudo.
// Réservé aux très hauts grades : OWNER et paliers 0 % / 1 %. Limitable avec `/quota action`.
import { PermissionFlagsBits as P } from "discord.js";
import { db, transaction } from "./database.js";
import { parsePndOwnerId } from "./pnd-owner-policy.js";
import { memberTier } from "./shared/tiers.js";
import { runWithActionQuota } from "./shared/action-quotas.js";
import { recordSysPlusAudit } from "./systems/sysplus/audit.js";
import { sendCentralLog, systemLogEmbed } from "./logs.js";
import { isMemberDogged } from "./dog-commands.js";

export const TIPEU_NICKNAME = "z";
export const TIPEU_TIERS = Object.freeze(new Set([0, 1]));

/** OWNER, ou palier 0 % / 1 %. Paliers illisibles → refus. */
export async function canUseTipeu(member, { env = process.env, tierOf = memberTier } = {}) {
  if (!member?.id) return false;
  const owner = parsePndOwnerId(env.PND_OWNER_DISCORD_ID);
  if (owner && member.id === owner) return true;
  try {
    return TIPEU_TIERS.has(await tierOf(member, env));
  } catch {
    return false;
  }
}

export function getTipeu(guildId, memberId) {
  return db.prepare("SELECT * FROM tipeu WHERE guild_id=? AND member_id=?").get(guildId, memberId) ?? null;
}

function logTipeu(guild, settings, title, description) {
  return sendCentralLog(guild, settings, systemLogEmbed({ category: "members", title, description })).catch(() => {});
}

/** Contrôles communs ; renvoie un message de refus ou null. */
async function refusal({ guild, actor, target, env }) {
  if (!(await canUseTipeu(actor, { env }))) return "⛔ TIPEU est réservé à l'OWNER et aux paliers 0 % et 1 %.";
  if (!target) return "⚠️ Membre introuvable sur ce serveur.";
  const owner = parsePndOwnerId(env.PND_OWNER_DISCORD_ID);
  if (target.user?.bot) return "⛔ TIPEU ne s'applique pas aux bots.";
  if (target.id === guild.ownerId || (owner && target.id === owner)) return "⛔ Ce membre ne peut pas être tipeu.";
  if (target.id === actor.id) return "⛔ Tu ne peux pas te mettre tipeu toi-même.";
  if (!(owner && actor.id === owner) && actor.id !== guild.ownerId
    && (target.roles?.highest?.position ?? 0) >= (actor.roles?.highest?.position ?? 0)) {
    return "⛔ Ce membre a un rôle égal ou supérieur au tien.";
  }
  const bot = await guild.members.fetchMe();
  if (!bot.permissions?.has?.(P.ManageNicknames)) return "⚠️ Il me faut la permission « Gérer les pseudos ».";
  if ((target.roles?.highest?.position ?? 0) >= (bot.roles?.highest?.position ?? 0)) return "⚠️ Ce membre est au-dessus de mon rôle : je ne peux pas changer son pseudo.";
  return null;
}

export async function applyTipeu({ guild, actor, target, settings = null, env = process.env, now = Date.now() }) {
  const refused = await refusal({ guild, actor, target, env });
  if (refused) return { ok: false, message: refused };
  if (getTipeu(guild.id, target.id)) return { ok: false, message: `⚠️ <@${target.id}> est déjà tipeu.` };
  if (await isMemberDogged(guild.id, target.id)) return { ok: false, message: "⚠️ Retire d'abord la laisse DOG de ce membre." };
  const lock = db.prepare("SELECT nickname FROM protected_nicknames WHERE guild_id=? AND member_id=?").get(guild.id, target.id);
  // Lu AVANT le renommage : discord.js met à jour target.nickname dès que Discord a accepté.
  const previousNickname = target.nickname && target.nickname !== TIPEU_NICKNAME ? target.nickname : null;
  try {
    await runWithActionQuota({ member: actor, action: "tipeu" }, async () => {
      await target.setNickname(TIPEU_NICKNAME, `TIPEU par ${actor.user?.tag ?? actor.id}`);
      transaction(() => {
        db.prepare("INSERT INTO tipeu(guild_id,member_id,previous_nickname,had_lock,previous_lock_nickname,actor_id,created_at) VALUES(?,?,?,?,?,?,?)")
          .run(guild.id, target.id, previousNickname, lock ? 1 : 0, lock?.nickname ?? null, actor.id, now);
        db.prepare(`INSERT INTO protected_nicknames(guild_id,member_id,nickname,owner_id,created_at) VALUES(?,?,?,?,?)
          ON CONFLICT(guild_id, member_id) DO UPDATE SET nickname=excluded.nickname, owner_id=excluded.owner_id, created_at=excluded.created_at`)
          .run(guild.id, target.id, TIPEU_NICKNAME, actor.id, now);
      });
    });
  } catch (error) {
    return { ok: false, message: `⛔ ${error instanceof Error ? error.message.replace(/^⛔\s*/u, "") : "TIPEU impossible."}` };
  }
  recordSysPlusAudit(guild.id, actor.id, "tipeu.apply", target.id);
  await logTipeu(guild, settings, "TIPEU posé", `Membre : <@${target.id}>\nPar : <@${actor.id}>`);
  return { ok: true, message: `<@${target.id}> est maintenant tipeu.` };
}

export async function liftTipeu({ guild, actor, target, targetId = target?.id, settings = null, env = process.env }) {
  if (!(await canUseTipeu(actor, { env }))) return { ok: false, message: "⛔ TIPEU est réservé à l'OWNER et aux paliers 0 % et 1 %." };
  const row = targetId ? getTipeu(guild.id, targetId) : null;
  if (!row) return { ok: false, message: "⚠️ Ce membre n'est pas tipeu." };
  transaction(() => {
    db.prepare("DELETE FROM tipeu WHERE guild_id=? AND member_id=?").run(guild.id, targetId);
    if (row.had_lock) {
      db.prepare("UPDATE protected_nicknames SET nickname=? WHERE guild_id=? AND member_id=?").run(row.previous_lock_nickname, guild.id, targetId);
    } else {
      db.prepare("DELETE FROM protected_nicknames WHERE guild_id=? AND member_id=?").run(guild.id, targetId);
    }
  });
  // Membre parti : rien à renommer, l'état est nettoyé.
  if (target) await target.setNickname(row.previous_nickname ?? null, `TIPEU levé par ${actor.user?.tag ?? actor.id}`).catch(() => {});
  recordSysPlusAudit(guild.id, actor.id, "tipeu.lift", targetId);
  await logTipeu(guild, settings, "TIPEU levé", `Membre : <@${targetId}>\nPar : <@${actor.id}>`);
  return { ok: true, message: `<@${targetId}> n'est plus tipeu.` };
}

export async function handleTipeuInteraction(interaction, settings, { env = process.env } = {}) {
  if (!interaction?.isChatInputCommand?.() || !["tipeu", "untipeu"].includes(interaction.commandName) || !interaction.guild) return false;
  const user = interaction.options.getUser("membre", true);
  const target = await interaction.guild.members.fetch({ user: user.id, force: true }).catch(() => null);
  await interaction.deferReply();
  const result = interaction.commandName === "tipeu"
    ? await applyTipeu({ guild: interaction.guild, actor: interaction.member, target, settings, env })
    : await liftTipeu({ guild: interaction.guild, actor: interaction.member, target, targetId: user.id, settings, env });
  await interaction.editReply({ content: result.message, allowedMentions: { parse: [] } });
  return true;
}

/** =tipeu @membre · =untipeu @membre */
export async function handleTipeuMessage(message, settings, { env = process.env } = {}) {
  const match = String(message?.content ?? "").trim().match(/^=(un)?tipeu\b\s*(.*)$/i);
  if (!match || !message.guild) return false;
  const targetId = message.mentions?.members?.first?.()?.id ?? match[2].match(/^<@!?(\d{5,25})>|^(\d{5,25})\b/)?.slice(1).find(Boolean) ?? null;
  const reply = (content) => message.reply({ content, allowedMentions: { parse: [] } }).catch(() => {});
  if (!targetId) { await reply(`Utilisation : \`=${match[1] ? "un" : ""}tipeu @membre\`.`); return true; }
  const target = await message.guild.members.fetch({ user: targetId, force: true }).catch(() => null);
  const result = match[1]
    ? await liftTipeu({ guild: message.guild, actor: message.member, target, targetId, settings, env })
    : await applyTipeu({ guild: message.guild, actor: message.member, target, settings, env });
  await reply(result.message);
  return true;
}
