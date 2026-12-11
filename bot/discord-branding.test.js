// Décision du 26/11/2026 (FWU V2) : aucun nom de produit « FWU » dans ce que Discord affiche
// (embeds, messages, raisons du journal d'audit, noms de salons créés, descriptions de commandes).
// Les identifiants internes (IS_FWU, PND_FWU_*, FWU_UPDATE_*…) et les commentaires restent libres.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const BOT = fileURLToPath(new URL(".", import.meta.url));
const ROOT = join(BOT, "..");

// Messages qui ne vont qu'à la console au démarrage (jamais dans Discord).
const CONSOLE_ONLY = new Set(["owner-config.js", "bot-runtime.js"]);

function sources(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (["node_modules", "data", "fixtures", "scripts"].includes(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (name.endsWith(".js") && !name.endsWith(".test.js")) out.push(path);
  }
  return out;
}

/** Texte des littéraux de chaîne (commentaires retirés) qui contient « FWU » hors identifiant. */
function brandedLiterals(code) {
  const withoutComments = code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
  const literals = withoutComments.match(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g) ?? [];
  return literals.filter((literal) => /(^|[^A-Z_])FWU(?![A-Z_])/.test(literal.replace(/\b[A-Z_]*FWU[A-Z_]+\b|\bIS_FWU\b/g, "")));
}

test("no Discord-facing bot text carries the FWU product name", () => {
  const offenders = [];
  for (const file of sources(BOT)) {
    const rel = relative(BOT, file);
    if (CONSOLE_ONLY.has(rel)) continue;
    for (const literal of brandedLiterals(readFileSync(file, "utf8"))) offenders.push(`${rel}: ${literal.slice(0, 80)}`);
  }
  assert.deepEqual(offenders, []);
});

test("slash command descriptions and bot labels never show FWU in Discord", () => {
  for (const file of ["src/lib/slash-commands.ts", "src/lib/bot-profiles.ts"]) {
    const code = readFileSync(join(ROOT, file), "utf8");
    for (const match of code.matchAll(/(?:description|label|summary)\s*:\s*("(?:[^"\\]|\\.)*")/g)) {
      const isPrimeProductLabel = file === "src/lib/bot-profiles.ts" && match[1] === '"FWU PRIME"';
      if (!isPrimeProductLabel) assert.doesNotMatch(match[1], /\bFWU\b/, `${file} : ${match[1]}`);
    }
    for (const match of code.matchAll(/\bsub\(\s*"[^"]+"\s*,\s*("(?:[^"\\]|\\.)*")/g)) {
      assert.doesNotMatch(match[1], /\bFWU\b/, `${file} : ${match[1]}`);
    }
  }
});

test("bot signatures name only the bot (the main bot signs nothing)", async () => {
  const { themeFooterFrom } = await import("./theme.js");
  assert.equal(themeFooterFrom({}), "");
  assert.equal(themeFooterFrom({ PND_BOT_PROFILE: "guard" }), "GUARD");
  assert.equal(themeFooterFrom({ PND_BOT_PROFILE: "fisc" }), "LE FISC");
});

test("les choix de bot dans les commandes et le nom affiché du bot principal ne disent jamais FWU", async () => {
  const code = readFileSync(join(ROOT, "src/lib/slash-commands.ts"), "utf8");
  for (const match of code.matchAll(/\bname:\s*("(?:[^"\\]|\\.)*")\s*,\s*value:/g)) assert.doesNotMatch(match[1], /\bFWU\b/, match[1]);
  const { discordBotLabel } = await import("./bot-runtime.js");
  assert.equal(discordBotLabel("fwu"), "Bot principal");
  assert.equal(discordBotLabel("guard"), "GUARD");
  const index = readFileSync(join(ROOT, "bot/index.js"), "utf8");
  assert.match(index, /const BOT_LABEL = discordBotLabel\(RUNTIME\.profile\)/);
});

test("alerte « Erreurs répétées » : la cause d'un log central non livré, sans contenu ni mise en forme", async () => {
  const { repeatedErrorDetails } = await import("./logs-hub.js");
  assert.equal(repeatedErrorDetails("Bot principal", "sync_error", 5), "Bot principal : code `sync_error` 5 fois en 5 minutes.");
  const text = repeatedErrorDetails("Bot principal", "central_log_error", 5, { reason: "salon « logs-voc » introuvable dans le Logs Hub (`/logs configurer`)\nx" });
  assert.match(text, /\nCause : salon « logs-voc » introuvable dans le Logs Hub \( \/logs configurer \) x\.$/);
  assert.doesNotMatch(text, /\bFWU\b/);
});
