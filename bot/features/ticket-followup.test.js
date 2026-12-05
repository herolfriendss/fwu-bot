import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "pnd-ticket-followup-")), "economy.sqlite");
const { db } = await import("../database.js");
const f = await import("./ticket-followup.js");

const G = "100000000000000901";
const H = 3_600_000;
const T0 = 1_000_000_000_000;
let n = 0;
function openTicket(userId, createdAt = T0) {
  n += 1;
  const channelId = `40000000000000${String(n).padStart(4, "0")}`;
  const info = db.prepare("INSERT INTO tickets(guild_id,channel_id,user_id,subject,status,created_at) VALUES(?,?,?,?,'open',?)").run(G, channelId, userId, "Aide", createdAt);
  return { id: Number(info.lastInsertRowid), channelId };
}
const due = (now, delay = 4 * H) => f.ticketsToRemind(now, delay).filter((row) => row.guild_id === G).map((row) => row.id);

test("délai de rappel : 4 h par défaut, 1 à 72 h", () => {
  assert.equal(f.reminderDelayMs({}), 4 * H);
  assert.equal(f.reminderDelayMs({ PND_TICKET_REMINDER_HOURS: "12" }), 12 * H);
  assert.equal(f.reminderDelayMs({ PND_TICKET_REMINDER_HOURS: "500" }), 4 * H);
});

test("suivi : rappel sans réponse du staff, une fois par attente", () => {
  const user = "500000000000000001";
  const staff = "500000000000000002";
  const ticket = openTicket(user);
  assert.equal(f.noteTicketMessage({ guildId: G, channelId: ticket.channelId, authorId: user, isStaff: false, now: T0 + 60_000 }), "member");
  assert.equal(f.noteTicketMessage({ guildId: G, channelId: ticket.channelId, authorId: "500000000000000003", isStaff: false, now: T0 }), null, "un autre membre ne compte pas");
  assert.deepEqual(due(T0 + 3 * H), [], "pas encore 4 h");
  assert.deepEqual(due(T0 + 5 * H), [ticket.id]);
  f.markReminded(G, ticket.id, T0 + 5 * H);
  assert.deepEqual(due(T0 + 6 * H), [], "un seul rappel par attente");
  // Le staff répond : plus d'attente.
  assert.equal(f.noteTicketMessage({ guildId: G, channelId: ticket.channelId, authorId: staff, isStaff: true, now: T0 + 6 * H }), "staff");
  assert.deepEqual(due(T0 + 20 * H), []);
  // Le membre relance : nouvelle attente, nouveau rappel possible après le délai.
  f.noteTicketMessage({ guildId: G, channelId: ticket.channelId, authorId: user, isStaff: false, now: T0 + 7 * H });
  assert.deepEqual(due(T0 + 10 * H), []);
  assert.deepEqual(due(T0 + 12 * H), [ticket.id]);
  const row = db.prepare("SELECT first_staff_reply_at FROM ticket_activity WHERE ticket_id=?").get(ticket.id);
  assert.equal(row.first_staff_reply_at, T0 + 6 * H, "la première réponse n'est jamais écrasée");
});

test("rappel publié : le staff assigné, sinon le rôle support", async () => {
  const ticket = openTicket("500000000000000011", T0 - 10 * H);
  db.prepare("DELETE FROM ticket_activity").run();
  db.prepare("UPDATE tickets SET status='closed' WHERE guild_id=? AND id<>?").run(G, ticket.id);
  const sent = [];
  const client = { channels: { fetch: async () => ({ isTextBased: () => true, send: async (payload) => sent.push(payload) }) } };
  const count = await f.runTicketReminders(client, { settingsFor: () => ({ tickets: { supportRoleId: "600000000000000001" } }), now: T0 });
  assert.equal(count, 1);
  assert.match(sent[0].content, /<@&600000000000000001>.*10 h/);
  assert.deepEqual(sent[0].allowedMentions, { roles: ["600000000000000001"] });
  assert.equal(await f.runTicketReminders(client, { now: T0 + H }), 0, "déjà relancé");
});

test("statistiques : ouverts, fermés, première réponse, fermetures par staff", () => {
  const guild = "100000000000000902";
  const now = T0 + 100 * H;
  const insert = db.prepare("INSERT INTO tickets(guild_id,channel_id,user_id,subject,status,created_at,closed_at) VALUES(?,?,?,?,?,?,?)");
  const a = Number(insert.run(guild, "700000000000000001", "u1", "x", "closed", now - 10 * H, now - 5 * H).lastInsertRowid);
  insert.run(guild, "700000000000000002", "u2", "x", "open", now - 2 * H, null);
  db.prepare("INSERT INTO ticket_activity(guild_id,ticket_id,first_staff_reply_at) VALUES(?,?,?)").run(guild, a, now - 9 * H);
  db.prepare("INSERT INTO ticket_events(guild_id,ticket_id,action,actor_id,created_at) VALUES(?,?,?,?,?)").run(guild, a, "closed", "staff1", now - 5 * H);
  const stats = f.ticketStats(guild, 30, now);
  assert.equal(stats.opened, 2);
  assert.equal(stats.closed, 1);
  assert.equal(stats.openNow, 1);
  assert.equal(stats.waiting, 1);
  assert.equal(stats.averageFirstReplyMs, H);
  assert.deepEqual(stats.closers, [{ userId: "staff1", count: 1 }]);
  const text = f.formatTicketStats(stats);
  assert.match(text, /\*\*1 h\*\*/);
  assert.match(text, /<@staff1> · 1/);
  assert.equal(f.ticketStats("100000000000000903", 30, now).averageFirstReplyMs, null, "pas de mesure : null");
});
