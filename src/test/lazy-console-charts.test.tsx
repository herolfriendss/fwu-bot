import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LazyMarkdown } from "@/components/lazy-markdown";

const analytics = {
  guildId: "123456789012345678",
  name: "PND",
  members: 12,
  online: 4,
  channels: 4,
  roles: 3,
  boosts: 1,
  boostTier: 1,
  verification: 2,
  channelGroups: [
    { name: "Texte & annonces", fill: "var(--chart-1)", count: 3 },
    { name: "Vocal & scène", fill: "var(--chart-2)", count: 1 },
  ],
  audit: null,
  auditCapped: false,
  warnings: [],
  fetchedAt: "2026-12-12T08:00:00.000Z",
};

vi.mock("@tanstack/react-start", () => ({
  useServerFn: () => async () => analytics,
  createServerFn: () => ({ validator: () => ({ handler: () => async () => analytics }) }),
}));

const { ServerAnalytics } = await import("@/components/ServerAnalytics");

describe("lazy console charts and markdown", () => {
  it("keeps recharts and react-markdown out of the static console imports", () => {
    const analyticsSource = readFileSync("src/components/ServerAnalytics.tsx", "utf8");
    const advisorSource = readFileSync("src/components/IncidentAdvisor.tsx", "utf8");
    const markdownSource = readFileSync("src/components/lazy-markdown.tsx", "utf8");
    const chartsSource = readFileSync("src/components/server-analytics-charts.tsx", "utf8");
    expect(analyticsSource).not.toMatch(/from ["']recharts["']/);
    expect(analyticsSource).toContain('import("@/components/server-analytics-charts")');
    expect(analyticsSource).toContain("Chargement du graphique…");
    expect(advisorSource).not.toMatch(/from ["']react-markdown["']/);
    expect(advisorSource).toContain("Mise en forme de la recommandation…");
    expect(markdownSource).toContain('import("react-markdown")');
    expect(chartsSource).toContain('from "recharts"');
  });

  it("shows channel figures while the chart chunk loads", async () => {
    render(<QueryClientProvider client={new QueryClient()}><ServerAnalytics guildId="123456789012345678" /></QueryClientProvider>);
    expect(await screen.findByText("Texte & annonces")).toBeTruthy();
    expect(screen.getByText("Vocal & scène")).toBeTruthy();
    expect(screen.getByRole("img", { name: /Texte & annonces : 3/ })).toBeTruthy();
    expect(screen.getByText("Analyses du serveur")).toBeTruthy();
  });

  it("renders markdown once the lazy chunk is ready", async () => {
    render(<LazyMarkdown>{"## Titre\n\nUn paragraphe."}</LazyMarkdown>);
    expect(await screen.findByRole("heading", { name: "Titre" })).toBeTruthy();
    expect(screen.getByText("Un paragraphe.")).toBeTruthy();
  });
});
