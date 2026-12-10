// Audit de finalisation (10/12, §10) : aucun bot ne se donne lui-même un rôle « de repli »,
// même pour remplacer SUCK ME. Les droits d'un bot viennent de son invitation, jamais de son code.
import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL(".", import.meta.url).pathname;
function* sources(dir) {
  for (const name of readdirSync(dir)) {
    if (["node_modules", "data", "fixtures"].includes(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sources(path);
    else if (name.endsWith(".js") && !name.endsWith(".test.js")) yield path;
  }
}

test("aucun appel ne donne un rôle au bot lui-même", () => {
  const selfGrant = /(members\.me|\.me)\??\.roles\??\.(add|set)\(|members\.(fetch|cache\.get)\(\s*(client|interaction\.client|guild\.client)\.user\.id\s*\)\??\.roles\.(add|set)/;
  const offenders = [...sources(root)].filter((file) => selfGrant.test(readFileSync(file, "utf8")));
  assert.deepEqual(offenders.map((f) => f.slice(root.length)), []);
});
