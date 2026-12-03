import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { handleAgentsInteraction } from "./agents-commands.js";

const OWNER = "300000000000000003";
const SYS = "600000000000000006";
const GUILD = "100000000000000001";
const env = { PND_OWNER_DISCORD_ID: OWNER };

function fake(userId, sub, values = {}, roles = []) {
  const calls = [];
  return {
    calls,
    commandName: "agents", guildId: GUILD,
    user: { id: userId }, member: { roles: { cache: new Map(roles.map((r) => [r, {}])) } },
    isChatInputCommand: () => true,
    options: { getSubcommand: () => sub, getString: (n) => values[n] ?? null, getInteger: (n) => values[n] ?? null },
    reply: async (p) => calls.push(["reply", p]),
    deferReply: async (p) => calls.push(["defer", p]),
    editReply: async (p) => calls.push(["edit", p]),
  };
}

test("members without SYS+ are refused; SYS+ role and OWNER pass", async () => {
  const db = new DatabaseSync(":memory:");
  const member = fake("700000000000000007", "missions");
  assert.equal(await handleAgentsInteraction(member, {}, { db, env }), true);
  assert.match(member.calls[0][1].content, /⛔/);
  const sys = fake(SYS, "missions", {}, ["800000000000000008"]);
  await handleAgentsInteraction(sys, { sysPlus: { roleId: "800000000000000008" } }, { db, env });
  assert.match(sys.calls[0][1].content, /Aucune mission/);
});

test("the OWNER launches a mission and receives the report; other commands are ignored", async () => {
  const db = new DatabaseSync(":memory:");
  const owner = fake(OWNER, "mission", { projet: "bilan", objectif: "Point hebdomadaire" });
  await handleAgentsInteraction(owner, {}, { db, env });
  assert.equal(owner.calls[0][0], "defer");
  const embed = owner.calls[1][1].embeds[0].toJSON();
  assert.match(embed.title, /Mission n°1 — Bilan général/);
  assert.ok(embed.fields.some((f) => f.name.startsWith("Recommandations")));
  const report = fake(OWNER, "rapport", { numero: 1 });
  await handleAgentsInteraction(report, {}, { db, env });
  assert.ok(report.calls[0][1].embeds);
  assert.equal(await handleAgentsInteraction({ ...fake(OWNER, "x"), commandName: "autre" }, {}, { db, env }), false);
});
