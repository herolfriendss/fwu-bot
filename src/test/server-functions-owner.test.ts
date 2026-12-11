import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// AGENTS.md : chaque fonction serveur est un point d'accès public ; elle appelle requireConsoleAccess()
// (OWNER ou co-gérant autorisé) ou requireOwner() (OWNER seul) en premier.
// Seules exceptions revues : la déconnexion (elle ne fait qu'effacer le cookie de session).
const PUBLIC_BY_DESIGN = new Set(["discord.functions.ts:logout"]);
const LIB = join(process.cwd(), "src/lib");

function serverFunctions() {
  return readdirSync(LIB).filter((file) => file.endsWith(".functions.ts")).flatMap((file) => {
    const text = readFileSync(join(LIB, file), "utf8");
    const starts = [...text.matchAll(/export const (\w+) = createServerFn\(/g)];
    return starts.map((match, index) => {
      const end = starts[index + 1]?.index ?? text.length;
      const body = text.slice(match.index, end);
      const handler = body.slice(body.indexOf(".handler("));
      const firstAwait = handler.match(/await\s+([\w.]+)\(/)?.[1] ?? null;
      return { id: `${file}:${match[1]}`, firstAwait };
    });
  });
}

describe("server functions", () => {
  it("each one awaits requireConsoleAccess() or requireOwner() before anything else, except reviewed public ones", () => {
    const all = serverFunctions();
    expect(all.length).toBeGreaterThan(30);
    const unguarded = all.filter((fn) => !["requireConsoleAccess", "requireOwner"].includes(fn.firstAwait ?? "") && !PUBLIC_BY_DESIGN.has(fn.id)).map((fn) => fn.id);
    expect(unguarded).toEqual([]);
    for (const id of PUBLIC_BY_DESIGN) expect(all.some((fn) => fn.id === id)).toBe(true);
  });
});

// Routes API : console et incidents = cookie OWNER ; routes publiques = porteur par bot ou signature Discord.
const PUBLIC_ROUTES_BY_DESIGN: Record<string, string> = {
  "public/vitrine.$guildId.ts": "page vitrine publique, limitée à buildPublicPage()",
  "public/version.ts": "commit déployé uniquement (décision 149)",
  "auth/discord/start.ts": "début du flux OAuth",
  "auth/discord/callback.ts": "retour OAuth : crée la session seulement pour l'OWNER ou un co-gérant autorisé",
  "auth/discord/diagnostic.ts": "diagnostic OAuth sans secret",
};
const API = join(process.cwd(), "src/routes/api");
const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const full = join(dir, name);
  return statSync(full).isDirectory() ? walk(full) : [full];
});

describe("API routes", () => {
  it("each route checks the OWNER cookie, a per-bot bearer or Discord's signature, except reviewed public ones", () => {
    const routes = walk(API).map((full) => [full.slice(API.length + 1).split("\\").join("/"), readFileSync(full, "utf8")] as const);
    expect(routes.length).toBeGreaterThan(10);
    const unguarded = routes.filter(([rel, text]) => {
      if (rel in PUBLIC_ROUTES_BY_DESIGN) return false;
      if (rel.startsWith("public/")) return !/requireProfile\(|authenticateBotProfile\(|verifySignature\(|verifyKey/i.test(text);
      return !/isOwner\(|requireOwner\(|hasConsoleAccess\(|consoleViewer\(/.test(text);
    }).map(([rel]) => rel);
    expect(unguarded).toEqual([]);
    for (const rel of Object.keys(PUBLIC_ROUTES_BY_DESIGN)) expect(routes.some(([r]) => r === rel)).toBe(true);
  });
});

// QG, accès des co-gérants et AUTHORITY : OWNER seul, jamais un co-gérant.
describe("OWNER-only console routes", () => {
  it("check isOwner(), not the wider console access", () => {
    for (const rel of ["console/qg.ts", "console/authority.ts"]) {
      const text = readFileSync(join(API, rel), "utf8");
      expect(text).toMatch(/isOwner\(/);
      expect(text).not.toMatch(/hasConsoleAccess\(|consoleViewer\(/);
    }
  });
});
