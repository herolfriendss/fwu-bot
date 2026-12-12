import test from "node:test";
import assert from "node:assert/strict";
import { db } from "./database.js";
import "./blr.js";
import "./guard/raid-protection.js";
import "./guard/anti-nuke.js";
import "./guard/shield.js";
import "./guard/tempban.js";
import "./systems/sysplus/whitelist-temporary.js";
import { ADMIN_LIMITS, buildAdminSnapshot, loadSharedAdmin, shapeShared } from "./admin-snapshot.js";
import { nameResolver } from "./admin-snapshot-shape.js";
import { consoleRef } from "./console-refs.js";

const G = "100000000000000951";
const OTHER = "100000000000000952";
const NOW = Date.UTC(2026, 11, 11, 8, 0);
const MOD = "200000000000000001";
const VEX = "200000000000000002";
const NEO = "200000000000000003";

const voice = (id, name, size) => ({ id, name, isVoiceBased: () => true, members: { size } });
const guild = {
  name: "Serveur test",
  members: { cache: new Map([[MOD, { displayName: "Nox" }], [VEX, { displayName: "vex" }], [NEO, { displayName: "neo" }]]) },
  roles: { cache: new Map([["300000000000000001", { name: "Modérateur" }]]) },
  channels: { cache: new Map([
    ["400000000000000001", voice("400000000000000001", "Salon 1", 3)],
    ["400000000000000002", voice("400000000000000002", "Vide", 0)],
    ["400000000000000003", { id: "400000000000000003", name: "piège", isVoiceBased: () => false }],
  ]) },
};

const SHARED = {
  types: [{ name: "Insultes légères", duration_seconds: 900 }],
  recent: [
    { id: 432, target_id: VEX, moderator_id: MOD, action: "tempmute", sanction_label: "Insultes légères", duration_seconds: 900, bot: "fwu", created_at: new Date(NOW - 60_000) },
    { id: 431, target_id: "999999999999999999", moderator_id: MOD, action: "inconnue", sanction_label: null, duration_seconds: null, bot: "guard", created_at: new Date(NOW - 120_000) },
  ],
  counts: [{ action: "tempmute", n: 4 }, { action: "ban", n: 1 }],
  quotas: [
    { command: "tempmute", tier: 10, max_uses: 4, window_seconds: 1800 },
    { command: "tempmute", tier: 10, max_uses: 9, window_seconds: 1800 }, // valeur « * » après celle du serveur : ignorée
    { command: "ban", tier: 1, max_uses: null, window_seconds: 86400 },
  ],
  tiers: [{ role_id: "300000000000000001", tier: 10 }, { role_id: "300000000000000009", tier: 5 }, { role_id: "x", tier: 3 }],
  embeds: [{ name: "reglement", title: "Règlement", channel_id: "400000000000000003", published: true, updated_at: new Date(NOW - 3_600_000) }],
  botWhitelist: 6,
};

test("base centrale : sanctions, quotas, paliers et embeds sans raison ni identifiant", () => {
  const out = shapeShared(SHARED, nameResolver(guild));
  assert.equal(out.moderation.recent.length, 1, "action inconnue écartée");
  assert.deepEqual(out.moderation.recent[0], { caseNumber: 432, action: "tempmute", label: "Insultes légères", durationSeconds: 900, member: "vex", moderator: "Nox", bot: "fwu", at: new Date(NOW - 60_000).toISOString() });
  assert.equal(out.moderation.last24h.tempmute, 4);
  assert.equal(out.moderation.last24h.warn, 0);
  assert.deepEqual(out.moderation.quotas.map((q) => [q.command, q.tier, q.maxUses]), [["tempmute", 10, 4], ["ban", 1, null]]);
  assert.deepEqual(out.tiers, [{ tier: 10, role: "Modérateur" }, { tier: 5, role: "rôle supprimé" }]);
  assert.equal(out.embeds[0].channel, "piège");
  assert.equal(out.botWhitelist, 6);
  assert.doesNotMatch(JSON.stringify(out), /\d{17,20}/, "aucun identifiant Discord");
});

