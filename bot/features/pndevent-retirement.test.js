import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "fwu-pndevent-")), "db.sqlite");
const { db } = await import("../database.js");
const ret = await import("./pndevent-retirement.js");
const { handleOrganizationMessage } = await import("../organization-commands.js");

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 20, 12);
const G = "900000000000000801";

test("aucune date de retrait tant que /event n'est pas en service ; la date est inscrite une seule fois", () => {
  assert.equal(ret.aliasRetirementOf(G), null);
  assert.doesNotMatch(ret.aliasNotice(G), /retiré après/, "pas de date annoncée avant la mise en service");
  assert.equal(ret.markEventLive(G, T0), T0);
  assert.equal(ret.markEventLive(G, T0 + 5 * DAY), T0, "un redémarrage ne repousse pas la date");
  assert.equal(ret.aliasRetirementOf(G).endsAt, T0 + 30 * DAY);
  assert.match(ret.aliasNotice(G), new RegExp(`<t:${Math.floor((T0 + 30 * DAY) / 1000)}:D>`));
});

test("bilan au staff : seulement après 30 jours, une seule fois, sans identifiant de membre", () => {
  ret.recordAliasUse(G, T0 + DAY);
  ret.recordAliasUse(G, T0 + DAY);
  ret.recordAliasUse(G, T0 + 28 * DAY);
  assert.deepEqual(ret.claimDueAliasReports(T0 + 30 * DAY - 1), []);
  assert.deepEqual(ret.claimDueAliasReports(T0 + 30 * DAY, { isAllowedGuild: () => false }), [], "serveur non autorisé : rien");
  const [report] = ret.claimDueAliasReports(T0 + 30 * DAY);
  assert.deepEqual({ ...report }, { guildId: G, liveAt: T0, uses: 3, lastWeek: 1 });
  assert.match(ret.aliasReportText(report), /3\*\* depuis.*1\*\* ces 7 derniers jours/);
  assert.deepEqual(ret.claimDueAliasReports(T0 + 31 * DAY), [], "pas deux fois (redémarrage compris)");
  const columns = db.prepare("PRAGMA table_info(event_alias_usage)").all().map((c) => c.name);
  assert.deepEqual(columns, ["guild_id", "day", "uses"], "aucun identifiant de membre conservé");
});

test("=pndevent : usage compté et réponse qui annonce /event, données inchangées", async () => {
  const guild = "900000000000000802";
  const replies = [];
  const message = { guild: { id: guild }, author: { id: "900000000000000811", bot: false }, content: "=pndevent list", reply: async (p) => { replies.push(p); } };
  assert.equal(await handleOrganizationMessage(message), true);
  assert.match(replies[0].content, /Aucun événement à venir\.\nℹ️ `\/pndevent` est l'ancien nom de `\/event`/);
  assert.equal(ret.aliasUsesSince(guild, Date.now() - DAY), 1);
});
