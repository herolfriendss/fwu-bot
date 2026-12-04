import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "pnd-panel-store-")), "economy.sqlite");
const store = await import("./command-panel-store.js");

test("récents : 5 au plus, sans doublon ni favori, par serveur, membre et bot", () => {
  for (let i = 0; i < 8; i += 1) store.recordRecent("g", "u", "suckme", `cmd${i}//`, 1000 + i);
  store.recordRecent("g", "u", "suckme", "cmd7//", 2000);
  assert.deepEqual(store.listShortcuts("g", "u", "suckme").recents, ["cmd7//", "cmd6//", "cmd5//", "cmd4//", "cmd3//"]);
  assert.deepEqual(store.listShortcuts("g", "u", "guard"), { favorites: [], recents: [] });
  assert.deepEqual(store.listShortcuts("h", "u", "suckme"), { favorites: [], recents: [] });
  assert.equal(store.toggleFavorite("g", "u", "suckme", "cmd6//"), true);
  assert.deepEqual(store.listShortcuts("g", "u", "suckme"), { favorites: ["cmd6//"], recents: ["cmd7//", "cmd5//", "cmd4//", "cmd3//", "cmd2//"] });
  assert.equal(store.toggleFavorite("g", "u", "suckme", "cmd6//"), false);
});

test("favoris : 10 au plus, chemins encodés sans valeurs d'options", () => {
  for (let i = 0; i < store.MAX_FAVORITES; i += 1) store.toggleFavorite("g", "v", "fwu", `f${i}//`);
  assert.throws(() => store.toggleFavorite("g", "v", "fwu", "trop//"), /10 favoris/);
  assert.equal(store.encodePath({ command: "malus", sub: "perroquet" }), "malus//perroquet");
  assert.deepEqual(store.decodePath("sysp/config/admin-role"), { command: "sysp", group: "config", sub: "admin-role" });
});
