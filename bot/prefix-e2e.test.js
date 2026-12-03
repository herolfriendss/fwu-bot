// Bout en bout : le vrai index.js de chaque bot démarre (Discord simulé) et doit
// répondre à SES commandes à préfixe, avec SON préfixe ; une commande tapée avec le
// préfixe d'un autre bot reçoit la bonne forme, de son seul bot propriétaire.
import assert from "node:assert/strict";
import test from "node:test";
import { runBotCommands } from "./scripts/prefix-e2e.mjs";

const answered = (results, command) => (results[command] ?? []).join("\n");

test("FDPDLAVOC répond avec le préfixe v et corrige les préfixes d'autres bots", async () => {
  const r = await runBotCommands("fdpdlavoc", ["vpv", "vunpv", "vpanel", "vmoveall", "vmv", "vaide", "spv", "gpanel", "sunpv"]);
  for (const command of ["vpv", "vunpv", "vpanel"]) assert.match(answered(r, command), /Rejoins le salon vocal/, command);
  assert.match(answered(r, "vmoveall"), /mvall #vocal-cible/);
  assert.match(answered(r, "vmv"), /`vmv @membre`/, "l'aide montre le préfixe v");
  assert.match(answered(r, "vaide"), /Commandes de FDPDLAVOC/);
  assert.match(answered(r, "spv"), /`vpv`/);
  assert.match(answered(r, "gpanel"), /`vpanel`/);
  assert.match(answered(r, "sunpv"), /`vunpv`/);
});

test("GUARD : gban sans cible affiche l'aide, jamais « a été banni »", async () => {
  const r = await runBotCommands("guard", ["gban", "gkick", "gaide", "vban", "sban"]);
  assert.match(answered(r, "gban"), /Utilisation : `gban/);
  assert.doesNotMatch(answered(r, "gban"), /banni\./);
  assert.match(answered(r, "gkick"), /Utilisation : `gkick/);
  assert.match(answered(r, "gaide"), /Commandes de GUARD/);
  assert.match(answered(r, "vban"), /`gban`/);
  assert.match(answered(r, "sban"), /`gban`/);
});

test("SUCK ME, LE FISC et INVEST PLUS répondent avec leur préfixe", async () => {
  const s = await runBotCommands("suckme", ["sdog", "saide", "shelp", "spv", "fdog"]);
  assert.match(answered(s, "sdog"), /`sdog @membre`/);
  assert.match(answered(s, "saide"), /Commandes de SUCK ME/);
  assert.match(answered(s, "shelp"), /Commandes de SUCK ME/);
  assert.deepEqual(s["spv"], [], "SUCK ME ne répond pas aux commandes possédées par FDPDLAVOC");
  assert.match(answered(s, "fdog"), /`sdog/);
  const f = await runBotCommands("fisc", ["fbalance", "faide", "sbalance"]);
  assert.match(answered(f, "fbalance"), /Solde/);
  assert.match(answered(f, "faide"), /Commandes de LE FISC/);
  assert.match(answered(f, "sbalance"), /`fbalance`/);
  const i = await runBotCommands("investplus", ["iaide"]);
  assert.match(answered(i, "iaide"), /Commandes de Invest \+/);
});

test("FWU PRIME utilise p pour l'aide partagée ; les commandes de domaine restent slash-only", async () => {
  const r = await runBotCommands("fwu", ["paide", "phelp", "pcommandes", "pban"]);
  assert.match(answered(r, "paide"), /Commandes|Aide/);
  assert.match(answered(r, "phelp"), /Commandes|Aide/);
  assert.match(answered(r, "pcommandes"), /Commandes|Aide/);
  assert.deepEqual(r["pban"], [], "p ne doit pas exécuter les commandes réservées à GUARD");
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
