import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { evaluateFleet, runFleetHealth } from "./fleet-health.js";

const row = (name, status = "online", restarts = 0) => ({ name, pm2_env: { status, restart_time: restarts } });

test("every expected process online and stable passes", () => {
  const rows = [row("her-v5-bot"), row("fwu-guard", "online", 2)];
  assert.deepEqual(evaluateFleet({ expected: ["her-v5-bot", "fwu-guard"], before: rows, after: rows, site: { ok: true } }), { ok: true, online: 2, expected: 2, problems: [] });
});

test("absent, stopped, restart loop and unreachable site are each reported", () => {
  const before = [row("her-v5-bot"), row("fwu-guard"), row("fwu-suckme", "online", 1)];
  const after = [row("her-v5-bot", "errored"), row("fwu-suckme", "online", 3)];
  const result = evaluateFleet({ expected: ["her-v5-bot", "fwu-guard", "fwu-suckme"], before, after, site: { ok: false, reason: "injoignable" } });
  assert.equal(result.ok, false);
  assert.deepEqual(result.problems, ["her-v5-bot: errored", "fwu-guard: absent", "fwu-suckme: redémarre en boucle", "site local: injoignable"]);
  assert.equal(result.online, 0);
});

test("the CLI samples PM2 twice around the window and probes the site", async () => {
  const lists = [[row("her-v5-bot")], [row("her-v5-bot")]];
  const slept = [];
  const lines = [];
  const code = await runFleetHealth(["--expect", "her-v5-bot", "--window", "30", "--site", "http://127.0.0.1:3000/"], {
    list: async () => lists.shift(),
    sleep: async (ms) => slept.push(ms),
    fetchFn: async () => ({ status: 200 }),
    log: (line) => lines.push(line),
  });
  assert.equal(code, 0);
  assert.deepEqual(slept, [30_000]);
  assert.match(lines[0], /1\/1 en ligne et stables sur 30 s, site local joignable/);
  assert.equal(await runFleetHealth(["--expect", "her-v5-bot"], { list: async () => null, sleep: async () => {}, log: () => {} }), 1);
  assert.equal(await runFleetHealth(["--expect", "BAD NAME;rm"], { log: () => {} }), 2);
  const failing = await runFleetHealth(["--expect", "her-v5-bot", "--site", "http://x/"], {
    list: async () => [row("her-v5-bot")], sleep: async () => {}, fetchFn: async () => ({ status: 502 }), log: (line) => lines.push(line),
  });
  assert.equal(failing, 1);
  assert.match(lines.at(-1), /site local: HTTP 502/);
});

test("/maj pipeline: the version is recorded only after the fleet health check passes", () => {
  const script = fs.readFileSync(fileURLToPath(new URL("../scripts/installation/fwu-auto-update.sh", import.meta.url)), "utf8");
  const health = script.indexOf('node "$REPO/bot/fleet-health.js"');
  assert.ok(health > script.indexOf('[[ -z "$broken" ]] || fail'));
  assert.ok(health < script.indexOf('printf \'%s\\n\' "$REF" > "$INSTALLED_FILE"'));
  assert.match(script, /0\) expect="\$expect fwu-\$b" ;;/);
  assert.match(script, /\[\[ "\$HEALTH_RC" == 0 \]\] \|\| fail "Santé après mise à jour/);
});
