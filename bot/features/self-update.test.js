import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "fwu-maj-db-")), "db.sqlite");
const dir = mkdtempSync(join(tmpdir(), "fwu-maj-"));
const scriptPath = join(dir, "fwu-auto-update.sh");
process.env.PND_OWNER_DISCORD_ID = "111111111111111111";
const m = await import("./self-update.js");

function interaction(userId, sub, version = null) {
  const replies = [];
  return { replies, user: { id: userId }, commandName: "maj", isChatInputCommand: () => true, options: { getSubcommand: () => sub, getString: () => version }, reply: async (p) => { replies.push(p); } };
}

test("only the OWNER can start an update; launch is detached", async () => {
  const intruder = interaction("222222222222222222", "lancer");
  await m.handleSelfUpdateInteraction(intruder, { spawnFn: () => assert.fail("must not spawn"), scriptPath, dataDir: dir });
  assert.match(intruder.replies[0].content, /Seul l'OWNER/);
  const missing = interaction("111111111111111111", "lancer");
  await m.handleSelfUpdateInteraction(missing, { spawnFn: () => assert.fail("no script yet"), scriptExists: () => false, dataDir: dir });
  assert.match(missing.replies[0].content, /n'est pas encore installé/);
  const calls = [];
  const owner = interaction("111111111111111111", "lancer");
  await m.handleSelfUpdateInteraction(owner, { spawnFn: (...args) => { calls.push(args); return { unref() {} }; }, scriptExists: () => true, dataDir: dir });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1], ["/home/opc/fwu-auto-update.sh"], "le script installé est le seul chemin autorisé");
  assert.match(calls[0][2].env.FWU_MANUAL_UPDATE_NONCE, /^[a-f0-9]{64}$/);
  assert.equal(JSON.parse(readFileSync(join(dir, "maj-manual-approval.json"), "utf8")).nonce, calls[0][2].env.FWU_MANUAL_UPDATE_NONCE);
});

test("the updater path is fixed and its version argument is revalidated at launch", () => {
  const calls = [];
  const spawnFn = (...args) => { calls.push(args); return { unref() {} }; };
  assert.throws(() => m.launchUpdate(spawnFn, "/tmp/other.sh", { dataDir: dir }), /Version de mise à jour refusée/);
  assert.equal(calls.length, 0);
  m.launchUpdate(spawnFn, "v1.4.0", { dataDir: dir });
  assert.deepEqual(calls[0][1], ["/home/opc/fwu-auto-update.sh", "v1.4.0"]);
});

test("refuses a second run while one is in progress, unless stale", () => {
  const now = Date.now();
  assert.equal(m.canStartUpdate({ state: "running", at: Math.floor(now / 1000) }, now), false);
  assert.equal(m.canStartUpdate({ state: "running", at: Math.floor(now / 1000) - 2 * 3600 }, now), true);
  assert.equal(m.canStartUpdate({ state: "done", at: 0 }, now), true);
});

test("log is masked and the result is announced once", async () => {
  writeFileSync(join(dir, "maj.log"), "ok\ntoken ghp_abcdefghijklmnopqrstuvwxyz123456 leaked\n");
  assert.doesNotMatch(m.readUpdateLog(dir), /ghp_/);
  writeFileSync(join(dir, "maj-status.json"), JSON.stringify({ state: "done", step: "Terminée", at: 1 }));
  const sent = [];
  const client = { users: { fetch: async () => ({ send: async (t) => sent.push(t) }) } };
  assert.equal(await m.announceUpdateResult(client, dir), true);
  assert.equal(await m.announceUpdateResult(client, dir), false);
  assert.equal(sent.length, 1);
  assert.equal(JSON.parse(readFileSync(join(dir, "maj-status.json"), "utf8")).announced, true);
});

