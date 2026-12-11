import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "fwu-events-")), "db.sqlite");
const { db } = await import("../database.js");
const org = await import("../organization.js");
// Base « d'avant » : la colonne start_announced n'existe pas encore quand ces lignes sont écrites.
const LEGACY_G = "900000000000000299";
const legacyNow = Date.now();
db.prepare("INSERT INTO events(guild_id,title,description,starts_at,host_id,channel_id,notified,created_at) VALUES(?,?,?,?,?,?,?,?)").run(LEGACY_G, "Passé", "", legacyNow - 3_600_000, "900000000000000311", null, 1, legacyNow - 86_400_000);
db.prepare("INSERT INTO events(guild_id,title,description,starts_at,host_id,channel_id,notified,created_at) VALUES(?,?,?,?,?,?,?,?)").run(LEGACY_G, "À venir, rappel 24 h déjà fait", "", legacyNow + 3_600_000, "900000000000000311", null, 1, legacyNow - 86_400_000);
const ev = await import("./events.js");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 14, 12); // lundi
let seq = 300;
let G = "";
const reset = () => { seq += 1; G = `900000000000000${seq}`; };
const HOST = "900000000000000311";
const AMY = "900000000000000312";
const BEN = "900000000000000313";
const legacyEvent = (startsAt, over = {}) => org.createCommunityEvent(G, HOST, { title: over.title ?? "Soirée quiz", description: "", startsAt, channelId: null }, over.now ?? T0 - DAY);

function interaction(sub, { user = HOST, options = {}, staff = false, guild = {} } = {}) {
  const replies = [];
  return {
    replies,
    commandName: "event", guildId: G, channelId: "900000000000000399",
    guild: { id: G, ownerId: "900000000000000000", name: "Serveur test", members: { me: { permissions: { has: () => false } } }, ...guild },
    user: { id: user }, isChatInputCommand: () => true, isButton: () => false,
    memberPermissions: { has: () => staff },
    options: {
      getSubcommand: () => sub,
      getString: (n) => options[n] ?? null, getInteger: (n) => options[n] ?? null, getBoolean: (n) => options[n] ?? null,
    },
    reply: async (p) => { replies.push(p); },
  };
}

test("fusion sans perte : un événement créé par /pndevent est visible, rejoignable et annulable par /event", async () => {
  reset();
  const id = legacyEvent(T0 + 2 * DAY);
  org.signUpCommunityEvent(G, id, AMY, T0 - HOUR);
  const list = interaction("liste");
  await ev.handleEventInteraction(list, { now: T0 });
  assert.match(list.replies[0].content, new RegExp(`#${id}.*1 inscrit`));
  const joinIt = interaction("rejoindre", { user: BEN, options: { id } });
  await ev.handleEventInteraction(joinIt, { now: T0 });
  assert.match(joinIt.replies[0].content, /inscrit\(e\)/);
  assert.equal(org.listCommunityEventSignups(G, id).length, 2);
  const again = interaction("rejoindre", { user: BEN, options: { id } });
  await ev.handleEventInteraction(again, { now: T0 });
  assert.match(again.replies[0].content, /déjà inscrit/);
});

