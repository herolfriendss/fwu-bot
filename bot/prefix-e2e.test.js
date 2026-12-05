// Bout en bout : le vrai index.js de chaque bot démarre (Discord simulé) et doit
// répondre à SES commandes à préfixe, avec SON préfixe ; une commande tapée avec le
// préfixe d'un autre bot reçoit la bonne forme, de son seul bot propriétaire.
import assert from "node:assert/strict";
import test from "node:test";
import { runBotCommands } from "./scripts/prefix-e2e.mjs";

const answered = (results, command) => (results[command] ?? []).join("\n");

test("FDPDLAVOC répond avec le préfixe ; et corrige les préfixes d'autres bots", async () => {
  const r = await runBotCommands("fdpdlavoc", [";pv", ";unpv", ";panel", ";moveall", ";mv", ";aide", "=pv", "+panel", "=unpv"]);
  for (const command of [";pv", ";unpv", ";panel"]) assert.match(answered(r, command), /Rejoins le salon vocal/, command);
  assert.match(answered(r, ";moveall"), /mvall #vocal-cible/);
  assert.match(answered(r, ";mv"), /`;mv @membre`/, "l'aide montre le préfixe ;");
  assert.match(answered(r, ";aide"), /Commandes de FDPDLAVOC/);
  assert.match(answered(r, "=pv"), /`;pv`/);
  assert.match(answered(r, "+panel"), /`;panel`/);
  assert.match(answered(r, "=unpv"), /`;unpv`/);
});

test("GUARD : +ban sans cible affiche l'aide, jamais « a été banni »", async () => {
  const r = await runBotCommands("guard", ["+ban", "+kick", "+aide", ";ban", "=ban"]);
  assert.match(answered(r, "+ban"), /Utilisation : `\+ban/);
  assert.doesNotMatch(answered(r, "+ban"), /banni\./);
  assert.match(answered(r, "+kick"), /Utilisation : `\+kick/);
  assert.match(answered(r, "+aide"), /Commandes de GUARD/);
  assert.match(answered(r, ";ban"), /`\+ban`/);
  assert.match(answered(r, "=ban"), /`\+ban`/);
});

test("SUCK ME, LE FISC et INVEST PLUS répondent avec leur préfixe", async () => {
  const s = await runBotCommands("suckme", ["=dog", "=aide", "=help", "=pv", "-dog"]);
  assert.match(answered(s, "=dog"), /`=dog @membre`/);
  assert.match(answered(s, "=aide"), /Commandes de SUCK ME/);
  assert.match(answered(s, "=help"), /Commandes de SUCK ME/);
  assert.deepEqual(s["=pv"], [], "SUCK ME ne répond pas aux commandes possédées par FDPDLAVOC");
  assert.match(answered(s, "-dog"), /`=dog/);
  const f = await runBotCommands("fisc", ["-balance", "-aide", "=balance"]);
  assert.match(answered(f, "-balance"), /Solde/);
  assert.match(answered(f, "-aide"), /Commandes de LE FISC/);
  assert.match(answered(f, "=balance"), /`-balance`/);
  const i = await runBotCommands("investplus", ["$aide"]);
  assert.match(answered(i, "$aide"), /Commandes de Invest \+/);
});

test("FWU PRIME utilise * pour l'aide partagée ; les commandes de domaine restent slash-only", async () => {
  const r = await runBotCommands("fwu", ["*aide", "*help", "*commandes", "*ban"]);
  assert.match(answered(r, "*aide"), /Commandes|Aide/);
  assert.match(answered(r, "*help"), /Commandes|Aide/);
  assert.match(answered(r, "*commandes"), /Commandes|Aide/);
  assert.deepEqual(r["*ban"], [], "* ne doit pas exécuter les commandes réservées à GUARD");
});

// Balayage : chaque commande à préfixe de chaque bot, tapée par un simple membre, reçoit
// une réponse (aide, refus…) et jamais une erreur de programmation.
const PROGRAMMING_ERROR = /is not a function|is not defined|Cannot read propert|Cannot destructure|is not iterable|Received one or more errors|Invalid Form Body/;
test("balayage : toutes les commandes à préfixe répondent, sans erreur de programmation", { timeout: 600_000 }, async () => {
  const { PREFIX_COMMAND_OWNERS, BRIDGED_PREFIX_COMMANDS, DEFAULT_PREFIXES } = await import("./bot-runtime.js");
  for (const profile of ["guard", "fdpdlavoc", "suckme", "fisc", "investplus"]) {
    const prefix = DEFAULT_PREFIXES[profile];
    const commands = [...PREFIX_COMMAND_OWNERS[profile], ...BRIDGED_PREFIX_COMMANDS[profile]].map((word) => `${prefix}${word}`);
    const results = await runBotCommands(profile, commands, { as: "member", waitMs: 150, withLogs: true, timeoutMs: 300_000 });
    const silent = commands.filter((command) => !(results[command] ?? []).length);
    assert.deepEqual(silent, [], `${profile} : commandes sans réponse`);
    const broken = commands.filter((command) => PROGRAMMING_ERROR.test((results[command] ?? []).join(" ")));
    assert.deepEqual(broken, [], `${profile} : erreurs de programmation`);
    assert.doesNotMatch(results.__stderr, PROGRAMMING_ERROR, `${profile} : erreur dans les journaux`);
  }
});
