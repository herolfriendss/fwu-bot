// Applique l'avatar et la bannière animés (public/identity) aux applications Discord.
// À lancer par l'OWNER sur le VPS, depuis le dossier bot :
//   node --env-file=.env scripts/apply-identity.mjs            (simulation : rien n'est envoyé)
//   node --env-file=.env scripts/apply-identity.mjs --confirm  (applique)
//   ... --confirm --only guard,arcade                          (seulement certains bots)
// Les tokens sont lus dans .env, puis dans ~/fwu-bots/fwu-<bot>/.env pour les bots dédiés ;
// ils ne sont jamais affichés. Discord limite les changements
// d'avatar : en cas de limite, le script attend le délai demandé puis réessaie une fois.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const sharedProfiles = new URL("../../src/lib/bot-profiles.ts", import.meta.url);
const localProfiles = new URL("../bot-profiles.ts", import.meta.url);
const { BOT_PROFILES } = await import((existsSync(sharedProfiles) ? sharedProfiles : localProfiles).href);

const args = process.argv.slice(2);
const confirm = args.includes("--confirm");
const onlyIndex = args.indexOf("--only");
const only = onlyIndex >= 0 ? new Set(String(args[onlyIndex + 1] ?? "").split(",").filter(Boolean)) : null;

/** Pur : valeur d'une seule clé dans le texte d'un fichier .env (rien d'autre n'est gardé). */
export function readEnvKey(text, key) {
  for (const line of String(text).split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (match && match[1] === key) return match[2].trim().replace(/^(['"])(.*)\1$/, "$2") || null;
  }
  return null;
}

export function tokenFor(profile, config, env = process.env, home = homedir()) {
  const key = profile === "fwu" ? "DISCORD_TOKEN" : config.tokenEnv;
  const direct = String(env[key] ?? "").trim();
  if (direct) return direct;
  const file = join(home, "fwu-bots", `fwu-${profile}`, ".env");
  return existsSync(file) ? readEnvKey(readFileSync(file, "utf8"), key) : null;
}

function dataUri(path) {
  const url = new URL(`../../public/identity/${path}`, import.meta.url);
  return existsSync(url) ? `data:image/gif;base64,${readFileSync(url).toString("base64")}` : null;
}

async function patch(token, body, retry = true) {
  const response = await fetch("https://discord.com/api/v10/users/@me", {
    method: "PATCH",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (response.status === 429 && retry) {
    const wait = Math.min(Number((await response.json().catch(() => ({}))).retry_after ?? 60), 900);
    console.log(`  limite Discord : nouvel essai dans ${Math.ceil(wait)} s`);
    await new Promise((resolve) => setTimeout(resolve, wait * 1000 + 500));
    return patch(token, body, false);
  }
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(`HTTP ${response.status}${detail?.message ? ` (${String(detail.message).slice(0, 120)})` : ""}`);
  }
  return response.json();
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  let failures = 0;
  for (const [profile, config] of Object.entries(BOT_PROFILES)) {
    if (only && !only.has(profile)) continue;
    const token = tokenFor(profile, config);
    const avatar = dataUri(`${profile}-avatar.gif`);
    const banner = dataUri(`${profile}-banner.gif`);
    if (!token) { console.log(`- ${config.label} : pas de token dans .env, ignoré`); continue; }
    if (!avatar || !banner) { console.log(`- ${config.label} : images manquantes, ignoré`); continue; }
    if (!confirm) { console.log(`- ${config.label} : prêt (simulation, ajoute --confirm pour appliquer)`); continue; }
    try {
      const user = await patch(token, { avatar, banner });
      console.log(`✓ ${config.label} : identité appliquée (${user.username})`);
    } catch (error) {
      failures++;
      console.log(`✗ ${config.label} : ${error instanceof Error ? error.message : "échec"}`);
    }
  }
  process.exitCode = failures ? 1 : 0;
}
