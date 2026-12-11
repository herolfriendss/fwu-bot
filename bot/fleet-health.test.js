import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { evaluateFleet, runFleetHealth } from "./fleet-health.js";

// Faux programmes (curl, crontab, node) pour tester des morceaux de /maj. Ils sont créés à côté du
// bot, pas dans /tmp : sur le VPS, /tmp peut être monté « noexec » (11/12) et le shell prenait alors
// les VRAIS curl et crontab. Chaque appel vérifie d'abord que ce sont bien les faux qui répondent.
async function fakeBin(prefix) {
  const path = await import("node:path");
  const root = fileURLToPath(new URL("./.tmp-tests/", import.meta.url));
  fs.mkdirSync(root, { recursive: true });
  const dir = fs.mkdtempSync(path.join(root, prefix));
  // Le PATH est aussi fixé DANS le script : sur le VPS, bash ne gardait pas celui de l'environnement
  // (« command -v crontab » donnait /bin/crontab alors que le faux était exécutable).
  const prelude = `export PATH='${dir}:/usr/bin:/bin'\n`;
  const assertFakes = (env, names) => {
    for (const name of names) {
      const found = spawnSync("bash", ["-c", `${prelude}command -v ${name}`], { env, encoding: "utf8" }).stdout.trim();
      assert.equal(found, path.join(dir, name), `${name} doit être le faux programme du test, jamais le vrai`);
    }
  };
  return { dir, prelude, assertFakes, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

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

test("/maj report: the Render line compares the published commit, never assumes Render followed the VPS", async (t) => {
  const { execFileSync } = await import("node:child_process");
  const path = await import("node:path");
  const script = fs.readFileSync(fileURLToPath(new URL("../scripts/installation/fwu-auto-update.sh", import.meta.url)), "utf8");
  const block = script.slice(script.indexOf('RENDER_URL="${FWU_RENDER_URL'), script.indexOf('echo "$RENDER_NOTE"'));
  const { dir, prelude, assertFakes, cleanup } = await fakeBin("fwu-render-");
  t.after(cleanup);
  const sha = "0123456789abcdef0123456789abcdef01234567";
  const run = (body, target) => {
    fs.writeFileSync(path.join(dir, "curl"), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
    const env = { PATH: `${dir}:/usr/bin:/bin`, TARGET_COMMIT: target };
    assertFakes(env, ["curl"]);
    return execFileSync("bash", ["-c", `${prelude}${block}\nprintf '%s' "$RENDER_NOTE"`], { env, encoding: "utf8" });
  };
  assert.equal(run(`echo '{"commit":"${sha}","host":"render"}'`, sha), "Render : même version");
  assert.match(run(`echo '{"commit":"${"f".repeat(40)}"}'`, sha), /^Render : autre version \(fffffff\), il se déploie seul depuis main$/);
  assert.equal(run("exit 22", sha), "Render : version non lisible, non vérifié");
  assert.equal(run(`echo '{"commit":"$(id)"}'`, sha), "Render : version non lisible, non vérifié");
  assert.equal(run(`echo '{"commit":"${sha}"}'`, ""), "Render : commit visé inconnu, non comparé");
  assert.match(script, /status "done" "Terminée .*· VPS à jour · \$RENDER_NOTE"/);
});

test("/maj schedules backup and monitoring once, never twice, and keeps the OWNER's own lines", async (t) => {
  const { execFileSync } = await import("node:child_process");
  const path = await import("node:path");
  const script = fs.readFileSync(fileURLToPath(new URL("../scripts/installation/fwu-auto-update.sh", import.meta.url)), "utf8");
  const block = script.slice(script.indexOf("cron_once() {"), script.indexOf("# Synchronisation locale (04/12)"));
  assert.ok(script.indexOf("cron_once() {") > script.indexOf('if [[ "${FWU_UPDATE_DRY_RUN:-}" == "1" ]]; then echo "Essai à blanc'), "never in a dry run");
  const { dir, prelude, assertFakes, cleanup } = await fakeBin("fwu-cron-");
  t.after(cleanup);
  const tab = path.join(dir, "tab");
  fs.writeFileSync(tab, "5 5 * * * bash /home/opc/fwu-sauvegarde.sh --custom\n");
  fs.writeFileSync(path.join(dir, "crontab"), `#!/bin/bash\nif [[ "$1" == "-l" ]]; then cat "${tab}"; else cat > "${tab}.new" && mv "${tab}.new" "${tab}"; fi\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, "node"), "#!/bin/bash\n", { mode: 0o755 });
  const env = { PATH: `${dir}:/usr/bin:/bin`, H: "/home/opc", DATA: dir };
  const run = () => { assertFakes(env, ["crontab", "node"]); return execFileSync("bash", ["-c", `${prelude}${block}`], { env, encoding: "utf8" }); };
  run();
  assert.equal(fs.readFileSync(tab, "utf8"), "5 5 * * * bash /home/opc/fwu-sauvegarde.sh --custom\n", "the OWNER's backup line is kept, no duplicate; no webhook, no monitoring");
  fs.writeFileSync(path.join(dir, ".alerte-webhook"), "https://discord.com/api/webhooks/1/x");
  run();
  run();
  const lines = fs.readFileSync(tab, "utf8").trim().split("\n");
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^\* \* \* \* \* .*\/node \/home\/opc\/fwu-surveillance\.mjs >\/dev\/null 2>&1$/);
  fs.writeFileSync(tab, "");
  run();
  assert.match(fs.readFileSync(tab, "utf8"), /^17 4 \* \* \* bash \/home\/opc\/fwu-sauvegarde\.sh$/m);
});
