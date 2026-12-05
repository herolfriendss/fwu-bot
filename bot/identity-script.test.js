import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readEnvKey, tokenFor } from "./scripts/apply-identity.mjs";

test("readEnvKey ne lit que la clé demandée", () => {
  assert.equal(readEnvKey("A=1\nexport PND_X_TOKEN='abc'\n", "PND_X_TOKEN"), "abc");
  assert.equal(readEnvKey("PND_X_TOKEN=\n", "PND_X_TOKEN"), null);
  assert.equal(readEnvKey("# PND_X_TOKEN=abc", "PND_X_TOKEN"), null);
});

test("tokenFor : variable d'environnement, puis .env du bot dédié", () => {
  const home = mkdtempSync(join(tmpdir(), "identity-"));
  mkdirSync(join(home, "fwu-bots", "fwu-arcade"), { recursive: true });
  writeFileSync(join(home, "fwu-bots", "fwu-arcade", ".env"), "PND_ARCADE_TOKEN=dedie\n");
  const config = { tokenEnv: "PND_ARCADE_TOKEN" };
  assert.equal(tokenFor("arcade", config, {}, home), "dedie");
  assert.equal(tokenFor("arcade", config, { PND_ARCADE_TOKEN: "env" }, home), "env");
  assert.equal(tokenFor("guard", { tokenEnv: "PND_GUARD_TOKEN" }, {}, home), null);
  assert.equal(tokenFor("fwu", {}, { DISCORD_TOKEN: "main" }, home), "main");
});

test("chaque bot a son avatar et sa bannière", () => {
  for (const id of ["fwu", "guard", "fdpdlavoc", "suckme", "fisc", "investplus", "social", "event", "dispatch", "arcade", "authority"]) {
    for (const kind of ["avatar", "banner"]) assert.ok(existsSync(new URL(`../public/identity/${id}-${kind}.gif`, import.meta.url)), `${id}-${kind}`);
  }
});
