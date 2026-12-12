import { describe, expect, it } from "vitest";
import { adminReportSchema, adminSnapshotSchema, toConsoleAdmin, type AdminSnapshot } from "@/lib/admin-snapshot";
import { buildConsoleState } from "@/lib/console-state";

const G = "123456789012345678";
const NOW = Date.UTC(2026, 11, 11, 8, 0);

const guild = {
  name: "Serveur",
  members: { cache: new Map([["200000000000000001", { displayName: "Nox" }], ["200000000000000002", { displayName: "vex" }]]) },
  roles: { cache: new Map([["300000000000000001", { name: "Modérateur" }]]) },
  channels: { cache: new Map([["400000000000000001", { id: "400000000000000001", name: "Salon 1", isVoiceBased: () => true, members: { size: 2 } }]]) },
};
const shared = {
  types: [{ name: "Insultes légères", duration_seconds: 900 }],
  recent: [{ id: 7, target_id: "200000000000000002", moderator_id: "200000000000000001", action: "tempmute", sanction_label: "Insultes légères", duration_seconds: 900, bot: "fwu", created_at: new Date(NOW - 60_000) }],
  counts: [{ action: "tempmute", n: 1 }],
  quotas: [{ command: "tempmute", tier: 10, max_uses: 4, window_seconds: 1800 }],
  tiers: [{ role_id: "300000000000000001", tier: 10 }],
  embeds: [{ name: "reglement", title: "Règlement", channel_id: null, published: true, updated_at: new Date(NOW) }],
  botWhitelist: 3,
};

// Lignes SQLite telles que readLocalAdmin les renvoie (bot/admin-snapshot.js).
const local = {
  blr: [{ user_id: "200000000000000002", actor_id: "200000000000000001", created_at: NOW - 3_600_000, expires_at: null, saved_roles: '["a"]', case_number: 12 }],
  whitelist: [{ user_id: "200000000000000002", expires_at: NOW + 86_400_000 }],
  privateChannels: ["400000000000000001"],
  menottes: [{ member_id: "200000000000000002", owner_id: "200000000000000001", expires_at: null }],
  leashes: [{ memberId: "200000000000000002", ownerId: "200000000000000001" }],
  raid: { active: 1, manual: 0, since: NOW - 60_000, invites_closed: 1, threshold: 10, window_seconds: 30, calm_minutes: 15 },
  antinuke: { enabled: 1, threshold: 5, window_seconds: 60 },
  lockdown: null,
  traps: [{ channel_id: "999999999999999999" }],
  quarantined: 2,
  tempbans: [{ user_id: "200000000000000002", expires_at: NOW + 3_600_000 }],
};

async function botModule() {
  // @ts-expect-error -- module JS du bot, sans déclarations de types (contrat testé à l'exécution).
  const mod = await import("../../bot/admin-snapshot-shape.js");
  return { buildAdminSnapshot: (id: string, g: unknown, sh: unknown, o: { now: number; leashes?: unknown[]; refFor?: unknown }) => mod.assembleAdminSnapshot(id, g, sh, sh === null ? {} : local, o.now, o.refFor ?? null) };
}

describe("contrat de l'instantané d'administration", () => {
  it("ce que le bot construit passe le schéma strict du site, avec ou sans base centrale", async () => {
    const { buildAdminSnapshot } = await botModule();
    const full = buildAdminSnapshot(G, guild, shared, { now: NOW, leashes: [{ memberId: "200000000000000002", ownerId: "200000000000000001" }] });
    const parsed = adminReportSchema.safeParse({ snapshots: [full] });
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    expect(adminSnapshotSchema.safeParse(buildAdminSnapshot(G, guild, null, { now: NOW })).success).toBe(true);
  });

  it("les références opaques des lignes (décision 185) passent le schéma, un identifiant Discord non", async () => {
    const { buildAdminSnapshot } = await botModule();
    const withRefs = buildAdminSnapshot(G, guild, shared, { now: NOW, refFor: (_g: string, kind: string) => `${kind}`.padEnd(22, "x").slice(0, 22) });
    expect(withRefs.blr[0].ref).toBe("blrxxxxxxxxxxxxxxxxxxx");
    expect(withRefs.security.tempbans[0].ref).toBeDefined();
    expect(withRefs.voice.menottes[0].ref).toBeDefined();
    expect(adminSnapshotSchema.safeParse(withRefs).success).toBe(true);
    const leaked = buildAdminSnapshot(G, guild, shared, { now: NOW, refFor: (_g: string, _k: string, id: string) => id });
    expect(adminSnapshotSchema.safeParse(leaked).success).toBe(false);
  });

  it("refuse un identifiant Discord dans un nom, un champ inconnu (raison) et une action hors liste", async () => {
    const { buildAdminSnapshot } = await botModule();
    const snap: AdminSnapshot = buildAdminSnapshot(G, guild, shared, { now: NOW });
    const recent = snap.moderation!.recent[0];
    const withId = { ...snap, moderation: { ...snap.moderation!, recent: [{ ...recent, member: "200000000000000002" }] } };
    expect(adminSnapshotSchema.safeParse(withId).success).toBe(false);
    const withReason = { ...snap, moderation: { ...snap.moderation!, recent: [{ ...recent, reason: "texte libre" }] } };
    expect(adminSnapshotSchema.safeParse(withReason).success).toBe(false);
    const badAction = { ...snap, moderation: { ...snap.moderation!, recent: [{ ...recent, action: "nuke" }] } };
    expect(adminSnapshotSchema.safeParse(badAction).success).toBe(false);
  });

  it("la console reçoit les instantanés, marqués anciens après 45 min", async () => {
    const { buildAdminSnapshot } = await botModule();
    const snap = buildAdminSnapshot(G, guild, shared, { now: NOW - 60 * 60_000 });
    expect(toConsoleAdmin([snap], NOW)[0]?.stale).toBe(true);
    const state = buildConsoleState({ rows: [], activity: [], commands: [], admin: [snap], now: NOW - 60 * 60_000 + 1000 });
    expect(state.admin).toHaveLength(1);
    expect(state.admin[0]?.stale).toBe(false);
    expect(buildConsoleState({ rows: [], activity: [], commands: [], now: NOW }).admin).toEqual([]);
  });
});
