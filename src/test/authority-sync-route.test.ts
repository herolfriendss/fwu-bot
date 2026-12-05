import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { FLEET_HOSTS } from "@/lib/bot-profiles";

// 05/12 : le bot AUTHORITY, en ligne, envoyait son miroir et recevait 401 (seul SUCK ME était admis).
describe("/api/public/authority-sync", () => {
  it("accepte le bot AUTHORITY et son relais SUCK ME, et eux seuls", () => {
    const source = readFileSync("src/routes/api/public/authority-sync.ts", "utf8");
    const allowed = JSON.parse(source.match(/requireProfile\(request, (\[[^\]]+\])\)/)?.[1] ?? "[]");
    expect(allowed.sort()).toEqual(["authority", FLEET_HOSTS.authority].sort());
  });
});
