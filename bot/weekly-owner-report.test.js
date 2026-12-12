import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  buildWeeklyReport, noteWeeklyEvent, reportDue, runWeeklyOwnerReport, setWeeklyReportDbForTests, weekKey, weeklyEventCounts,
} from "./weekly-owner-report.js";

const MONDAY_9H = Date.UTC(2026, 11, 14, 9); // lundi 14/12/2026, semaine 51
const MONDAY_7H = Date.UTC(2026, 11, 14, 7);
const fresh = () => setWeeklyReportDbForTests(new DatabaseSync(":memory:"));

test("semaine ISO : lundi → dimanche, changement d'année", () => {
  assert.equal(weekKey(MONDAY_9H), "2026-W51");
  assert.equal(weekKey(Date.UTC(2026, 11, 20, 23)), "2026-W51");
  assert.equal(weekKey(Date.UTC(2026, 11, 13, 23)), "2026-W50");
  assert.equal(weekKey(Date.UTC(2027, 0, 1)), "2026-W53");
  assert.equal(weekKey(Date.UTC(2027, 0, 4)), "2027-W01");
});

test("échéance : lundi à partir de 8 h UTC, semaine passée, une seule fois, rattrapage si le bot était arrêté", () => {
  const none = () => false;
  assert.equal(reportDue(MONDAY_7H, none), null);
  assert.equal(reportDue(MONDAY_9H, none), "2026-W50");
  assert.equal(reportDue(MONDAY_9H, (w) => w === "2026-W50"), null);
  assert.equal(reportDue(Date.UTC(2026, 11, 16, 3), none), "2026-W50", "mercredi : rattrapage");
});

test("événements : codes fixes seulement, comptés par semaine", () => {
  fresh();
  assert.equal(noteWeeklyEvent("relay_error", MONDAY_9H), true);
  noteWeeklyEvent("relay_error", MONDAY_9H);
  assert.equal(noteWeeklyEvent("message de membre <@1>", MONDAY_9H), false);
  assert.equal(noteWeeklyEvent("Token=abc", MONDAY_9H), false);
  assert.deepEqual([...weeklyEventCounts("2026-W51")], [["relay_error", 2]]);
  assert.equal(weeklyEventCounts("2026-W50").size, 0);
});

test("rapport : bots, incidents, sécurité, sanctions, activité, sauvegardes, à faire ; jamais de nom de produit", () => {
  const embed = buildWeeklyReport({
    week: "2026-W50",
    fleet: { fwu: "online", guard: "down", suckme: "stopped" },
    labels: { fwu: "Bot principal", guard: "GUARD", suckme: "SUCK ME" },
    events: new Map([["relay_error", 25], ["antinuke_triggered", 1], ["banword_join_unverified", 2], ["weekly_owner_report_sent", 1]]),
    guilds: [{ name: "Serveur A", members: 120, sanctions: { total7d: 9, byAction7d: { ban: 2, kick: 1, warn: 6 } } }, { name: "Serveur B", members: null, sanctions: null }],
    backupLine: "🟧 Dernière sauvegarde <t:1:R>, mais **sans copie hors du VPS**.",
  });
  const text = JSON.stringify(embed);
  assert.doesNotMatch(text, /FWU/);
  const field = (name) => embed.fields.find((f) => f.name.includes(name)).value;
  assert.match(field("État des bots"), /GUARD : 🔴 hors ligne/);
  assert.match(field("Incidents"), /`relay_error` × 25/);
  assert.doesNotMatch(field("Incidents"), /weekly_owner_report_sent/);
  assert.match(field("sécurité"), /antinuke_triggered[\s\S]*banword_join_unverified/);
  assert.match(field("Sanctions"), /Serveur A\*\* : 9 au total · 2 bannissements, 1 expulsions, 6 avertissements/);
  assert.match(field("Sanctions"), /Serveur B\*\* : indisponible/, "jamais 0 inventé");
  assert.match(field("Activité"), /Serveur B\*\* : indisponible/);
  const todo = field("À faire");
  for (const expected of [/GUARD/, /SUCK ME/, /Sauvegardes/, /Base centrale injoignable/, /Sanctions illisibles/, /relay_error/]) assert.match(todo, expected);
  assert.equal(embed.color, 0xf59e0b);
  assert.ok(embed.fields.every((f) => f.value.length <= 1024));
});

test("rapport : semaine calme → rien à faire", () => {
  const embed = buildWeeklyReport({ week: "2026-W50", fleet: { fwu: "online" }, guilds: [{ name: "A", members: 3, sanctions: { total7d: 0, byAction7d: {} } }], backupLine: "🟢 Dernière sauvegarde <t:1:R>, copiée hors du VPS (restauration d'essai réussie, chiffrée)." });
  assert.match(embed.description, /Rien ne demande/);
  assert.equal(embed.fields.find((f) => f.name.includes("À faire")).value, "Rien.");
});

test("envoi : première mise en service sans envoi, puis une fois par semaine, nouvel essai si le MP échoue, désactivable", async () => {
  fresh();
  const sent = [];
  const collect = async () => ({ fleet: { fwu: "online" }, guilds: [], backupLine: null });
  const sendToOwner = async (embed) => { sent.push(embed); return true; };
  assert.deepEqual(await runWeeklyOwnerReport({ now: MONDAY_9H, env: {}, collect, sendToOwner }), { week: "2026-W50", sent: false, baseline: true });
  assert.equal(sent.length, 0, "semaine non comptée : pas de faux « Aucun »");
  const next = MONDAY_9H + 7 * 86_400_000;
  noteWeeklyEvent("relay_error", MONDAY_9H + 3_600_000);
  assert.deepEqual(await runWeeklyOwnerReport({ now: next, env: { PND_WEEKLY_OWNER_REPORT: "off" }, collect, sendToOwner }), null);
  assert.deepEqual(await runWeeklyOwnerReport({ now: next, env: {}, collect, sendToOwner: async () => false }), { week: "2026-W51", sent: false });
  assert.deepEqual(await runWeeklyOwnerReport({ now: next, env: {}, collect, sendToOwner }), { week: "2026-W51", sent: true });
  assert.match(JSON.stringify(sent[0]), /relay_error/);
  assert.equal(await runWeeklyOwnerReport({ now: next + 3_600_000, env: {}, collect, sendToOwner }), null, "jamais deux fois");
  setWeeklyReportDbForTests(null);
});
