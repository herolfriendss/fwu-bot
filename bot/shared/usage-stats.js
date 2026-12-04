// Statistiques d'usage des commandes (décision OWNER 76). Chaque commande lancée
// (slash, préfixe, menu) est notée dans command_usage avec detail « usage:<source> ».
// Le site ne reçoit que des totaux par bot et par commande : jamais d'identifiant.
import { sharedQuery } from "./db.js";

export const USAGE_DAYS = 30;
export const USAGE_MAX_ROWS = 200;
export const USAGE_SOURCES = Object.freeze(["slash", "prefixe", "menu"]);

export function usageSource(interaction) {
  if (interaction?.__commandPanel) return "menu";
  if (interaction?.__prefixBridge) return "prefixe";
  return "slash";
}

/** Ligne command_usage d'une commande lancée (commande racine et sous-commande). */
export function usageEntry(interaction, bot) {
  let sub = "";
  try { sub = interaction.options?.getSubcommand?.(false) ?? ""; } catch { /* sans sous-commande */ }
  return {
    guildId: interaction.guildId, userId: interaction.user?.id, bot,
    command: `${interaction.commandName}${sub ? ` ${sub}` : ""}`.slice(0, 60), outcome: "ok", detail: `usage:${usageSource(interaction)}`,
  };
}

/** Mise en forme bornée pour l'instantané envoyé au site. */
export function shapeUsage(rows, days = USAGE_DAYS) {
  const commands = rows.slice(0, USAGE_MAX_ROWS).map((row) => ({
    bot: String(row.bot).slice(0, 20), command: String(row.command).slice(0, 32),
    count: Math.max(0, Number(row.n) || 0), users: Math.max(0, Number(row.users) || 0),
  }));
  return { days, total: commands.reduce((sum, entry) => sum + entry.count, 0), commands };
}

/** Totaux des `days` derniers jours pour un serveur, null si la base centrale ne répond pas. */
export async function loadCommandUsage(guildId, days = USAGE_DAYS) {
  try {
    const result = await sharedQuery(`SELECT bot, split_part(command, ' ', 1) AS command, count(*)::int AS n, count(DISTINCT user_id)::int AS users
      FROM command_usage WHERE guild_id = $1 AND detail LIKE 'usage:%' AND created_at > now() - make_interval(days => $2)
      GROUP BY 1, 2 ORDER BY n DESC LIMIT ${USAGE_MAX_ROWS}`, [guildId, days]);
    return shapeUsage(result.rows, days);
  } catch {
    return null;
  }
}