test("création : réservée au staff, date contrôlée, réponse publique sans mention et boutons d'inscription", async () => {
  reset();
  const denied = interaction("creer", { user: AMY, options: { titre: "Tournoi", date: "2026-12-20T20:00:00Z" } });
  await ev.handleEventInteraction(denied, { now: T0 });
  assert.match(denied.replies[0].content, /Gérer le serveur ou Gérer les événements/);
  assert.equal(denied.replies[0].ephemeral, true);
  const past = interaction("creer", { staff: true, options: { titre: "Tournoi", date: "2026-12-01T20:00:00Z" } });
  await ev.handleEventInteraction(past, { now: T0 });
  assert.match(past.replies[0].content, /Date invalide/);
  const ok = interaction("creer", { staff: true, options: { titre: "Tournoi @everyone", date: "2026-12-20T20:00:00Z" } });
  await ev.handleEventInteraction(ok, { now: T0 });
  assert.equal(ok.replies[0].ephemeral, false);
  assert.deepEqual(ok.replies[0].allowedMentions, { parse: [] });
  assert.doesNotMatch(ok.replies[0].content, /@everyone/, "pas de mention de masse dans le titre");
  assert.equal(ok.replies[0].components.length, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM events WHERE guild_id=?").get(G).n, 1);
});

test("événement Discord programmé : créé si le bot a la permission, sinon l'événement marche sans", async () => {
  reset();
  const calls = [];
  const guild = {
    members: { me: { permissions: { has: () => true } } },
    scheduledEvents: { create: async (data) => { calls.push(["create", data]); return { id: "900000000000000777" }; }, delete: async (id) => { calls.push(["delete", id]); } },
  };
  const created = interaction("creer", { staff: true, guild, options: { titre: "Karaoké", date: "2026-12-20T20:00:00Z", description: "Micro ouvert" } });
  await ev.handleEventInteraction(created, { now: T0 });
  assert.match(created.replies[0].content, /onglet Événements/);
  const [, data] = calls[0];
  assert.equal(data.entityType, 3);
  assert.equal(data.privacyLevel, 2);
  assert.ok(!/FWU/.test(JSON.stringify(data)));
  const row = db.prepare("SELECT * FROM events WHERE guild_id=?").get(G);
  assert.equal(row.discord_event_id, "900000000000000777");
  const cancel = interaction("annuler", { staff: true, guild, options: { id: row.id } });
  await ev.handleEventInteraction(cancel, { now: T0 });
  assert.deepEqual(calls.at(-1), ["delete", "900000000000000777"]);
  assert.match(cancel.replies[0].content, /retiré de l'onglet/);

  const failing = { members: { me: { permissions: { has: () => true } } }, scheduledEvents: { create: async () => { throw new Error("Missing Permissions"); } } };
  const still = interaction("creer", { staff: true, guild: failing, options: { titre: "Blind test", date: "2026-12-21T20:00:00Z" } });
  await ev.handleEventInteraction(still, { now: T0 });
  assert.match(still.replies[0].content, /Blind test/);
  assert.doesNotMatch(still.replies[0].content, /onglet/);
});

test("annuler et l'ancien supprimer : organisateur ou staff, rien n'est effacé", async () => {
  reset();
  const id = legacyEvent(T0 + DAY);
  org.signUpCommunityEvent(G, id, AMY, T0 - HOUR);
  const stranger = interaction("supprimer", { user: AMY, options: { id } });
  await ev.handleEventInteraction(stranger, { now: T0 });
  assert.match(stranger.replies[0].content, /organisateur ou le staff/);
  const host = interaction("supprimer", { user: HOST, options: { id } });
  await ev.handleEventInteraction(host, { now: T0 });
  assert.match(host.replies[0].content, /annulé/);
  const row = ev.eventById(G, id);
  assert.ok(row.cancelled_at, "annulé, pas effacé");
  assert.equal(org.listCommunityEventSignups(G, id).length, 1, "inscriptions conservées");
  const list = interaction("liste");
  await ev.handleEventInteraction(list, { now: T0 });
  assert.match(list.replies[0].content, /Aucun événement/);
});

test("calendrier : 30 jours, groupé par semaine (lundi, heure de Paris), sans les annulés", () => {
  const rows = [
    { id: 1, starts_at: T0 + HOUR }, { id: 2, starts_at: T0 + 6 * DAY }, { id: 3, starts_at: T0 + 7 * DAY },
    { id: 4, starts_at: T0 + 31 * DAY }, { id: 5, starts_at: T0 - HOUR },
  ];
  const weeks = ev.calendarWeeks(rows, T0);
  assert.deepEqual(weeks.map((w) => [w.monday, w.events.map((e) => e.id)]), [["2026-12-14", [1, 2]], ["2026-12-21", [3]]]);
});

test("rappels : 24 h puis 1 h, une seule fois chacun, désactivables, jamais pour un événement annulé", () => {
  reset();
  const id = legacyEvent(T0 + 30 * HOUR);
  org.signUpCommunityEvent(G, id, AMY, T0 - HOUR);
  org.signUpCommunityEvent(G, id, BEN, T0 - HOUR);
  ev.setRemindersEnabled(G, BEN, false, T0);
  const mine = (list) => list.filter((r) => r.guildId === G).map((r) => `${r.userId}:${r.kind}`);
  assert.deepEqual(mine(ev.claimDueReminders(T0)), [], "plus de 24 h avant : rien");
  assert.deepEqual(mine(ev.claimDueReminders(T0 + 7 * HOUR)), [`${AMY}:24h`]);
  assert.deepEqual(mine(ev.claimDueReminders(T0 + 8 * HOUR)), [], "pas deux fois");
  assert.deepEqual(mine(ev.claimDueReminders(T0 + 29 * HOUR + 30 * 60_000)), [`${AMY}:1h`]);
  assert.deepEqual(mine(ev.claimDueReminders(T0 + 29 * HOUR + 40 * 60_000)), []);
  assert.deepEqual(mine(ev.claimDueReminders(T0 + 29 * HOUR + 40 * 60_000, { isAllowedGuild: () => false })), []);

  reset();
  const late = legacyEvent(T0 + 30 * 60_000);
  org.signUpCommunityEvent(G, late, AMY, T0 - HOUR);
  assert.deepEqual(mine(ev.claimDueReminders(T0)), [`${AMY}:1h`], "inscription tardive : seulement le rappel 1 h");
  assert.deepEqual(mine(ev.claimDueReminders(T0 + 60_000)), []);

  reset();
  const cancelled = legacyEvent(T0 + 2 * HOUR);
  org.signUpCommunityEvent(G, cancelled, AMY, T0 - HOUR);
  org.cancelCommunityEvent(G, cancelled, HOST, { now: T0 });
  assert.deepEqual(mine(ev.claimDueReminders(T0 + HOUR + 1)), []);
});

test("envoi des rappels : message privé sans mention, échec enregistré sans nouvel essai", async () => {
  reset();
  const id = legacyEvent(T0 + 20 * HOUR);
  org.signUpCommunityEvent(G, id, AMY, T0 - HOUR);
  org.signUpCommunityEvent(G, id, BEN, T0 - HOUR);
  const sent = [];
  const codes = [];
  const client = {
    guilds: { cache: new Map([[G, { name: "Serveur test" }]]) },
    users: { fetch: async (uid) => ({ send: async (p) => { if (uid === BEN) throw new Error("DM fermés"); sent.push([uid, p]); } }) },
  };
  assert.equal(await ev.runEventReminders(client, { now: T0, record: (c) => codes.push(c), isAllowedGuild: (gid) => gid === G }), 2);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], AMY);
  assert.deepEqual(sent[0][1].allowedMentions, { parse: [] });
  assert.match(sent[0][1].content, /rappels actif:false/);
  assert.deepEqual(codes, ["event_reminder_error"]);
  assert.equal(await ev.runEventReminders(client, { now: T0 + 60_000, isAllowedGuild: (gid) => gid === G }), 0);
});