test("base centrale absente : sections à null, jamais inventées", async () => {
  const failing = async () => { throw new Error("down"); };
  assert.equal(await loadSharedAdmin(G, failing), null);
  const snap = buildAdminSnapshot(G, guild, null, { now: NOW });
  assert.equal(snap.sharedDb, false);
  assert.equal(snap.moderation, null);
  assert.equal(snap.embeds, null);
  assert.equal(snap.roles.tiers, null);
});

test("base locale : BLR, sécurité, vocal et whitelist du seul serveur demandé", () => {
  db.prepare("INSERT INTO blr_state (guild_id, user_id, active, reason, actor_id, created_at, saved_roles) VALUES (?,?,?,?,?,?,?)").run(G, VEX, 1, "raison privée", MOD, NOW - 3_600_000, '["a","b"]');
  db.prepare("INSERT INTO blr_state (guild_id, user_id, active, reason, actor_id, created_at, saved_roles) VALUES (?,?,?,?,?,?,?)").run(OTHER, NEO, 1, "autre serveur", MOD, NOW, "[]");
  db.prepare("INSERT OR REPLACE INTO guard_raid_state (guild_id, active, manual, since, threshold, window_seconds) VALUES (?,?,?,?,?,?)").run(G, 1, 0, NOW - 60_000, 12, 10);
  db.prepare("INSERT OR REPLACE INTO guard_trap_channels (guild_id, channel_id, created_by, created_at) VALUES (?,?,?,?)").run(G, "400000000000000003", MOD, NOW);
  db.prepare("INSERT OR REPLACE INTO guard_tempbans (guild_id, user_id, expires_at, moderator_id, created_at) VALUES (?,?,?,?,?)").run(G, NEO, NOW + 3_600_000, MOD, NOW);
  db.prepare("INSERT OR REPLACE INTO whitelist_temporary (guild_id, user_id, role_id, granted_by, created_at, expires_at) VALUES (?,?,?,?,?,?)").run(G, NEO, "r", MOD, NOW, NOW + 86_400_000);

  const snap = buildAdminSnapshot(G, guild, SHARED, { now: NOW, leashes: [{ memberId: NEO, ownerId: MOD }] });
  assert.equal(snap.sharedDb, true);
  assert.equal(snap.blr.length, 1);
  assert.deepEqual(snap.blr[0], { member: "vex", actor: "Nox", since: new Date(NOW - 3_600_000).toISOString(), expiresAt: null, savedRoles: 2, caseNumber: null, ref: consoleRef(G, "blr", VEX) });
  assert.equal(snap.security.raid.active, true);
  assert.equal(snap.security.raid.threshold, 12);
  assert.deepEqual(snap.security.traps, ["piège"]);
  assert.equal(snap.security.lockdown.active, false);
  assert.deepEqual(snap.security.tempbans, [{ member: "neo", expiresAt: new Date(NOW + 3_600_000).toISOString(), ref: consoleRef(G, "tempban", NEO) }]);
  assert.deepEqual(snap.voice.channels, [{ name: "Salon 1", members: 3, private: false }]);
  assert.equal(snap.voice.connected, 3);
  assert.deepEqual(snap.voice.leashes, [{ member: "neo", owner: "Nox", ref: consoleRef(G, "leash", NEO) }]);
  // Références opaques (décision 185) : différentes par type, jamais l'identifiant.
  assert.notEqual(snap.blr[0].ref, consoleRef(G, "tempban", VEX));
  assert.deepEqual(snap.roles.whitelist, [{ member: "neo", expiresAt: new Date(NOW + 86_400_000).toISOString() }]);
  const json = JSON.stringify(snap);
  assert.doesNotMatch(json, /raison privée|autre serveur/, "jamais de raison");
  assert.doesNotMatch(json.replace(`"guildId":"${G}"`, ""), /\d{17,20}/, "aucun identifiant hors guildId");
});

test("listes bornées", () => {
  const many = { ...SHARED, recent: Array.from({ length: 80 }, (_, i) => ({ ...SHARED.recent[0], id: i + 1 })) };
  const out = shapeShared(many, { member: () => null, role: () => null, channel: () => null });
  assert.equal(out.moderation.recent.length, ADMIN_LIMITS.sanctions);
});

test("un pseudo qui contient un identifiant Discord est écarté", () => {
  const names = nameResolver({ members: { cache: new Map([[MOD, { displayName: "moi 200000000000000009" }]]) } });
  assert.equal(names.member(MOD), null);
});
