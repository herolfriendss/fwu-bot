// EVENT — commande unique `/event` (décision 162 : E-1 B, E-3 C).
//
//  • `/event` réunit l'ancien `/event` (création, liste, suppression) et `/pndevent` (inscription,
//    désinscription, annulation). Les deux écrivaient déjà dans les mêmes tables (`events`, `event_signups`) :
//    aucune copie de données n'est nécessaire, et rien n'est supprimé. `/event supprimer` annule désormais
//    l'événement (les inscriptions sont conservées) au lieu d'effacer la ligne.
//  • Calendrier des 30 prochains jours, par semaine.
//  • Événement Discord programmé (onglet « Événements ») créé avec l'événement, annulé avec lui, si le bot
//    a la permission « Gérer les événements » ; sinon l'événement fonctionne sans.
//  • Rappels privés aux inscrits 24 h et 1 h avant, désactivables par chaque membre ; chaque rappel est
//    réservé en base avant l'envoi, donc jamais envoyé deux fois, même avec plusieurs bots.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits as P } from "discord.js";
import { db, transaction } from "../database.js";
import { parseEventDate } from "../games-policy.js";
import { cancelCommunityEvent, listCommunityEventSignups, signUpCommunityEvent } from "../organization.js";
import { leaveEventAndTeam, teamOf } from "./event-teams.js";
import { RESULT_SUBCOMMANDS, handleResultSubcommand, liveResult } from "./event-results.js";

export const EVENT_COMMANDS = new Set(["event"]);
export const EVENT_RULES = Object.freeze({ calendarDays: 30, reminders: [["1h", 3_600_000], ["24h", 86_400_000]], scheduledDurationMs: 2 * 3_600_000 });
const ts = (ms, style = "F") => `<t:${Math.floor(Number(ms) / 1000)}:${style}>`;
const noMentions = { parse: [] };

function addColumnOnce(sql) {
  try { db.exec(sql); return true; } catch (error) {
    if (/duplicate column name/i.test(String(error?.message ?? ""))) return false;
    throw error;
  }
}

// Migration additive : l'annonce de début avait son propre drapeau partagé avec le rappel 24 h de
// `/pndevent` (`notified`), si bien qu'un rappel empêchait l'annonce. Les événements passés sont marqués
// comme annoncés pour ne rien republier.
if (addColumnOnce("ALTER TABLE events ADD COLUMN start_announced INTEGER NOT NULL DEFAULT 0")) {
  db.prepare("UPDATE events SET start_announced=1 WHERE starts_at<=?").run(Date.now());
}
addColumnOnce("ALTER TABLE events ADD COLUMN discord_event_id TEXT");
db.exec(`
  CREATE TABLE IF NOT EXISTS event_member_reminders (
    guild_id TEXT NOT NULL, event_id INTEGER NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('24h','1h')),
    sent_at INTEGER NOT NULL, delivered INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (guild_id, event_id, user_id, kind)
  );
  CREATE TABLE IF NOT EXISTS event_reminder_prefs (
    guild_id TEXT NOT NULL, user_id TEXT NOT NULL, enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), updated_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id)
  );
`);

export function eventById(guildId, id) {
  return db.prepare("SELECT * FROM events WHERE guild_id=? AND id=?").get(String(guildId), Number(id)) ?? null;
}

const signupCount = (guildId, id) => Number(db.prepare("SELECT COUNT(*) AS n FROM event_signups WHERE guild_id=? AND event_id=?").get(String(guildId), Number(id)).n);

/** Prochains événements non annulés (y compris ceux commencés depuis moins d'une heure). */
export function upcomingEvents(guildId, now = Date.now(), limit = 10) {
  return db.prepare("SELECT * FROM events WHERE guild_id=? AND cancelled_at IS NULL AND starts_at>? ORDER BY starts_at, id LIMIT ?").all(String(guildId), now - 3_600_000, limit);
}