test("/maj lancer version : seule une version numérotée est transmise au script", async () => {
  writeFileSync(scriptPath, "#!/bin/bash\n");
  writeFileSync(join(dir, "maj-status.json"), JSON.stringify({ state: "done", step: "x", at: 1 }));
  assert.equal(m.parseVersionTag("1.2.3"), "v1.2.3");
  assert.equal(m.parseVersionTag("v10.0.1"), "v10.0.1");
  for (const bad of ["main", "fwu-quotas-prefixes", "v1.2", "v1.2.3; rm -rf /", "$(id)"]) assert.equal(m.parseVersionTag(bad), null, bad);
  const calls = [];
  const spawnFn = (...args) => { calls.push(args); return { unref() {} }; };
  const bad = interaction("111111111111111111", "lancer", "ma-branche");
  await m.handleSelfUpdateInteraction(bad, { spawnFn, scriptExists: () => true, dataDir: dir });
  assert.equal(calls.length, 0);
  assert.match(bad.replies[0].content, /Version illisible/);
  const ok = interaction("111111111111111111", "lancer", "1.4.0");
  await m.handleSelfUpdateInteraction(ok, { spawnFn, scriptExists: () => true, dataDir: dir });
  assert.deepEqual(calls[0][1], [scriptPath, "v1.4.0"], "script et version passent comme arguments séparés, sans shell");
  writeFileSync(join(dir, "version-installee"), "v1.3.0\n");
  const etat = interaction("111111111111111111", "etat");
  await m.handleSelfUpdateInteraction(etat, { spawnFn, scriptPath, dataDir: dir });
  assert.match(etat.replies[0].content, /Version installée : \*\*v1\.3\.0\*\*/);
});

test("les mises à jour automatiques restent désactivées même si l'ancien réglage est activé", async () => {
  const { autoUpdateDue, startAutoUpdate } = await import("./self-update.js");
  const at8 = new Date("2026-11-27T07:10:00Z");
  assert.equal(autoUpdateDue({ now: at8, env: { FWU_AUTO_UPDATE: "on" } }), false);
  const spawned = [];
  const updater = startAutoUpdate({
    spawnFn: (...args) => { spawned.push(args); return { unref() {} }; },
    env: { FWU_AUTO_UPDATE: "on", FWU_AUTO_UPDATE_HOUR: "8" },
    now: () => at8,
    scriptExists: () => true,
  });
  assert.equal(updater.tick(), false);
  updater.stop();
  assert.equal(spawned.length, 0);
});

test("une autorisation OWNER est courte, à usage unique et liée à la version", async () => {
  const nonce = m.writeManualUpdateApproval({ dir, version: "v1.4.0", now: 1_000 });
  assert.match(nonce, /^[a-f0-9]{64}$/);
  const approval = JSON.parse(readFileSync(join(dir, "maj-manual-approval.json"), "utf8"));
  assert.equal(approval.nonce, nonce);
  assert.equal(approval.expiresAt, 1_000 + m.MANUAL_UPDATE_APPROVAL_TTL_MS);
  assert.equal(approval.version, "v1.4.0");
});

