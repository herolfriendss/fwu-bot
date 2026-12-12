import { describe, expect, it } from "vitest";
import config from "../../nitro.config";

describe("nitro routeRules", () => {
  it("la console statique est toujours revalidée (jamais une ancienne version en cache)", () => {
    expect(config.routeRules["/console/**"].headers["Cache-Control"]).toBe("no-cache");
  });
  it("les en-têtes de sécurité restent sur toutes les réponses", () => {
    const headers = config.routeRules["/**"].headers;
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
  });
});
