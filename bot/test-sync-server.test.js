import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestSyncServer } from "./scripts/test-sync-server.mjs";

const SECRET = "t".repeat(40);
const OWNER = "111111111111111111";
const GUILD = "222222222222222222";
const OTHER = "333333333333333333";

async function start() {
  const file = join(mkdtempSync(join(tmpdir(), "test-sync-")), "settings.json");
  const server = createTestSyncServer({ secret: SECRET, ownerId: OWNER, file, allowedGuilds: [GUILD] });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const auth = { Authorization: `Bearer fwu.${SECRET}` };
  const post = (body, path = "/api/public/bot-sync", headers = auth) => fetch(base + path, { method: "POST", headers, body: JSON.stringify(body) });
  return { server, base, auth, post, file };
}

test("simulateur de recette : secret exigé, seul le serveur de test est servi", async () => {
  const { server, base, auth } = await start();
  try {
    assert.equal((await fetch(`${base}/api/public/bot-sync`)).status, 401);
    assert.equal((await fetch(`${base}/api/public/bot-sync`, { headers: { Authorization: `Bearer fwu.${"x".repeat(40)}` } })).status, 401);
    const res = await fetch(`${base}/api/public/bot-sync`, { headers: auth });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { guilds: { [GUILD]: {} }, profile: "fwu" });
    const again = await fetch(`${base}/api/public/bot-sync`, { headers: { ...auth, "If-None-Match": res.headers.get("etag") } });
    assert.equal(again.status, 304);
  } finally { server.close(); }
});

test("simulateur de recette : rôles SYS+ et WHITELIST par l'OWNER seulement ; modules ; IA indisponible", async () => {
  const { server, base, auth, post, file } = await start();
  try {
    assert.equal((await post({ action: "set-sysplus-role", guildId: GUILD, roleId: "444444444444444444", actorId: "555555555555555555" })).status, 403);
    assert.equal((await post({ action: "set-sysplus-role", guildId: OTHER, roleId: "444444444444444444", actorId: OWNER })).status, 403);
    assert.equal((await post({ action: "set-sysplus-role", guildId: GUILD, roleId: "444444444444444444", actorId: OWNER })).status, 200);
    assert.equal((await post({ action: "set-whitelist-role", guildId: GUILD, roleId: "666666666666666666", actorId: OWNER })).status, 200);
    const saved = await post({ action: "module-settings", module: "moderation", guildId: GUILD, actorId: OWNER, changes: { logChannelId: "777777777777777777" } });
    assert.equal(saved.status, 200);
    assert.equal((await post({ action: "module-settings", module: "inconnu", guildId: GUILD, actorId: OWNER, settings: {} })).status, 400);
    assert.equal((await post({ action: "ai-help-answer", guildId: GUILD })).status, 503);
    assert.deepEqual(await (await post({ action: "custom-command", guildId: GUILD })).json(), { found: false });
    assert.equal((await post({ status: "ok" }, "/api/public/bot-status")).status, 200);
    const settings = (await (await fetch(`${base}/api/public/bot-sync`, { headers: auth })).json()).guilds[GUILD];
    assert.deepEqual(settings.sysPlus, { roleId: "444444444444444444", whitelistRoleId: "666666666666666666" });
    assert.equal(settings.moderation.logChannelId, "777777777777777777");
    assert.ok(JSON.parse(readFileSync(file, "utf8"))[GUILD]);
  } finally { server.close(); }
});

test("simulateur de recette : configuration incomplète refusée au démarrage", () => {
  assert.throws(() => createTestSyncServer({ secret: "court", ownerId: OWNER, file: "x", allowedGuilds: [GUILD] }), /32 à 256/);
  assert.throws(() => createTestSyncServer({ secret: SECRET, ownerId: "", file: "x", allowedGuilds: [GUILD] }), /OWNER/);
  assert.throws(() => createTestSyncServer({ secret: SECRET, ownerId: OWNER, file: "x", allowedGuilds: [] }), /seul serveur/);
});
