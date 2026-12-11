import test from "node:test";
import assert from "node:assert/strict";
import { resolveLegacyCommandName } from "./v4-commands.js";

function musicInteraction(subcommand, group = "player") {
  return {
    commandName: "music",
    options: {
      getSubcommandGroup: () => group,
      getSubcommand: () => subcommand,
    },
  };
}

test("the grouped music command preserves every legacy player route", () => {
  const routes = [
    ["play", "play"],
    ["pause", "pause"],
    ["resume", "resume"],
    ["skip", "skip"],
    ["stop", "stop"],
    ["queue", "queue"],
    ["nowplaying", "nowplaying"],
    ["volume", "volume"],
    ["loop", "loop"],
    ["shuffle", "shuffle"],
    ["clearqueue", "clearqueue"],
    ["remove", "remove"],
    ["join", "join"],
    ["leave", "leave"],
    ["panel", "musicpanel"],
  ];
  for (const [subcommand, expected] of routes) {
    assert.equal(resolveLegacyCommandName(musicInteraction(subcommand)), expected);
  }
});

test("grouped voice access and privacy actions keep their legacy handlers", () => {
  const make = (group, subcommand) => ({
    commandName: "voice",
    options: { getSubcommandGroup: () => group, getSubcommand: () => subcommand },
  });
  assert.equal(resolveLegacyCommandName(make("access", "grant")), "access");
  assert.equal(resolveLegacyCommandName(make("access", "revoke")), "unaccess");
  assert.equal(resolveLegacyCommandName(make("private", "activer")), "pv");
  assert.equal(resolveLegacyCommandName(make("private", "liste")), "pv");
  assert.equal(resolveLegacyCommandName(make("private", "retirer")), "pv");
});

test("unrelated roots and unknown music groups are not rewritten", () => {
  assert.equal(resolveLegacyCommandName({ commandName: "radio", options: {} }), "radio");
  assert.equal(resolveLegacyCommandName(musicInteraction("play", "unknown")), "music");
});


test("direct music roots are routed without the legacy /music player group", () => {
  const names = ["play", "recherche", "pause", "resume", "skip", "stop", "queue", "nowplaying", "volume", "loop", "shuffle", "clearqueue", "remove", "join", "leave", "musicpanel"];
  for (const name of names) {
    assert.equal(resolveLegacyCommandName({ commandName: name, options: {} }), name);
  }
});

test("/access et /unaccess directes (06/12) : même chemin que =access et =unaccess, pour le seul membre choisi", async () => {
  const { buildPlan } = await import("./v4-commands.js");
  const target = { id: "300000000000000001" };
  const make = (commandName) => ({ commandName, options: { getUser: () => target, getSubcommandGroup: () => null, getSubcommand: () => null } });
  const grant = buildPlan(make("access"));
  assert.equal(grant.content, "=access <@300000000000000001>");
  assert.equal(grant.handler, "voice");
  assert.equal(grant.ephemeral, true);
  assert.equal(buildPlan(make("unaccess")).content, "=unaccess <@300000000000000001>");
});

test("/voice private mode|cohote|revoquer|historique (Q4) se traduisent en =pv, en réponse privée", async () => {
  const { buildPlan } = await import("./v4-commands.js");
  const target = { id: "300000000000000001" };
  const make = (subcommand, strings = {}, user = target) => ({ commandName: "voice", options: {
    getSubcommandGroup: () => "private", getSubcommand: () => subcommand,
    getString: (name) => strings[name] ?? null, getUser: () => user,
  } });
  assert.equal(buildPlan(make("mode", { mode: "detection" })).content, "=pv mode detection");
  assert.equal(buildPlan(make("historique")).content, "=pv historique");
  assert.equal(buildPlan(make("revoquer")).content, "=pv revoquer <@300000000000000001>");
  assert.equal(buildPlan(make("cohote", { action: "ajouter" })).content, "=pv cohote <@300000000000000001>");
  assert.equal(buildPlan(make("cohote", { action: "retirer" })).content, "=pv cohote retirer <@300000000000000001>");
  assert.equal(buildPlan(make("cohote", { action: "liste" })).content, "=pv cohotes");
  assert.equal(buildPlan(make("cohote", { action: "ajouter" }, null)).content, "=pv cohote");
  for (const sub of ["mode", "historique", "revoquer", "cohote"]) assert.equal(buildPlan(make(sub, { mode: "attente", action: "liste" })).ephemeral, true);
});

test("=access donne voir + rejoindre au seul membre visé ; =unaccess retire les deux", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("./voice-commands.js", import.meta.url), "utf8");
  assert.match(source, /permissionOverwrites\.edit\(target, \{ ViewChannel: true, Connect: true \}, `Accès vocal accordé/);
  assert.match(source, /permissionOverwrites\.edit\(target, \{ ViewChannel: null, Connect: null \}, `Accès vocal retiré/);
  const accessBlock = source.slice(source.indexOf('if (command === "=access" || command === "=unaccess") {\n      const parts'), source.indexOf('} else if (command === "=unpv")'));
  assert.doesNotMatch(accessBlock, /roles\.everyone/, "=access ne touche jamais @everyone");
  const move = readFileSync(new URL("./voice-move.js", import.meta.url), "utf8");
  assert.doesNotMatch(move.slice(move.indexOf("async function handleAccessAll")), /edit\(guild\.roles\.everyone/, "=accessall n'ouvre plus le vocal à @everyone");
});