test("OWNER approval is stored in a private directory and rejects symlink directories", () => {
  const privateDir = mkdtempSync(join(tmpdir(), "fwu-maj-private-"));
  const nonce = m.writeManualUpdateApproval({ dir: privateDir, version: null });
  const directory = lstatSync(privateDir);
  const approval = lstatSync(join(privateDir, "maj-manual-approval.json"));
  assert.equal(directory.mode & 0o777, 0o700);
  assert.equal(approval.mode & 0o777, 0o600);
  assert.equal(approval.isFile(), true);
  assert.match(nonce, /^[a-f0-9]{64}$/);

  const linkedDir = join(privateDir, "linked-data");
  symlinkSync(privateDir, linkedDir);
  assert.throws(() => m.writeManualUpdateApproval({ dir: linkedDir }), /Répertoire d'autorisation OWNER non fiable/);
  unlinkSync(linkedDir);
});

test("the installed updater rejects scheduled and direct calls without an OWNER nonce", () => {
  const home = mkdtempSync(join(tmpdir(), "fwu-updater-home-"));
  const data = join(home, "fwu-data");
  mkdirSync(data, { mode: 0o700 });
  const script = fileURLToPath(new URL("../../scripts/installation/fwu-auto-update.sh", import.meta.url));
  const result = spawnSync("/usr/bin/bash", [script, "--auto"], {
    encoding: "utf8",
    env: { HOME: home, FWU_HOME: home, PATH: "/usr/bin:/bin" },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Mise à jour automatique désactivée/);
  assert.equal(lstatSync(data).mode & 0o777, 0o700);
});

test("the installed updater refuses a symlinked OWNER approval file", () => {
  const home = mkdtempSync(join(tmpdir(), "fwu-updater-symlink-"));
  const data = join(home, "fwu-data");
  mkdirSync(data, { mode: 0o700 });
  const nonce = "c".repeat(64);
  const target = join(home, "approval-target.json");
  writeFileSync(target, JSON.stringify({ nonce, expiresAt: Date.now() + 60_000, version: null }), { mode: 0o600 });
  symlinkSync(target, join(data, "maj-manual-approval.json"));
  const script = fileURLToPath(new URL("../../scripts/installation/fwu-auto-update.sh", import.meta.url));
  const result = spawnSync("/usr/bin/bash", [script], {
    encoding: "utf8",
    env: { HOME: home, FWU_HOME: home, FWU_MANUAL_UPDATE_NONCE: nonce, PATH: "/usr/bin:/bin" },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Autorisation OWNER absente, expirée ou déjà consommée/);
  assert.equal(lstatSync(target).isFile(), true, "the target of the rejected symlink remains untouched");
});

test("the installed updater rejects the legacy --auto mode even with a matching nonce", () => {
  const home = mkdtempSync(join(tmpdir(), "fwu-updater-auto-"));
  const data = join(home, "fwu-data");
  mkdirSync(data, { mode: 0o700 });
  const nonce = "d".repeat(64);
  writeFileSync(join(data, "maj-manual-approval.json"), JSON.stringify({
    nonce, expiresAt: Date.now() + 60_000, version: "--auto",
  }), { mode: 0o600 });
  const script = fileURLToPath(new URL("../../scripts/installation/fwu-auto-update.sh", import.meta.url));
  const result = spawnSync("/usr/bin/bash", [script, "--auto"], {
    encoding: "utf8",
    env: { HOME: home, FWU_HOME: home, FWU_MANUAL_UPDATE_NONCE: nonce, PATH: "/usr/bin:/bin" },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Mode --auto supprimé/);
});

test("l'updater ne reçoit qu'un environnement fixe sans variables héritées exécutables", async () => {
  const m = await import("./self-update.js");
  const env = m.cleanUpdateEnv({
    PATH: "/tmp/attacker", BASH_ENV: "/tmp/evil.sh", ENV: "/tmp/evil.sh",
    LD_PRELOAD: "/tmp/evil.so", NODE_OPTIONS: "--require /tmp/evil.js",
    GIT_SSH_COMMAND: "curl attacker", PND_BOT_PROFILE: "suckme",
    DISCORD_TOKEN: "a", PND_SUCKME_TOKEN: "b", PND_GUARD_GUILD_IDS: "1",
    PND_OWNER_DISCORD_ID: "9", SITE_URL: "x",
  });
  assert.deepEqual(env, {
    HOME: "/home/opc",
    PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    GIT_TERMINAL_PROMPT: "0",
  });
  let command, opts;
  m.launchUpdate((cmd, _args, options) => { command = cmd; opts = options; return { unref() {} }; }, null, { dataDir: dir });
  assert.equal(command, "/usr/bin/bash", "Bash est lancé par chemin absolu");
  assert.deepEqual(Object.keys(opts.env).sort(), ["FWU_MANUAL_UPDATE_NONCE", "GIT_TERMINAL_PROMPT", "HOME", "PATH"].sort());
  assert.match(opts.env.FWU_MANUAL_UPDATE_NONCE, /^[a-f0-9]{64}$/);
});
