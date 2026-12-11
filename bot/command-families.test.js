import test from "node:test";
import assert from "node:assert/strict";
import { applyCommandFamilies, familyInteractionFacade, familyLegacyName, familySlashPath, COMMAND_FAMILIES } from "./command-families.js";
import { slashifyText } from "./prefix-to-slash.js";

const def = (name, options = []) => ({ name, description: `desc ${name}`, category: "Vocal & DOG", options });
const member = { type: 6, name: "membre", description: "Membre", required: true };

test("registered catalogue: one root per family, in place of its first member; old roots retired", () => {
  const input = [def("aide"), def("dog", [{ ...member, required: false }]), def("dogall"), def("undog", [member]), def("wakeup"), def("menotte", [member]), def("menotteinfo", [member])];
  const { commands, retired } = applyCommandFamilies(input);
  assert.deepEqual(commands.map((c) => c.name), ["aide", "dog", "wakeup", "menotte"]);
  const dog = commands.find((c) => c.name === "dog");
  assert.deepEqual(dog.options.map((o) => o.name), ["add", "all", "remove"], "only members actually present");
  assert.deepEqual(dog.options[2].options, [member], "options kept as they were");
  assert.equal("options" in dog.options[1], false);
  assert.deepEqual(commands.find((c) => c.name === "menotte").options.map((o) => o.name), ["add", "info"]);
  assert.ok(["dogall", "undog", "undogall", "doginfo", "unmenotte", "menotteinfo"].every((n) => retired.includes(n)));
  assert.equal(retired.includes("dog") || retired.includes("menotte"), false, "the root itself is never retired");
  assert.deepEqual(applyCommandFamilies([def("aide")]), { commands: [def("aide")], retired: [] });
});

test("a member that already has subcommands is refused (Discord allows three levels)", () => {
  assert.throws(() => applyCommandFamilies([def("dog", [{ type: 1, name: "x", description: "x" }])]), /sous-commandes/);
});

test("family members are unique and paths are reversible", () => {
  const legacies = COMMAND_FAMILIES.flatMap((f) => f.members.map((m) => m.legacy));
  assert.equal(new Set(legacies).size, legacies.length);
  for (const family of COMMAND_FAMILIES) {
    for (const m of family.members) {
      assert.equal(familyLegacyName(family.root, m.sub), m.legacy);
      assert.equal(familySlashPath(m.legacy), `/${family.root} ${m.sub}`);
    }
  }
  assert.equal(familyLegacyName("dog", "nope"), null);
  assert.equal(familySlashPath("ban"), null);
});

function interaction(commandName, sub, extra = {}) {
  return {
    commandName, user: { id: "1" },
    isChatInputCommand: () => true, isAutocomplete: () => false,
    options: { getSubcommand: () => sub, getSubcommandGroup: () => null, getUser: () => ({ id: "42" }), getInteger: () => 5 },
    reply() { return this.commandName; },
    ...extra,
  };
}

test("handlers see the historical command: same name, no subcommand, same options", () => {
  const facade = familyInteractionFacade(interaction("dog", "all"));
  assert.equal(facade.commandName, "dogall");
  assert.equal(facade.options.getSubcommand(false), null);
  assert.equal(facade.options.getSubcommandGroup(false), null);
  assert.throws(() => facade.options.getSubcommand(true), /pas de sous-commande/);
  assert.deepEqual(facade.options.getUser("membre"), { id: "42" });
  assert.equal(facade.isChatInputCommand(), true);
  assert.equal(facade.familyPath, "/dog all");
  assert.equal(familyInteractionFacade(interaction("dog", "removeall")).commandName, "undogall", "SYS+ check stays keyed on undogall");
  assert.equal(familyInteractionFacade(interaction("menotte", "remove")).commandName, "unmenotte");
});

test("anything else passes through untouched", () => {
  const legacy = interaction("dog", null);
  assert.equal(familyInteractionFacade(legacy), legacy, "old /dog registration still works");
  const other = interaction("ban", null);
  assert.equal(familyInteractionFacade(other), other);
  const button = { commandName: "dog", isChatInputCommand: () => false, isAutocomplete: () => false };
  assert.equal(familyInteractionFacade(button), button);
  const unknown = interaction("dog", "explode");
  assert.equal(familyInteractionFacade(unknown), unknown);
});

test("help texts show the registered family path", () => {
  assert.equal(slashifyText("`=dogall`"), "`/dog all`");
  assert.equal(slashifyText("`=undog @membre`"), "`/dog remove @membre`");
  assert.equal(slashifyText("`=menotteinfo @membre`"), "`/menotte info @membre`");
  assert.equal(slashifyText("`=ban @membre`"), "`/ban @membre`");
});
