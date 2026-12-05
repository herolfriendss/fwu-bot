// Suivi des tickets (DISPATCH, décision OWNER du 05/12) :
//   • qui attend qui : premier message du staff, derniers messages du membre et du staff ;
//   • rappel dans le ticket quand le membre attend une réponse depuis trop longtemps
//     (4 h par défaut, PND_TICKET_REMINDER_HOURS de 1 à 72), une seule fois par attente ;
//   • /ticket stats : tickets ouverts, fermés, délai moyen de première réponse, fermetures par staff.
// Seules des dates sont gardées : jamais le contenu des messages.
import { db } from "../database.js";
import "../ticket-records.js"; // crée ticket_events (fermetures par staff)

db.exec(`CREATE TABLE IF NOT EXISTS ticket_activity (
  guild_id TEXT NOT NULL, ticket_id INTEGER NOT NULL,
  first_staff_reply_at INTEGER, last_member_at INTEGER, last_staff_at INTEGER, reminded_at INTEGER,
  PRIMARY KEY (guild_id, ticket_id)
)`);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export function reminderDelayMs(env = process.env) {
  const hours = Number.parseInt(env.PND_TICKET_REMINDER_HOURS ?? "", 10);
  return (Number.isInteger(hours) && hours >= 1 && hours <= 72 ? hours : 4) * HOUR;
}

/** Note un message posté dans un ticket ouvert. `isStaff` : le membre fait partie du support. */
export function noteTicketMessage({ guildId, channelId, authorId, isStaff, now = Date.now() }) {
  const ticket = db.prepare("SELECT id, user_id FROM tickets WHERE guild_id=? AND channel_id=? AND status='open'").get(guildId, channelId);
  if (!ticket) return null;
  db.prepare("INSERT INTO ticket_activity(guild_id,ticket_id) VALUES(?,?) ON CONFLICT DO NOTHING").run(guildId, ticket.id);
  if (authorId === ticket.user_id) {
    db.prepare("UPDATE ticket_activity SET last_member_at=? WHERE guild_id=? AND ticket_id=?").run(now, guildId, ticket.id);
    return "member";
  }
  if (!isStaff) return null;
  db.prepare("UPDATE ticket_activity SET first_staff_reply_at=COALESCE(first_staff_reply_at, ?), last_staff_at=? WHERE guild_id=? AND ticket_id=?")
    .run(now, now, guildId, ticket.id);
  return "staff";
}

/**
 * Tickets à relancer : le membre attend (aucune réponse du staff, ou son dernier message est plus
 * récent que celui du staff) depuis plus que le délai, et aucun rappel n'a été fait pour cette attente.
 */
export function ticketsToRemind(now = Date.now(), delay = reminderDelayMs()) {
  const rows = db.prepare(`SELECT t.id, t.guild_id, t.channel_id, t.user_id, t.claimed_by, t.created_at,
      a.first_staff_reply_at, a.last_member_at, a.last_staff_at, a.reminded_at
    FROM tickets t LEFT JOIN ticket_activity a ON a.guild_id=t.guild_id AND a.ticket_id=t.id
    WHERE t.status='open'`).all();
  return rows.filter((row) => {
    const waitingSince = row.last_staff_at == null
      ? Number(row.created_at)
      : row.last_member_at != null && Number(row.last_member_at) > Number(row.last_staff_at) ? Number(row.last_member_at) : null;
    if (waitingSince == null || now - waitingSince < delay) return false;
    return row.reminded_at == null || Number(row.reminded_at) < waitingSince;
  }).map((row) => ({ ...row, waitingMs: now - (row.last_staff_at == null ? Number(row.created_at) : Number(row.last_member_at)) }));
}

export function markReminded(guildId, ticketId, now = Date.now()) {
  db.prepare("INSERT INTO ticket_activity(guild_id,ticket_id,reminded_at) VALUES(?,?,?) ON CONFLICT(guild_id,ticket_id) DO UPDATE SET reminded_at=excluded.reminded_at")
    .run(guildId, ticketId, now);
}

export function formatWait(ms) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest ? `${hours} h ${rest} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days} j ${hours % 24} h` : `${days} j`;
}

