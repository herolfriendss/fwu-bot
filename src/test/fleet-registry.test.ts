import { describe, expect, it } from "vitest";
import { buildFleetRegistry, highestLevel } from "@/lib/fleet-registry";
import type { RuntimeStatus } from "@/lib/bot-status";

const NOW = Date.parse("2026-12-06T01:00:00Z");
const status = (over: Partial<RuntimeStatus> = {}): RuntimeStatus => ({
  connected: true,
  startedAt: "2026-12-06T00:00:00Z",
  lastSync: null,
  events: [],
  guilds: [{ id: "100000000000000001", name: "fwu", icon: null }],
  lastSeen: new Date(NOW - 10_000).toISOString(),
  ...over,
});

describe("registre d'état des 11 applications (P1-01)", () => {
  it("couvre les 11 profils et laisse « inconnu » sans rapport, jamais « faux »", () => {
    const registry = buildFleetRegistry({ statuses: {}, now: NOW });
    expect(registry).toHaveLength(11);
    expect(registry.every((e) => e.declared === true && e.process === null && e.gateway === null && e.verified === null)).toBe(true);
  });

  it("distingue processus vivant, connexion Discord et installation", () => {
    const registry = buildFleetRegistry({
      now: NOW,
      statuses: {
        fwu: status({ connected: false }),
        event: status({ guilds: [] }),
        guard: status({ lastSeen: new Date(NOW - 200_000).toISOString() }),
      },
    });
    const by = (profile: string) => registry.find((e) => e.profile === profile)!;
    expect([by("fwu").process, by("fwu").gateway, by("fwu").installed]).toEqual([true, false, null]);
    expect([by("event").gateway, by("event").installed]).toEqual([true, false]);
    expect([by("guard").process, by("guard").gateway]).toEqual([false, false]);
    expect(highestLevel(by("event"))).toBe("gateway");
  });

  it("installation vérifiée sur un serveur précis", () => {
    const [fwu] = buildFleetRegistry({ now: NOW, statuses: { fwu: status() }, guildId: "999999999999999999" });
    expect(fwu?.installed).toBe(false);
  });

  it("configuration : base absente = non configuré ; panne puis reprise = configuré", () => {
    const down = buildFleetRegistry({ now: NOW, statuses: { guard: status({ events: [{ at: "2026-12-06T00:10:00Z", code: "shared_db_not_configured" }] }) } });
    expect(down.find((e) => e.profile === "guard")?.configured).toBe(false);
    const recovered = buildFleetRegistry({ now: NOW, statuses: { fisc: status({ events: [
      { at: "2026-12-06T00:10:00Z", code: "shared_db_down" },
      { at: "2026-12-06T00:20:00Z", code: "shared_db_up" },
    ] }) } });
    const fisc = recovered.find((e) => e.profile === "fisc")!;
    expect(fisc.configured).toBe(true);
    expect(highestLevel(fisc)).toBe("configured");
  });

  it("« vérifié en réel » ne vient que d'une recette fournie", () => {
    const [fwu] = buildFleetRegistry({ now: NOW, statuses: { fwu: status() }, verified: { fwu: true } });
    expect(highestLevel(fwu!)).toBe("verified");
  });
});
