// Décision 146 (question 9) : relais conditionnel des actions IA de SUCK ME.
// Chaque bot × chaque action × chaque état de la flotte, refus, retour de SUCK ME,
// état illisible, périmètre, et protection renforcée de l'effacement de mémoire.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ACTIVE_BOT_PROFILE_IDS, type BotProfileId } from "@/lib/bot-profiles";
import { BOT_SYNC_ACTIONS, canProfileInvokeBotSyncAction } from "@/lib/bot-sync-authorization";
import {
  authorizeBotSyncAction,
  fleetPresenceFrom,
  relayAuthorization,
  SECURITY_BACKUP_FOR,
  SUCKME_RELAY_ACTIONS,
  type FleetPresence,
} from "@/lib/bot-sync-relay";
import { clearAiMemoryRequest, type AiMemoryAuditEntry } from "@/lib/ai-memory-clear";
import type { RuntimeStatus } from "@/lib/bot-status";

const GUILD = "100000000000000001";
const OTHER_GUILD = "100000000000000009";
const MEMBER = "200000000000000002";
const NOW = Date.parse("2026-12-10T12:00:00Z");
const RELAY_ACTIONS = ["ai-translate", "ai-help-answer", "ai-action-plan", "ai-memory-clear"];

/** États de la flotte vus par le site. */
const MODES: Record<string, FleetPresence> = {
  "SUCK ME en ligne, FWU en ligne": { suckme: true, fwu: true },
  "SUCK ME en ligne, FWU hors ligne": { suckme: true, fwu: false },
  "SUCK ME hors ligne (ou monobot), FWU en ligne": { suckme: false, fwu: true },
  "SUCK ME et FWU hors ligne": { suckme: false, fwu: false },
};

/** Ce que la décision 146 autorise, écrit à la main (indépendant de l'implémentation). */
function expected(profile: BotProfileId, action: string, presence: { suckme: boolean; fwu: boolean }): boolean {
  if (canProfileInvokeBotSyncAction(profile, action)) return true; // matrice statique inchangée
  if (!RELAY_ACTIONS.includes(action)) return false;
  if (profile === "fwu") return !presence.suckme;
  if (profile === "guard") return !presence.suckme && !presence.fwu;
  return false;
}

const allGuilds = (_profile: BotProfileId, _guildId: string): boolean => true;
const access = (profile: BotProfileId, action: string, presence: FleetPresence, canAccessGuild = allGuilds) =>
  authorizeBotSyncAction({ profile, action, guildId: GUILD, readPresence: async () => presence, canAccessGuild, now: NOW });

