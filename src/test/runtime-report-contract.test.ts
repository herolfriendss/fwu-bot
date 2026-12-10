import { describe, expect, it } from "vitest";
import { runtimeReportSchema } from "@/lib/bot-status";
// @ts-expect-error -- module JS du bot, sans déclarations de types (contrat testé à l'exécution).
import { buildRuntimeReport } from "../../bot/runtime-report.js";
// @ts-expect-error -- idem.
import { toQuotaSummary, toSanctionSummary } from "../../bot/shared/quota-summary.js";

// Contrat bot → site (B-13) : ce que le bot envoie doit passer le schéma strict du site.
const base = {
  connected: true,
  startedAt: "2026-12-10T06:00:00.000Z",
  lastSync: null,
  events: [{ at: "2026-12-10T06:00:01.000Z", code: "sync_ok" }],
  guilds: [{ id: "123456789012345678", name: "Serveur", icon: null }, { id: "223456789012345678", name: "MZ", icon: "abc" }],
};

describe("contrat du rapport de statut", () => {
  it("le bot principal (sans profil) et un bot dédié sont acceptés", () => {
    expect(runtimeReportSchema.safeParse(buildRuntimeReport({ ...base, isFwu: true, profile: "fwu" })).success).toBe(true);
    const dedicated = buildRuntimeReport({ ...base, isFwu: false, profile: "guard" });
    expect(dedicated.profile).toBe("guard");
    expect(runtimeReportSchema.safeParse(dedicated).success).toBe(true);
  });

  it("les résumés de quotas construits par le bot sont acceptés, un trou reste sans champ", () => {
    const summary = toQuotaSummary({ mapped_roles: 3, rules: 2, exemptions: 0, actions_24h: 10, refunded_24h: 1, staff_24h: 4, frozen_until: "2026-12-10T08:00:00Z" });
    const report = buildRuntimeReport({ ...base, isFwu: true, profile: "fwu", quotas: [summary, null] });
    expect(runtimeReportSchema.safeParse(report).success).toBe(true);
    expect(report.guilds[1]).not.toHaveProperty("quotas");
  });

  it("les résumés de sanctions construits par le bot sont acceptés ; un champ en trop est refusé", () => {
    const sanctions = toSanctionSummary({ total_24h: 2, total_7d: 9, warn_7d: 4, ban_7d: 1, kick_7d: "2", blacklist_7d: 2 });
    const report = buildRuntimeReport({ ...base, isFwu: true, profile: "fwu", sanctions: [sanctions, null] });
    expect(runtimeReportSchema.safeParse(report).success).toBe(true);
    expect(report.guilds[0].sanctions.byAction7d.warn).toBe(4);
    const leaked = { ...report, guilds: [{ ...report.guilds[0], sanctions: { ...sanctions, lastTarget: "999" } }] };
    expect(runtimeReportSchema.safeParse(leaked).success).toBe(false);
  });

  it("un objet Discord complet ne fuit pas : seuls id, nom et icône partent", () => {
    const guild = { id: "123456789012345678", name: "Serveur", icon: null, ownerId: "1", members: [{ id: "2" }], memberCount: 42 };
    const report = buildRuntimeReport({ ...base, guilds: [guild], isFwu: true, profile: "fwu" });
    expect(Object.keys(report.guilds[0]).sort()).toEqual(["icon", "id", "name"]);
    expect(runtimeReportSchema.safeParse(report).success).toBe(true);
  });
});