/** Pur : regroupe des événements par semaine (lundi, heure de Paris) sur les `days` prochains jours. */
export function calendarWeeks(rows, now = Date.now(), days = EVENT_RULES.calendarDays) {
  const end = now + days * 86_400_000;
  const weeks = new Map();
  for (const row of rows) {
    const at = Number(row.starts_at);
    if (at < now || at > end) continue;
    const local = new Date(new Date(at).toLocaleString("en-US", { timeZone: "Europe/Paris" }));
    local.setDate(local.getDate() - ((local.getDay() + 6) % 7));
    const key = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}`;
    if (!weeks.has(key)) weeks.set(key, []);
    weeks.get(key).push(row);
  }
  return [...weeks.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([monday, events]) => ({ monday, events }));
}

export function remindersEnabled(guildId, userId) {
  const row = db.prepare("SELECT enabled FROM event_reminder_prefs WHERE guild_id=? AND user_id=?").get(String(guildId), String(userId));
  return row ? Boolean(row.enabled) : true;
}

export function setRemindersEnabled(guildId, userId, enabled, now = Date.now()) {
  db.prepare(`INSERT INTO event_reminder_prefs(guild_id,user_id,enabled,updated_at) VALUES(?,?,?,?)
    ON CONFLICT(guild_id,user_id) DO UPDATE SET enabled=excluded.enabled, updated_at=excluded.updated_at`).run(String(guildId), String(userId), enabled ? 1 : 0, now);
}

/** Pur : quel rappel est dû pour un événement qui commence à `startsAt` ? ("1h", "24h" ou null). */
export function dueReminderKind(startsAt, now = Date.now()) {
  const left = Number(startsAt) - now;
  if (left <= 0) return null;
  for (const [kind, window] of EVENT_RULES.reminders) if (left <= window) return kind;
  return null;
}

/**
 * Réserve les rappels dus (une ligne par membre, événement et type) et les rend à envoyer.
 * Le rappel 1 h remplace le 24 h quand l'inscription est tardive : le 24 h est alors marqué sans envoi.
 */
export function claimDueReminders(now = Date.now(), { isAllowedGuild = () => true } = {}) {
  const rows = db.prepare(`SELECT e.guild_id, e.id, e.title, e.starts_at, s.user_id FROM events e
    JOIN event_signups s ON s.guild_id=e.guild_id AND s.event_id=e.id
    WHERE e.cancelled_at IS NULL AND e.starts_at>? AND e.starts_at<=?`).all(now, now + 86_400_000);
  const claim = db.prepare("INSERT OR IGNORE INTO event_member_reminders(guild_id,event_id,user_id,kind,sent_at) VALUES(?,?,?,?,?)");
  return transaction(() => {
    const out = [];
    for (const row of rows) {
      if (!isAllowedGuild(row.guild_id) || !remindersEnabled(row.guild_id, row.user_id)) continue;
      const kind = dueReminderKind(row.starts_at, now);
      if (!kind) continue;
      if (kind === "1h") claim.run(row.guild_id, row.id, row.user_id, "24h", now); // trop tard pour le 24 h
      if (Number(claim.run(row.guild_id, row.id, row.user_id, kind, now).changes)) out.push({ guildId: row.guild_id, eventId: Number(row.id), userId: row.user_id, kind, title: row.title, startsAt: Number(row.starts_at) });
    }
    return out;
  });
}

export function reminderText(reminder, guildName) {
  const when = reminder.kind === "1h" ? "dans moins d'une heure" : "dans moins de 24 heures";
  return `⏰ Rappel : **${reminder.title}**${guildName ? ` (${guildName})` : ""} commence ${when}, ${ts(reminder.startsAt)}.\nTu ne veux plus de rappels ? \`/event rappels actif:false\` sur le serveur.`;
}

export async function runEventReminders(client, { now = Date.now(), isAllowedGuild = () => true, record = () => {} } = {}) {
  const due = claimDueReminders(now, { isAllowedGuild: (id) => isAllowedGuild(id) && client.guilds.cache.has(id) });
  for (const reminder of due) {
    const guild = client.guilds.cache.get(reminder.guildId);
    const user = await client.users.fetch(reminder.userId).catch(() => null);
    const sent = await user?.send({ content: reminderText(reminder, guild?.name), allowedMentions: noMentions }).then(() => true, () => false);
    if (sent) db.prepare("UPDATE event_member_reminders SET delivered=1 WHERE guild_id=? AND event_id=? AND user_id=? AND kind=?").run(reminder.guildId, reminder.eventId, reminder.userId, reminder.kind);
    else record("event_reminder_error"); // messages privés fermés : pas de nouvel essai, pour ne jamais insister
  }
  return due.length;
}

// ------------------------------------------------------------------ événement Discord programmé
const canManageEvents = (guild) => Boolean(guild?.members?.me?.permissions?.has?.(P.ManageEvents));