describe("relais des actions IA de SUCK ME", () => {
  it("couvre exactement les quatre actions de SUCK ME, et GUARD est le secours désigné", () => {
    expect([...SUCKME_RELAY_ACTIONS].sort()).toEqual([...RELAY_ACTIONS].sort());
    for (const action of RELAY_ACTIONS) {
      expect(BOT_SYNC_ACTIONS.has(action)).toBe(true);
      expect(canProfileInvokeBotSyncAction("suckme", action)).toBe(true);
    }
    expect(SECURITY_BACKUP_FOR.suckme).toBe("guard");
  });

  it("le secours désigné est le même que celui du bot (BACKUP_FOR de bot/bot-runtime.js)", () => {
    const root = fileURLToPath(String(import.meta.url)).replace(/\/src\/test\/[^/]+$/, "/");
    const source = readFileSync(root + "bot/bot-runtime.js", "utf8");
    const match = /export const BACKUP_FOR = Object\.freeze\((\{[^}]*\})\)/.exec(source);
    expect(match).not.toBeNull();
    const bot = Object.fromEntries([...match![1]!.matchAll(/(\w+): "(\w+)"/g)].map((m) => [m[1], m[2]]));
    expect(bot).toEqual({ ...SECURITY_BACKUP_FOR });
  });

  for (const [mode, presence] of Object.entries(MODES)) {
    it(`chaque bot × chaque action : ${mode}`, async () => {
      for (const profile of ACTIVE_BOT_PROFILE_IDS) {
        for (const action of BOT_SYNC_ACTIONS) {
          const result = await access(profile, action, presence);
          expect(result.ok, `${profile} → ${action}`).toBe(expected(profile, action, presence!));
          if (result.ok && !canProfileInvokeBotSyncAction(profile, action)) expect(result.relay?.mode).toBe("relay");
          if (result.ok && canProfileInvokeBotSyncAction(profile, action)) expect(result.relay).toBeNull();
          if (!result.ok) expect(result.status).toBe(403);
        }
      }
    });
  }

  it("aucun autre bot et aucune autre action ne gagnent de droit, quel que soit l'état", async () => {
    for (const presence of Object.values(MODES)) {
      for (const profile of ACTIVE_BOT_PROFILE_IDS.filter((id) => id !== "fwu" && id !== "guard")) {
        for (const action of BOT_SYNC_ACTIONS) {
          expect((await access(profile, action, presence)).ok).toBe(canProfileInvokeBotSyncAction(profile, action));
        }
      }
      for (const profile of ["fwu", "guard"] as const) {
        for (const action of [...BOT_SYNC_ACTIONS].filter((name) => !RELAY_ACTIONS.includes(name))) {
          expect((await access(profile, action, presence)).ok, `${profile} → ${action}`).toBe(canProfileInvokeBotSyncAction(profile, action));
        }
      }
    }
  });

  it("le retour de SUCK ME rétablit aussitôt les permissions normales", async () => {
    let presence: FleetPresence = { suckme: false, fwu: false };
    const read = async () => presence;
    const run = (profile: BotProfileId) =>
      authorizeBotSyncAction({ profile, action: "ai-translate", guildId: GUILD, readPresence: read, canAccessGuild: allGuilds, now: NOW });
    expect((await run("guard")).ok).toBe(true);
    presence = { suckme: false, fwu: true }; // FWU revient : GUARD se retire
    expect((await run("guard")).ok).toBe(false);
    expect((await run("fwu")).ok).toBe(true);
    presence = { suckme: true, fwu: true }; // SUCK ME revient : plus aucun relais
    expect(await run("fwu")).toMatchObject({ ok: false, status: 403, error: "profile_forbidden", reason: "suckme_online" });
    expect(await run("guard")).toMatchObject({ ok: false, reason: "suckme_online" });
    expect((await run("suckme")).ok).toBe(true);
  });

  it("l'état de la flotte est relu à chaque demande : aucune décision gardée en mémoire", async () => {
    let reads = 0;
    const readPresence = async () => { reads += 1; return { suckme: false, fwu: true }; };
    for (let i = 0; i < 3; i += 1) {
      await authorizeBotSyncAction({ profile: "fwu", action: "ai-help-answer", guildId: GUILD, readPresence, canAccessGuild: allGuilds, now: NOW });
    }
    expect(reads).toBe(3);
    // SUCK ME lui-même et les autres bots ne déclenchent aucune lecture.
    await authorizeBotSyncAction({ profile: "suckme", action: "ai-help-answer", guildId: GUILD, readPresence, canAccessGuild: allGuilds, now: NOW });
    await authorizeBotSyncAction({ profile: "fisc", action: "ai-help-answer", guildId: GUILD, readPresence, canAccessGuild: allGuilds, now: NOW });
    expect(reads).toBe(3);
  });

  it("un état illisible refuse le relais (503), jamais d'autorisation par défaut", async () => {
    for (const profile of ["fwu", "guard"] as const) {
      expect(await access(profile, "ai-memory-clear", null)).toMatchObject({ ok: false, status: 503, error: "fleet_state_unavailable" });
      const failing = await authorizeBotSyncAction({
        profile, action: "ai-translate", guildId: GUILD, now: NOW, canAccessGuild: allGuilds,
        readPresence: async () => { throw new Error("base injoignable"); },
      });
      expect(failing).toMatchObject({ ok: false, status: 503 });
    }
    expect(relayAuthorization("fwu", "ai-translate", null)).toEqual({ allowed: false, reason: "fleet_state_unavailable" });
  });

  it("le relais reste dans le périmètre de SUCK ME", async () => {
    const onlyFirst = (profile: BotProfileId, guildId: string) => profile !== "suckme" || guildId === GUILD;
    const offline = { suckme: false, fwu: false };
    expect((await access("fwu", "ai-translate", offline, onlyFirst)).ok).toBe(true);
    const outside = await authorizeBotSyncAction({
      profile: "fwu", action: "ai-translate", guildId: OTHER_GUILD, readPresence: async () => offline, canAccessGuild: onlyFirst, now: NOW,
    });
    expect(outside).toMatchObject({ ok: false, status: 403, error: "guild_forbidden_for_profile" });
  });

  it("la présence vient des rapports horodatés par le site : 70 s et connecté", () => {
    const status = (secondsAgo: number, connected = true): RuntimeStatus => ({
      connected, lastSeen: new Date(NOW - secondsAgo * 1000).toISOString(), startedAt: new Date(NOW - 3_600_000).toISOString(),
      lastSync: null, events: [], guilds: [],
    });
    expect(fleetPresenceFrom({ suckme: status(20), fwu: status(20) }, NOW)).toEqual({ suckme: true, fwu: true });
    expect(fleetPresenceFrom({ suckme: status(71), fwu: status(20) }, NOW)).toEqual({ suckme: false, fwu: true });
    expect(fleetPresenceFrom({ suckme: status(5, false) }, NOW)).toEqual({ suckme: false, fwu: false });
    expect(fleetPresenceFrom({}, NOW)).toEqual({ suckme: false, fwu: false });
  });
});

