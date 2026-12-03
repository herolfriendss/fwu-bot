import { test } from "node:test";
import assert from "node:assert/strict";
import { slashRegistrationBody, staffCommandsHidden } from "./bot-runtime.js";

const { SLASH_COMMANDS, EXTRA_SLASH_COMMANDS, STAFF_COMMAND_VISIBILITY, toDiscordCommand } = await import("../src/lib/slash-commands.ts");
const all = [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS];
const byName = (name) => all.find((command) => command.name === name);

test("chaque commande masquée existe et sa permission est un bitfield", () => {
  for (const [name, bits] of Object.entries(STAFF_COMMAND_VISIBILITY)) {
    assert.ok(byName(name), `/${name} absente du catalogue`);
    assert.match(bits, /^[1-9][0-9]*$/);
  }
});

test("les commandes de staff sont masquées, celles des membres et de l'OWNER restent visibles", () => {
  assert.equal(slashRegistrationBody(byName("warn"), toDiscordCommand, STAFF_COMMAND_VISIBILITY, {}).default_member_permissions, "1099511627776");
  assert.equal(slashRegistrationBody(byName("rank"), toDiscordCommand, STAFF_COMMAND_VISIBILITY, {}).default_member_permissions, "268435456");
  for (const name of ["aide", "pv", "balance", "guide", "pourquoi", "aide-perm", "maj", "quota", "pnd", "wet", "unwet", "dmall", "export-config", "ticket", "candidature", "authority"]) {
    assert.equal(slashRegistrationBody(byName(name), toDiscordCommand, STAFF_COMMAND_VISIBILITY, {}).default_member_permissions, undefined, `/${name}`);
  }
});

test("une permission déjà définie par la commande n'est jamais remplacée", () => {
  assert.equal(slashRegistrationBody(byName("purge"), toDiscordCommand, STAFF_COMMAND_VISIBILITY, {}).default_member_permissions, "8192");
  assert.equal(slashRegistrationBody(byName("purge"), toDiscordCommand, STAFF_COMMAND_VISIBILITY, { PND_HIDE_STAFF_COMMANDS: "false" }).default_member_permissions, "8192");
});

test("PND_HIDE_STAFF_COMMANDS=false remet explicitement la visibilité à tous", () => {
  assert.equal(staffCommandsHidden({}), true);
  assert.equal(staffCommandsHidden({ PND_HIDE_STAFF_COMMANDS: "false" }), false);
  assert.equal(slashRegistrationBody(byName("warn"), toDiscordCommand, STAFF_COMMAND_VISIBILITY, { PND_HIDE_STAFF_COMMANDS: "false" }).default_member_permissions, null);
});