/** Publie les rappels. `settingsFor(guildId)` donne les réglages (rôle support). */
export async function runTicketReminders(client, { settingsFor = () => null, isAllowedGuild = () => true, record = () => {}, now = Date.now() } = {}) {
  let sent = 0;
  for (const row of ticketsToRemind(now)) {
    if (!isAllowedGuild(row.guild_id)) continue;
    const channel = await client.channels.fetch(row.channel_id).catch(() => null);
    if (!channel?.isTextBased?.()) { markReminded(row.guild_id, row.id, now); continue; }
    const supportRoleId = settingsFor(row.guild_id)?.tickets?.supportRoleId ?? null;
    const target = row.claimed_by ? `<@${row.claimed_by}>` : supportRoleId ? `<@&${supportRoleId}>` : "le staff";
    const ok = await channel.send({
      content: `⏰ ${target} : ce ticket attend une réponse depuis **${formatWait(row.waitingMs)}**.`,
      allowedMentions: row.claimed_by ? { users: [row.claimed_by] } : supportRoleId ? { roles: [supportRoleId] } : { parse: [] },
    }).then(() => true, () => false);
    markReminded(row.guild_id, row.id, now);
    if (ok) { sent += 1; record("ticket_reminder_sent"); }
  }
  return sent;
}

/** Pur (lecture) : statistiques du support sur `days` jours. Valeurs absentes : null. */
export function ticketStats(guildId, days = 30, now = Date.now()) {
  const since = now - days * DAY;
  const opened = Number(db.prepare("SELECT COUNT(*) AS n FROM tickets WHERE guild_id=? AND created_at>=?").get(guildId, since).n);
  const closed = Number(db.prepare("SELECT COUNT(*) AS n FROM tickets WHERE guild_id=? AND closed_at>=?").get(guildId, since).n);
  const openNow = Number(db.prepare("SELECT COUNT(*) AS n FROM tickets WHERE guild_id=? AND status='open'").get(guildId).n);
  const firstReply = db.prepare(`SELECT AVG(a.first_staff_reply_at - t.created_at) AS avg, COUNT(*) AS n FROM tickets t
    JOIN ticket_activity a ON a.guild_id=t.guild_id AND a.ticket_id=t.id
    WHERE t.guild_id=? AND t.created_at>=? AND a.first_staff_reply_at IS NOT NULL`).get(guildId, since);
  const waiting = ticketsToRemind(now, 0).filter((row) => row.guild_id === guildId).length;
  const closers = db.prepare(`SELECT actor_id AS userId, COUNT(*) AS n FROM ticket_events
    WHERE guild_id=? AND action='closed' AND created_at>=? AND actor_id IS NOT NULL
    GROUP BY actor_id ORDER BY n DESC LIMIT 10`).all(guildId, since);
  return {
    days, opened, closed, openNow, waiting,
    averageFirstReplyMs: Number(firstReply?.n) ? Math.round(Number(firstReply.avg)) : null,
    measuredReplies: Number(firstReply?.n ?? 0),
    closers: closers.map((row) => ({ userId: row.userId, count: Number(row.n) })),
  };
}

export function formatTicketStats(stats) {
  const lines = [
    `📊 **Support : ${stats.days} derniers jours**`,
    `Ouverts : **${stats.opened}** · fermés : **${stats.closed}** · encore ouverts : **${stats.openNow}** (dont **${stats.waiting}** en attente du staff)`,
    `Délai moyen de première réponse : ${stats.averageFirstReplyMs == null ? "pas encore mesuré" : `**${formatWait(stats.averageFirstReplyMs)}** (${stats.measuredReplies} ticket${stats.measuredReplies > 1 ? "s" : ""} mesuré${stats.measuredReplies > 1 ? "s" : ""})`}`,
  ];
  if (stats.closers.length) {
    lines.push("", "**Fermetures par membre du staff**");
    stats.closers.forEach((row, index) => lines.push(`${index + 1}. <@${row.userId}> · ${row.count}`));
  }
  lines.push("", "_Délais mesurés depuis l'activation du suivi ; la note moyenne est dans `/ticket notes`._");
  return lines.join("\n").slice(0, 1990);
}
