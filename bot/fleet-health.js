// Contrôle de santé de la flotte après /maj lancer (décision 148).
// Deux relevés PM2 espacés : chaque processus attendu doit être « online » aux deux et ne pas avoir
// redémarré entre eux (détection des boucles de redémarrage). Le site local, par lequel passent la
// synchronisation et les relais entre bots, doit répondre. Aucun secret n'est lu ni affiché.
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function evaluateFleet({ expected, before, after, site = null }) {
  const byName = (rows) => new Map((Array.isArray(rows) ? rows : []).map((row) => [row?.name, row]));
  const first = byName(before);
  const second = byName(after);
  const problems = [];
  for (const name of expected) {
    const a = first.get(name);
    const b = second.get(name);
    if (!a || !b) problems.push(`${name}: absent`);
    else if (a.pm2_env?.status !== "online" || b.pm2_env?.status !== "online") problems.push(`${name}: ${b.pm2_env?.status ?? "inconnu"}`);
    else if (Number(b.pm2_env?.restart_time ?? 0) > Number(a.pm2_env?.restart_time ?? 0)) problems.push(`${name}: redémarre en boucle`);
  }
  if (site && !site.ok) problems.push(`site local: ${site.reason}`);
  return { ok: problems.length === 0, online: expected.length - problems.filter((p) => !p.startsWith("site local")).length, expected: expected.length, problems };
}

function pm2List() {
  return new Promise((resolve) => {
    execFile("pm2", ["jlist"], { timeout: 30_000, maxBuffer: 32 * 1024 * 1024 }, (error, stdout) => {
      if (error) return resolve(null);
      try { resolve(JSON.parse(stdout)); } catch { resolve(null); }
    });
  });
}

async function probeSite(url, fetchFn = fetch) {
  try {
    const response = await fetchFn(url, { signal: AbortSignal.timeout(10_000), redirect: "manual" });
    return response.status < 500 ? { ok: true } : { ok: false, reason: `HTTP ${response.status}` };
  } catch {
    return { ok: false, reason: "injoignable" };
  }
}

export async function runFleetHealth(argv, { list = pm2List, fetchFn = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log } = {}) {
  const args = Object.fromEntries(argv.reduce((pairs, token, index) => (token.startsWith("--") ? [...pairs, [token.slice(2), argv[index + 1]]] : pairs), []));
  const expected = String(args.expect ?? "").split(/[\s,]+/).filter((name) => /^[a-z0-9-]{2,40}$/.test(name));
  const windowSeconds = Math.min(Math.max(Number(args.window) || 60, 5), 600);
  if (expected.length === 0) {
    log("usage : fleet-health.js --expect \"her-v5-bot fwu-guard …\" [--window 60] [--site http://127.0.0.1:3000/]");
    return 2;
  }
  const before = await list();
  await sleep(windowSeconds * 1000);
  const after = await list();
  if (!before || !after) {
    log("❌ Santé de la flotte : PM2 illisible.");
    return 1;
  }
  const site = args.site ? await probeSite(args.site, fetchFn) : null;
  const result = evaluateFleet({ expected, before, after, site });
  log(result.ok
    ? `✅ Santé de la flotte : ${result.online}/${result.expected} en ligne et stables sur ${windowSeconds} s${site ? ", site local joignable" : ""}.`
    : `❌ Santé de la flotte : ${result.problems.join(" · ")}`);
  return result.ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runFleetHealth(process.argv.slice(2)).then((code) => process.exit(code));
}