export async function createScheduledEvent(guild, event) {
  if (!canManageEvents(guild) || !guild.scheduledEvents?.create) return null;
  const start = Number(event.starts_at);
  const created = await guild.scheduledEvents.create({
    name: event.title.slice(0, 100),
    scheduledStartTime: new Date(start),
    scheduledEndTime: new Date(start + EVENT_RULES.scheduledDurationMs),
    privacyLevel: 2, // GuildOnly
    entityType: 3, // External
    entityMetadata: { location: "Sur le serveur" },
    description: `${event.description ? `${event.description.slice(0, 900)}\n\n` : ""}Inscription : /event rejoindre id:${event.id}`,
  }).catch(() => null);
  if (created?.id) db.prepare("UPDATE events SET discord_event_id=? WHERE guild_id=? AND id=?").run(created.id, guild.id, event.id);
  return created?.id ?? null;
}

export async function cancelScheduledEvent(guild, event) {
  if (!event?.discord_event_id || !guild?.scheduledEvents?.delete) return false;
  return guild.scheduledEvents.delete(event.discord_event_id).then(() => true, () => false);
}

// ------------------------------------------------------------------ Discord
const isEventStaff = (interaction) => Boolean(interaction.guild?.ownerId === interaction.user.id
  || interaction.memberPermissions?.has?.(P.ManageGuild) || interaction.memberPermissions?.has?.(P.ManageEvents));

export const signupButtons = (id) => [new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`event:join:${id}`).setLabel("S'inscrire").setStyle(ButtonStyle.Success),
  new ButtonBuilder().setCustomId(`event:leave:${id}`).setLabel("Se désinscrire").setStyle(ButtonStyle.Secondary),
)];

const line = (row) => `\`#${row.id}\` **${row.title}** · ${ts(row.starts_at)} · ${signupCount(row.guild_id, row.id)} inscrit(s)`;

function join(guildId, id, userId, now) {
  const result = signUpCommunityEvent(String(guildId), Number(id), String(userId), now);
  return result.signedUp ? `✅ Tu es inscrit(e) à l'événement **#${id}**. Rappels privés 24 h et 1 h avant${remindersEnabled(guildId, userId) ? "" : " (désactivés chez toi)"}.` : `Tu es déjà inscrit(e) à l'événement **#${id}**.`;
}

function leave(guildId, id, userId) {
  const team = teamOf(guildId, id, userId);
  if (!leaveEventAndTeam(guildId, id, userId).left) return "Tu n'étais pas inscrit(e) à cet événement.";
  return `Tu as quitté l'événement **#${id}**${team ? ` et l'équipe **${team.name}**` : ""}.`;
}

