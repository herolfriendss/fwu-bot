import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { GUILD_NOT_ALLOWED_REFUSAL, LOGS_HUB_REFUSAL, gateInteraction, isLogsConfigureCommand, refuseGatedInteraction } from "./interaction-gate.js";
import { runtimeSource } from "./runtime-source.js";

const HUB = "300000000000000001";
const SOURCE = "200000000000000001";
const OTHER = "400000000000000001";
const deps = (extra = {}) => ({ allowedGuild: (id) => id === HUB || id === SOURCE, isLogsHub: (id) => id === HUB, carriesLogsCommand: true, ...extra });

function command(name, sub, { guildId = HUB, group = null } = {}) {
  return {
    guildId, commandName: name,
    isChatInputCommand: () => true, isAutocomplete: () => false, isRepliable: () => true,
    isMessageComponent: () => false, isModalSubmit: () => false,
    options: { getSubcommand: () => sub, getSubcommandGroup: () => group },
  };
}
function component(customId, guildId = HUB) {
  return { guildId, customId, isChatInputCommand: () => false, isAutocomplete: () => false, isRepliable: () => true, isMessageComponent: () => true, isModalSubmit: () => false };
}
function recorder(target) {
  const calls = [];
  Object.assign(target, {
    replied: false, deferred: false,
    reply: async (p) => { target.replied = true; calls.push(["reply", p]); },
    editReply: async (p) => calls.push(["editReply", p]),
    followUp: async (p) => calls.push(["followUp", p]),
    respond: async (p) => calls.push(["respond", p]),
  });
  return calls;
}

test("scénario A : /logs configurer passe dans le serveur de logs sur le bot qui porte /logs", () => {
  assert.deepEqual(gateInteraction(command("logs", "configurer"), deps()), { pass: true });
});

test("seule la sous-commande exacte /logs configurer est exemptée", () => {
  for (const sub of ["statut", "rechercher", "hub", "source-activer"]) {
    assert.equal(gateInteraction(command("logs", sub), deps()).pass, false, sub);
  }
  assert.equal(isLogsConfigureCommand(command("logs", "configurer", { group: "x" })), false);
  assert.equal(gateInteraction(command("logs", "configurer"), deps({ carriesLogsCommand: false })).pass, false, "un autre bot ne la traite pas");
});

test("scénario C : /antinuke activer est refusée dans le serveur de logs avec un refus privé immédiat", async () => {
  const interaction = command("antinuke", "activer");
  const decision = gateInteraction(interaction, deps());
  assert.equal(decision.pass, false);
  assert.equal(decision.reason, "logs_hub_refused");
  const calls = recorder(interaction);
  await refuseGatedInteraction(interaction, decision.message);
  assert.deepEqual(calls, [["reply", { content: LOGS_HUB_REFUSAL, ephemeral: true, allowedMentions: { parse: [] } }]]);
});

test("scénario D : un serveur non autorisé est refusé proprement", async () => {
  const interaction = command("logs", "configurer", { guildId: OTHER });
  const decision = gateInteraction(interaction, deps());
  assert.equal(decision.reason, "guild_not_allowed");
  const calls = recorder(interaction);
  await refuseGatedInteraction(interaction, decision.message);
  assert.equal(calls[0][1].content, GUILD_NOT_ALLOWED_REFUSAL);
  assert.equal(calls[0][1].ephemeral, true);
});

test("scénario F : appels et pardons restent opérationnels dans le hub ; autres boutons refusés", () => {
  assert.equal(gateInteraction(component("moderation:appeal-review:accept:1"), deps()).pass, true);
  assert.equal(gateInteraction(component("trap:pardon:1"), deps()).pass, true);
  assert.equal(gateInteraction(component("cp:open"), deps()).pass, false);
  assert.equal(gateInteraction(component("cp:open", SOURCE), deps()).pass, true, "serveur source : inchangé");
});

test("serveur source et messages privés : tout passe au reste du dispatcher", () => {
  assert.equal(gateInteraction(command("antinuke", "activer", { guildId: SOURCE }), deps()).pass, true);
  assert.equal(gateInteraction({ guildId: null }, deps()).pass, true);
});

test("autocomplétion refusée : liste vide, jamais de reply", async () => {
  const interaction = { guildId: HUB, isAutocomplete: () => true };
  const calls = recorder(interaction);
  await refuseGatedInteraction(interaction, "x");
  assert.deepEqual(calls, [["respond", []]]);
});

test("refus sur une interaction déjà différée : édition (commande) ou suite privée (bouton)", async () => {
  const cmd = command("x", "y");
  const calls = recorder(cmd);
  cmd.deferred = true;
  await refuseGatedInteraction(cmd, "non");
  assert.equal(calls[0][0], "editReply");
  const btn = component("z");
  const calls2 = recorder(btn);
  btn.deferred = true;
  await refuseGatedInteraction(btn, "non");
  assert.equal(calls2[0][0], "followUp");
});

test("le dispatcher n'a plus de sortie silencieuse pour le serveur de logs", () => {
  const source = runtimeSource();
  assert.doesNotMatch(source, /isLogsHub\(interaction\.guildId\) && !interaction\.customId\?\.startsWith/);
  assert.match(source, /if \(!gate\.pass\) \{\n      (?:ctx\.)?record\(gate\.reason\);\n      await refuseGatedInteraction\(interaction, gate\.message\);\n      return;\n    \}/);
});