describe("effacement de mémoire : protection renforcée et journal complet", () => {
  const proof = { kind: "interaction", applicationId: "300000000000000003", interactionId: "400000000000000004", token: "t".repeat(40) };
  function harness({ proofValid = true, auditWorks = true, deleteWorks = true } = {}) {
    const audit: AiMemoryAuditEntry[] = [];
    const deleted: string[] = [];
    const deps = {
      verifyProof: async () => proofValid,
      audit: async (entry: AiMemoryAuditEntry) => { if (!auditWorks) return false; audit.push(entry); return true; },
      deleteMemory: async (guildId: string, userId: string) => { if (!deleteWorks) return false; deleted.push(`${guildId}:${userId}`); return true; },
    };
    return { audit, deleted, deps };
  }
  const request = (overrides: Partial<Parameters<typeof clearAiMemoryRequest>[0]> = {}) => ({
    profile: "fwu" as BotProfileId, relay: true, guildId: GUILD, userId: MEMBER, actorId: MEMBER, proof, ...overrides,
  });

  it("en relais : preuve vérifiée, demande journalisée avant l'effacement, résultat journalisé", async () => {
    const h = harness();
    const result = await clearAiMemoryRequest(request(), h.deps);
    expect(result).toEqual({ status: 200, body: { ok: true, auditRecorded: true } });
    expect(h.deleted).toEqual([`${GUILD}:${MEMBER}`]);
    expect(h.audit.map((entry) => entry.outcome)).toEqual(["requested", "deleted"]);
    expect(h.audit[0]).toMatchObject({ profile: "fwu", mode: "relay", proofKind: "interaction", guildId: GUILD, userId: MEMBER, actorId: MEMBER });
  });

  it("en relais : sans preuve, preuve invalide ou journal indisponible, rien n'est effacé", async () => {
    for (const [overrides, options, error] of [
      [{ proof: undefined }, {}, "actor_proof_required"],
      [{}, { proofValid: false }, "actor_proof_required"],
      [{}, { auditWorks: false }, "audit_unavailable"],
    ] as const) {
      const h = harness(options);
      const result = await clearAiMemoryRequest(request(overrides), h.deps);
      expect(result.body).toEqual({ error });
      expect(h.deleted).toEqual([]);
    }
    const refused = harness();
    await clearAiMemoryRequest(request({ proof: undefined, profile: "guard" }), refused.deps);
    expect(refused.audit).toEqual([expect.objectContaining({ outcome: "refused", reason: "actor_proof_required", profile: "guard", mode: "relay" })]);
  });

  it("dans tous les modes : seulement sa propre mémoire, identifiants valides", async () => {
    for (const relay of [true, false]) {
      const h = harness();
      expect(await clearAiMemoryRequest(request({ relay, actorId: "500000000000000005" }), h.deps)).toEqual({ status: 403, body: { error: "forbidden" } });
      expect(await clearAiMemoryRequest(request({ relay, guildId: "x" }), h.deps)).toMatchObject({ status: 400 });
      expect(h.deleted).toEqual([]);
    }
  });

  it("en mode normal (SUCK ME) : compatible sans preuve, mais une preuve fournie doit tenir ; journal sans blocage", async () => {
    const normal = harness({ auditWorks: false });
    expect(await clearAiMemoryRequest(request({ profile: "suckme", relay: false, proof: undefined }), normal.deps))
      .toEqual({ status: 200, body: { ok: true, auditRecorded: false } });
    expect(normal.deleted).toHaveLength(1);
    const bad = harness({ proofValid: false });
    expect(await clearAiMemoryRequest(request({ profile: "suckme", relay: false }), bad.deps)).toMatchObject({ status: 403 });
    expect(bad.deleted).toEqual([]);
    const logged = harness();
    await clearAiMemoryRequest(request({ profile: "suckme", relay: false, proof: undefined }), logged.deps);
    expect(logged.audit.map((entry) => `${entry.mode}:${entry.outcome}`)).toEqual(["normal:requested", "normal:deleted"]);
  });

  it("un échec d'effacement est journalisé et signalé", async () => {
    const h = harness({ deleteWorks: false });
    expect(await clearAiMemoryRequest(request(), h.deps)).toEqual({ status: 503, body: { error: "ai memory clear failed" } });
    expect(h.audit.map((entry) => entry.outcome)).toEqual(["requested", "failed"]);
  });
});