export async function handleEventCommand(interaction, { now = Date.now(), record = () => {} } = {}) {
  const sub = interaction.options.getSubcommand();
  const guild = interaction.guild;
  const uid = interaction.user.id;
  if (RESULT_SUBCOMMANDS.has(sub)) return handleResultSubcommand(interaction, sub, { now });
  if (sub === "creer") {
    if (!isEventStaff(interaction)) throw new Error("Créer un événement demande la permission Gérer le serveur ou Gérer les événements.");
    const startsAt = parseEventDate(interaction.options.getString("date", true), now);
    if (!startsAt || startsAt < now + 60_000 || startsAt > now + 365 * 86_400_000) throw new Error("Date invalide : `JJ/MM/AAAA HH:mm` ou ISO, entre une minute et un an à partir de maintenant.");
    const title = interaction.options.getString("titre", true).replace(/@/g, "＠").trim().slice(0, 100);
    if (!title) throw new Error("Titre requis.");
    const description = (interaction.options.getString("description") ?? "").replace(/@/g, "＠").trim().slice(0, 1000);
    const info = db.prepare("INSERT INTO events(guild_id,title,description,starts_at,host_id,channel_id,notified,created_at) VALUES(?,?,?,?,?,?,0,?)")
      .run(guild.id, title, description, startsAt, uid, interaction.channelId ?? null, now);
    const event = eventById(guild.id, info.lastInsertRowid);
    record("event_created");
    const scheduled = await createScheduledEvent(guild, event);
    return {
      public: true,
      content: `📅 **${title}** · ${ts(startsAt)} (${ts(startsAt, "R")})\n${description || "_Sans description._"}\nOrganisé par <@${uid}> · événement \`#${event.id}\`${scheduled ? " · ajouté à l'onglet Événements du serveur" : ""}.`,
      components: signupButtons(event.id),
    };
  }
  if (sub === "liste") {
    const rows = upcomingEvents(guild.id, now);
    return rows.length ? `📅 **Prochains événements**\n${rows.map(line).join("\n")}` : "📅 Aucun événement prévu.";
  }
  if (sub === "calendrier") {
    const weeks = calendarWeeks(upcomingEvents(guild.id, now, 100), now);
    if (!weeks.length) return `📆 Aucun événement dans les ${EVENT_RULES.calendarDays} prochains jours.`;
    return `📆 **Calendrier des ${EVENT_RULES.calendarDays} prochains jours**\n${weeks.map((w) => `**Semaine du ${w.monday.split("-").reverse().join("/")}**\n${w.events.map(line).join("\n")}`).join("\n\n")}`;
  }
  const id = sub === "rappels" ? null : interaction.options.getInteger("id", true);
  if (sub === "infos") {
    const event = eventById(guild.id, id);
    if (!event) throw new Error("Événement introuvable sur ce serveur.");
    const signups = listCommunityEventSignups(guild.id, Number(id));
    const shown = signups.slice(0, 30).map((s) => `<@${s.userId}>`).join(", ");
    const result = liveResult(guild.id, id);
    const resultLine = result ? `\nRésultats : ${{ pending: `en attente, contestables jusqu'au ${ts(result.contest_until)}`, contested: "contestés, le staff doit trancher", confirmed: "confirmés" }[result.status]}${result.reward_status === "due" ? " · récompense en attente de la caisse" : result.reward_status === "paid" ? " · récompense versée" : ""}.` : "";
    const reward = Number(event.reward_pnd ?? 0) ? `\nRécompense : ${Number(event.reward_pnd).toLocaleString("fr-FR")} PND depuis la caisse${event.winner_role_id ? ` et le rôle <@&${event.winner_role_id}> pendant 7 jours` : ""}.` : "";
    return `📅 **${event.title}** \`#${event.id}\`${event.cancelled_at ? " — **annulé**" : ""}\n${ts(event.starts_at)} · organisé par <@${event.host_id}>\n${event.description || "_Sans description._"}\n**${signups.length} inscrit(s)**${shown ? ` : ${shown}${signups.length > 30 ? "…" : ""}` : ""}${reward}${resultLine}`;
  }
  if (sub === "rejoindre") return join(guild.id, id, uid, now);
  if (sub === "quitter") return leave(guild.id, id, uid);
  if (sub === "annuler" || sub === "supprimer") {
    const staff = isEventStaff(interaction);
    cancelCommunityEvent(guild.id, Number(id), uid, { now, authorizeActor: ({ actorId }) => actorId === uid && staff });
    const cancelledScheduled = await cancelScheduledEvent(guild, eventById(guild.id, id));
    return `🛑 Événement **#${id}** annulé${cancelledScheduled ? " (retiré de l'onglet Événements)" : ""}. Les inscriptions sont conservées dans l'historique.`;
  }
  if (sub === "rappels") {
    const enabled = interaction.options.getBoolean("actif", true);
    setRemindersEnabled(guild.id, uid, enabled, now);
    return enabled ? "🔔 Rappels privés activés (24 h et 1 h avant tes événements)." : "🔕 Rappels privés désactivés sur ce serveur.";
  }
  return "Action inconnue.";
}

async function handleEventButton(interaction) {
  const match = /^event:(join|leave):(\d+)$/.exec(String(interaction.customId ?? ""));
  if (!interaction.isButton?.() || !match) return false;
  let content;
  try {
    content = match[1] === "join" ? join(interaction.guildId, Number(match[2]), interaction.user.id, Date.now()) : leave(interaction.guildId, Number(match[2]), interaction.user.id);
  } catch (error) {
    content = `❌ ${error instanceof Error ? error.message : "Action impossible."}`;
  }
  await interaction.reply({ content, ephemeral: true, allowedMentions: noMentions });
  return true;
}

/** Point d'entrée du routeur : `/event` et ses boutons. Toujours une réponse. */
export async function handleEventInteraction(interaction, options = {}) {
  if (await handleEventButton(interaction)) return true;
  if (!interaction.isChatInputCommand?.() || !EVENT_COMMANDS.has(interaction.commandName)) return false;
  if (!interaction.guild) { await interaction.reply({ content: "Cette commande s'utilise sur un serveur.", ephemeral: true }); return true; }
  try {
    const result = await handleEventCommand(interaction, options);
    const payload = typeof result === "string" ? { content: result } : { ...result };
    const isPublic = Boolean(payload.public);
    delete payload.public;
    await interaction.reply({ ...payload, ephemeral: !isPublic, allowedMentions: noMentions });
  } catch (error) {
    const content = `❌ ${error instanceof Error ? error.message : "Action impossible."}`;
    if (interaction.replied || interaction.deferred) await interaction.followUp({ content, ephemeral: true }).catch(() => {});
    else await interaction.reply({ content, ephemeral: true }).catch(() => {});
  }
  return true;
}
