// Mission 03 : demandes urgentes et signaux d'anomalie pour l'OWNER (purement informatifs).
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createRequest, decideRequest, ensureAuthorityTables, getRequest, listRequests, requestSignals } from "./authority.js";
import { requestEmbed } from "./features/authority-commands.js";

const G = "111111111111111111";
const OWNER = "100000000000000001";
const A = "300000000000000005";
const B = "300000000000000006";
const C = "300000000000000007";
const env = { PND_OWNER_DISCORD_ID: OWNER, PND_AUTHORITY_SECRET: "secret-de-test" };
const H = 3_600_000;
const ask = (db, extra = {}, now = 0) => createRequest({ guildId: G, requesterId: A, beneficiaryId: A, permission: "voice.room.extra", justification: "Événement vocal de samedi", durationMs: 2 * H, ...extra }, { db, env, now });

test("urgence enregistrée, absente par défaut", () => {
  const db = new DatabaseSync(":memory:");
  const normal = ask(db);
  const urgent = ask(db, { requesterId: B, beneficiaryId: B, urgent: true });
  assert.equal(Number(getRequest(G, normal.number, { db }).urgent), 0);
  assert.equal(Number(getRequest(G, urgent.number, { db }).urgent), 1);
  assert.equal(listRequests(G, { status: "pending", db }).length, 2);
});

test("ancienne table sans colonne urgent : migrée sans perte", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE authority_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL UNIQUE, guild_id TEXT NOT NULL, number INTEGER NOT NULL,
      requester_id TEXT NOT NULL, beneficiary_id TEXT NOT NULL, permission TEXT NOT NULL, service TEXT NOT NULL, justification TEXT NOT NULL,
      duration_ms INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', nonce TEXT NOT NULL, created_at INTEGER NOT NULL,
      decided_by TEXT, decided_at INTEGER, starts_at INTEGER, expires_at INTEGER, signature TEXT, reminded INTEGER NOT NULL DEFAULT 0,
      UNIQUE (guild_id, number));
    INSERT INTO authority_requests(uid, guild_id, number, requester_id, beneficiary_id, permission, service, justification, duration_ms, nonce, created_at)
      VALUES ('u1', '${G}', 1, '${A}', '${A}', 'voice.room.extra', 'core', 'Ancienne demande conservée', ${2 * H}, 'n', 0);`);
  ensureAuthorityTables(db);
  assert.equal(Number(getRequest(G, 1, { db }).urgent), 0);
  assert.ok(ask(db, { requesterId: B, beneficiaryId: B }).number);
});

test("demande ordinaire : aucun signal", () => {
  const db = new DatabaseSync(":memory:");
  const r = ask(db);
  assert.deepEqual(requestSignals(getRequest(G, r.number, { db }), { db, now: 0 }), []);
});

test("refus répétés, redemande après refus, bénéficiaire ciblé, tiers, longue durée", () => {
  const db = new DatabaseSync(":memory:");
  for (const permission of ["voice.room.extra", "voice.room.extra"]) {
    const r = ask(db, { permission }, 0);
    const row = getRequest(G, r.number, { db });
    assert.equal(decideRequest({ guildId: G, number: r.number, actorId: OWNER, action: "refuse", nonce: row.nonce }, { db, env, now: H }).status, "refused");
  }
  const c = createRequest({ guildId: G, requesterId: C, beneficiaryId: A, permission: "voice.room.extra", justification: "Pour l'animation de ce soir", durationMs: 8 * 24 * H }, { db, env, now: 2 * H });
  const signals = requestSignals(getRequest(G, c.number, { db }), { db, now: 2 * H });
  assert.ok(signals.some((s) => /déjà refusée/.test(s)));
  assert.ok(signals.some((s) => /demandeurs différents/.test(s)));
  assert.ok(signals.some((s) => /pour un tiers/.test(s)));
  assert.ok(signals.some((s) => /7 jours/.test(s)));
  const again = ask(db, { requesterId: A, beneficiaryId: A, permission: "voice.room.extra" }, 3 * H);
  assert.match(String(again.error ?? ""), /existe déjà/, "doublon toujours refusé");
  const own = requestSignals({ ...getRequest(G, 1, { db }), id: -5 }, { db, now: 3 * H });
  assert.ok(own.some((s) => /refusées en 7 jours/.test(s)));
});

test("fiche : urgence et signaux visibles, rien de plus", () => {
  const db = new DatabaseSync(":memory:");
  const r = ask(db, { urgent: true });
  const embed = requestEmbed(getRequest(G, r.number, { db }), 0, { signals: ["demande faite pour un tiers"] }).toJSON();
  assert.match(embed.title, /URGENT/);
  assert.ok(embed.fields.some((f) => /À vérifier/.test(f.name)));
  const plain = requestEmbed(getRequest(G, r.number, { db }), 0).toJSON();
  assert.equal(plain.fields.some((f) => /À vérifier/.test(f.name)), false);
});
