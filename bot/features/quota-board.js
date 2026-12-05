// Tableau public des quotas par palier et par rôle (/quota publier), décision OWNER du 05/12.
// Un message par serveur, actualisé à chaque changement de quota ou de palier.
import { db } from "../database.js";
import { formatDurationFr, QUOTA_COMMANDS } from "../shared/quotas.js";
import { MODERATION_TIERS, TIER_LABELS } from "../shared/tiers.js";

db.exec(`CREATE TABLE IF NOT EXISTS quota_board_publications (
  guild_id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL
)`);

const COMMAND_LABELS = Object.freeze({ tempmute: "Tempmute", unmute: "Unmute", warn: "Warn", kick: "Kick", ban: "Ban", unban: "Unban", blacklist: "Blacklist", mv: "Déplacer (mv)" });

function cell(row) {
  if (!row) return "—";
  if (row.maxUses == null) return "illimité";
  if (row.maxUses === 0) return "⛔ interdit";
  return `**${row.maxUses}** / ${formatDurationFr(row.windowSeconds)}`;
}

/** Pur : embed du tableau. quotas = listQuotas(), roleTiers = listRoleTiers(). */
export function quotaBoardEmbed(quotas, roleTiers, now = Date.now()) {
  const rolesOf = (tier) => roleTiers.filter((row) => row.tier === tier).map((row) => `<@&${row.roleId}>`);
  const fields = [{
    name: `👑 ${TIER_LABELS[0]}`,
    value: `${rolesOf(0).join(" ") || "Propriétaire configuré"}\nAucune limite.`.slice(0, 1024),
  }];
  for (const tier of [...MODERATION_TIERS].sort((a, b) => a - b)) {
    const roles = rolesOf(tier);
    const lines = QUOTA_COMMANDS.map((command) => `${COMMAND_LABELS[command] ?? command} : ${cell(quotas.find((row) => row.command === command && row.tier === tier))}`);
    fields.push({
      name: `🎚️ ${TIER_LABELS[tier] ?? `${tier} %`}`,
      value: `${roles.length ? roles.join(" ") : "_Aucun rôle associé_"}\n${lines.join("\n")}`.slice(0, 1024),
    });
  }
  return {
    title: "📊 Quotas de modération par rôle",
    color: 0xf59e0b,
    description: "Chaque rôle staff a un palier. Plus le palier est petit, plus il a de droits. Les quotas sont partagés entre tous les bots ; `/quota moi` montre ce qu'il te reste.",
    fields,
    footer: { text: "Mis à jour automatiquement à chaque changement" },
    timestamp: new Date(now).toISOString(),
  };
}

export function getQuotaBoard(guildId) {
  return db.prepare("SELECT channel_id, message_id FROM quota_board_publications WHERE guild_id=?").get(guildId) ?? null;
}

/** Publie ou actualise le tableau. `channel` facultatif : sinon, celui déjà publié. */
export async function publishQuotaBoard(guild, { channel = null, loadQuotas, loadRoleTiers }) {
  const existing = getQuotaBoard(guild.id);
  const target = channel ?? (existing ? await guild.channels.fetch(existing.channel_id).catch(() => null) : null);
  if (!target?.isTextBased?.() || typeof target.send !== "function") {
    if (channel) throw new Error("Choisis un salon textuel où le bot peut écrire.");
    return null;
  }
  const embed = quotaBoardEmbed(await loadQuotas(guild.id), await loadRoleTiers(guild.id));
  const payload = { embeds: [embed], allowedMentions: { parse: [] } };
  if (existing && existing.channel_id === target.id) {
    const message = await target.messages?.fetch?.(existing.message_id).catch(() => null);
    if (message?.edit) {
      await message.edit(payload);
      db.prepare("UPDATE quota_board_publications SET updated_at=? WHERE guild_id=?").run(Date.now(), guild.id);
      return { messageId: message.id, channelId: target.id, updated: true };
    }
  }
  const sent = await target.send(payload);
  db.prepare(`INSERT INTO quota_board_publications(guild_id,channel_id,message_id,updated_at) VALUES(?,?,?,?)
    ON CONFLICT(guild_id) DO UPDATE SET channel_id=excluded.channel_id, message_id=excluded.message_id, updated_at=excluded.updated_at`)
    .run(guild.id, target.id, sent.id, Date.now());
  return { messageId: sent.id, channelId: target.id, updated: false };
}
