import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { consolePrefixes, consoleRegistry, consoleRegistryLine, replaceRegistryLine } from "@/lib/console-registry";

const html = readFileSync(resolve(process.cwd(), "public/console/index.html"), "utf8");

describe("registre de la console", () => {
  it("la page /console/ contient le registre à jour (npx tsx scripts/sync-console-registry.ts)", () => {
    expect(replaceRegistryLine(html, consoleRegistryLine())).toBe(html);
  });
  it("chaque bot actif a ses commandes et chaque commande slash une catégorie", () => {
    const reg = consoleRegistry();
    expect(Object.keys(reg)).toHaveLength(11);
    for (const r of Object.values(reg)) for (const [name, , cat] of r.s) { expect(name).toBeTruthy(); expect(cat).toBeTruthy(); }
  });
  it("les préfixes de démonstration correspondent aux préfixes réels", () => {
    for (const [id, prefix] of Object.entries(consolePrefixes())) {
      const m = html.match(new RegExp(`\\{id:'${id}',name:'[^']*',prefix:'([^']*)'`));
      expect(m?.[1], id).toBe(prefix);
    }
  });
});
