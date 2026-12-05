import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { db } from "../database.js";
import { getQuotaBoard, publishQuotaBoard, quotaBoardEmbed } from "./quota-board.js";

const GUILD = "300000000000000001";
const CHANNEL = "400000000000000001";
beforeEach(() => db.exec("DELETE FROM quota_board_publications"));

const quotas = [
  { command: "ban", tier: 5, maxUses: 2, windowSeconds: 86400 },
  { command: "ban", tier: 50, maxUses: 0, windowSeconds: 86400 },
  { command: "tempmute", tier: 10, maxUses: null, windowSeconds: 1800 },
  { command: "warn", tier: 10, maxUses: 6, windowSeconds: 1800 },
];
const roleTiers = [{ roleId: "500000000000000001", tier: 5 }, { roleId: "500000000000000002", tier: 10 }, { roleId: "500000000000000003", tier: 10 }];

test("tableau : un bloc par palier avec ses rôles et chaque quota", () => {
  const embed = quotaBoardEmbed(quotas, roleTiers, 0);
  const names = embed.fields.map((field) => field.name);
  assert.equal(names[0], "👑 0 % · Owner");
  assert.deepEqual(names.slice(1), ["🎚️ 1 % · All Access", "🎚️ 5 % · Administrateur", "🎚️ 10 % · Modérateur", "🎚️ 50 % · Modérateur test"]);
  const admin = embed.fields[2].value;
  assert.match(admin, /<@&500000000000000001>/);
  assert.match(admin, /Ban : \*\*2\*\* \/ 1 j/);
  const mod = embed.fields[3].value;
  assert.match(mod, /<@&500000000000000002> <@&500000000000000003>/);
  assert.match(mod, /Tempmute : illimité/);
  assert.match(embed.fields[4].value, /Ban : ⛔ interdit/);
  assert.match(embed.fields[1].value, /Aucun rôle associé/);
  for (const field of embed.fields) assert.ok(field.value.length <= 1024);
});

test("publier puis actualiser le même message ; sans publication, rien n'est envoyé", async () => {
  const sent = [];
  const edited = [];
  const message = { id: "600000000000000001", edit: async (payload) => edited.push(payload) };
  const channel = { id: CHANNEL, isTextBased: () => true, send: async (payload) => { sent.push(payload); return message; }, messages: { fetch: async () => message } };
  const guild = { id: GUILD, channels: { fetch: async () => channel } };
  const loaders = { loadQuotas: async () => quotas, loadRoleTiers: async () => roleTiers };
  assert.equal(await publishQuotaBoard(guild, loaders), null, "jamais publié : pas d'envoi automatique");
  const first = await publishQuotaBoard(guild, { ...loaders, channel });
  assert.equal(first.updated, false);
  assert.equal(sent.length, 1);
  assert.equal(getQuotaBoard(GUILD).message_id, message.id);
  const again = await publishQuotaBoard(guild, loaders);
  assert.equal(again.updated, true);
  assert.equal(sent.length, 1);
  assert.equal(edited.length, 1);
  await assert.rejects(publishQuotaBoard(guild, { ...loaders, channel: { id: "x", isTextBased: () => false } }), /salon textuel/);
});