test("commande rappels et bouton d'inscription : toujours une réponse privée", async () => {
  reset();
  const off = interaction("rappels", { user: AMY, options: { actif: false } });
  await ev.handleEventInteraction(off, { now: T0 });
  assert.equal(ev.remindersEnabled(G, AMY), false);
  assert.equal(off.replies[0].ephemeral, true);
  const id = legacyEvent(T0 + DAY);
  const replies = [];
  const button = (action) => ({ customId: `event:${action}:${id}`, guildId: G, user: { id: AMY }, isButton: () => true, reply: async (p) => replies.push(p) });
  await ev.handleEventInteraction(button("join"));
  assert.match(replies.at(-1).content, /désactivés chez toi/);
  await ev.handleEventInteraction(button("leave"));
  assert.match(replies.at(-1).content, /quitté/);
  assert.ok(replies.every((r) => r.ephemeral));
});

test("migration : événements passés marqués comme annoncés, les futurs gardent leur annonce de début", () => {
  const rows = db.prepare("SELECT title, notified, start_announced FROM events WHERE guild_id=? ORDER BY id").all(LEGACY_G).map((r) => ({ ...r }));
  assert.deepEqual(rows, [
    { title: "Passé", notified: 1, start_announced: 1 },
    { title: "À venir, rappel 24 h déjà fait", notified: 1, start_announced: 0 },
  ]);
});

// ——— Audit de finalisation (10/12, §9) ———

test("inscriptions simultanées et déjà inscrit : une seule ligne par membre ; événement passé ou annulé refusé", async () => {
  reset();
  const id = legacyEvent(T0 + 5 * HOUR);
  const results = await Promise.all(Array.from({ length: 6 }, () => Promise.resolve().then(() => org.signUpCommunityEvent(G, id, AMY, T0))));
  assert.equal(results.filter((r) => r.signedUp).length, 1, "une seule inscription effective");
  assert.equal(org.listCommunityEventSignups(G, id).length, 1);
  assert.throws(() => org.signUpCommunityEvent(G, id, BEN, T0 + 5 * HOUR), /déjà commencé/, "pile à l'heure de début : refusé");
  const cancelled = legacyEvent(T0 + 5 * HOUR, { title: "Annulé" });
  org.cancelCommunityEvent(G, cancelled, HOST, { now: T0 });
  assert.throws(() => org.signUpCommunityEvent(G, cancelled, BEN, T0), /introuvable/);
});

test("rappel après redémarrage : les rappels réclamés sont en base, un processus relancé ne les renvoie pas", () => {
  reset();
  const id = legacyEvent(T0 + 20 * HOUR);
  org.signUpCommunityEvent(G, id, AMY, T0 - HOUR);
  const mine = (list) => list.filter((r) => r.guildId === G).map((r) => `${r.userId}:${r.kind}`);
  assert.deepEqual(mine(ev.claimDueReminders(T0)), [`${AMY}:24h`]);
  // Redémarrage : aucun état en mémoire n'est relu, seule la table event_member_reminders compte.
  const persisted = db.prepare("SELECT kind FROM event_member_reminders WHERE guild_id=? AND event_id=? AND user_id=?").all(G, id, AMY).map((r) => r.kind);
  assert.deepEqual(persisted, ["24h"]);
  assert.deepEqual(mine(ev.claimDueReminders(T0 + 1)), [], "pas de second envoi");
  // Bot éteint pendant la fenêtre d'1 h : au redémarrage avant le début, le rappel 1 h part une fois.
  assert.deepEqual(mine(ev.claimDueReminders(T0 + 19 * HOUR + 50 * 60_000)), [`${AMY}:1h`]);
  // Redémarrage après le début : plus aucun rappel.
  reset();
  const past = legacyEvent(T0 + HOUR);
  org.signUpCommunityEvent(G, past, AMY, T0 - HOUR);
  assert.deepEqual(mine(ev.claimDueReminders(T0 + 2 * HOUR)), [], "événement commencé : rien d'envoyé après coup");
});
