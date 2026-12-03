import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const snapshot = {
  guildId: "123456789012345678", guildName: "PND", levelsEnabled: true, rankedMembers: 0, topXp: [], daily: [], animation: null,
  capturedAt: new Date().toISOString(),
  core: {
    agents: { counts: { pending: 0, running: 0, done: 1, partial: 0, failed: 0, cancelled: 0 }, recent: [{ number: 7, project: "sentinel", status: "done", createdAt: "2026-12-03T10:00:00.000Z", finishedAt: null }] },
    queue: null,
    audit: { intact: false, entries: 12 },
    authority: { pending: 0, active: 1 },
    staff: null,
    security7d: null,
    tickets: { open: 2, unclaimed: 1, opened7d: 3, closed7d: 1, ratings30d: 0, averageRating30d: null },
    guardian: { raidActive: true, lockdownActive: null, quarantined: 1, reviewPending: 2, reviewHigh: 1, incidentsOpen: 0, incidentsCritical: 0 },
    backups: { count: 0, lastAt: null },
    flow: { hours: [{ hour: "2026-12-03T09:00:00.000Z", joins: 3, leaves: 1 }], alerts7d: 2 },
  },
};

vi.mock("@tanstack/react-start", () => ({ useServerFn: () => async () => snapshot, createServerFn: () => ({ validator: () => ({ handler: () => () => null }), inputValidator: () => ({ handler: () => () => null }) }) }));

const { CorePanel } = await import("@/components/CorePanel");

describe("core panel", () => {
  it("shows the read-only core figures with null sources as dashes", async () => {
    render(<QueryClientProvider client={new QueryClient()}><CorePanel guildId="123456789012345678" /></QueryClientProvider>);
    expect(await screen.findByText("Rompu")).toBeTruthy();
    expect(screen.getByText("Raid en cours")).toBeTruthy();
    expect(screen.getByText("SENTINEL")).toBeTruthy();
    expect(screen.getByText("Aucune")).toBeTruthy(); // no structure backup yet
    expect(screen.getByText(/3 arrivées · 1 départ · 2 alertes/)).toBeTruthy();
    expect(screen.getAllByText("—").length).toBeGreaterThan(0); // queue, staff, lockdown unavailable
    expect(screen.getByText(/Indisponible : le journal/)).toBeTruthy();
  });
});
