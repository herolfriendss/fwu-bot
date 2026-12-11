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
  const keys = COMMAND_FAMILIES.flatMap((f) => f.members.map((m) => `${m.legacy}:${m.legacySub ?? ""}`));
  assert.equal(new Set(keys).size, keys.length);
  for (const family of COMMAND_FAMILIES) {
    const paths = family.members.map((m) => `${m.group ?? ""}/${m.sub}`);
    assert.equal(new Set(paths).size, paths.length, `/${family.root} : chemins uniques`);
    for (const m of family.members) {
      assert.equal(familyLegacyName(family.root, m.sub, m.group), m.legacy);
      assert.equal(familySlashPath(m.legacy, m.legacySub), `/${family.root}${m.group ? ` ${m.group}` : ""} ${m.sub}`);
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

test("décision 173 : vraies définitions du catalogue, sous-commandes et groupes repris sans perte", async () => {
  const { SLASH_COMMANDS, EXTRA_SLASH_COMMANDS } = await import("../src/lib/slash-commands.ts");
  const catalog = [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS];
  const pick = (...names) => names.map((name) => catalog.find((c) => c.name === name));
  const suck = applyCommandFamilies(pick("rank", "unrank", "roleadd", "removerole", "rolelist", "rolehistory", "rankall", "roletemp", "rankacces", "tipeu", "untipeu"));
  const role = suck.commands.find((c) => c.name === "role");
  assert.deepEqual(role.options.map((o) => `${o.type}:${o.name}`), ["1:add", "1:remove", "1:list", "1:history", "1:all", "2:temp", "2:access"]);
  assert.deepEqual(role.options.find((o) => o.name === "temp").options.map((o) => o.name), ["add", "remove", "list"]);
  assert.deepEqual(role.options.find((o) => o.name === "temp").options[0].options.map((o) => o.name), ["membre", "role", "duree"], "options de /roletemp donner gardées");
  // Décision 178 : /rank et /unrank restent des commandes à part (rangs) ; /role add = rôles décoratifs.
  assert.deepEqual(suck.commands.map((c) => c.name).sort(), ["rank", "role", "tipeu", "unrank"]);
  for (const name of ["roleadd", "removerole", "rolelist", "rankall", "roletemp", "rankacces", "untipeu"]) assert.ok(suck.retired.includes(name), name);
  assert.equal(suck.retired.includes("rank") || suck.retired.includes("unrank"), false);

  const guard = applyCommandFamilies(pick("bl", "unbl", "blacklist", "wet", "unwet"));
  assert.deepEqual(guard.commands.find((c) => c.name === "bl").options.map((o) => o.name), ["add", "remove", "list", "check"]);
  assert.deepEqual(guard.commands.find((c) => c.name === "wet").options.map((o) => o.name), ["add", "remove", "check", "link", "list", "roles"]);
  assert.ok(guard.retired.includes("blacklist") && guard.retired.includes("unbl") && guard.retired.includes("unwet"));
  assert.equal(guard.retired.includes("wet") || guard.retired.includes("bl"), false);

  const voc = applyCommandFamilies(pick("access", "unaccess", "accessall", "accesliste", "accesreset", "pv", "unpv"));
  assert.deepEqual(voc.commands.find((c) => c.name === "access").options.map((o) => o.name), ["add", "remove", "all", "list", "reset"]);
  assert.ok(voc.commands.some((c) => c.name === "pv") && voc.commands.some((c) => c.name === "unpv"), "/pv et /unpv restent des raccourcis");
});

test("décision 173 : une sous-commande non reprise bloque l'enregistrement au lieu de disparaître", () => {
  const blacklist = def("blacklist", [{ type: 1, name: "remove", description: "r" }, { type: 1, name: "list", description: "l" }, { type: 1, name: "check", description: "c" }, { type: 1, name: "purge", description: "p" }]);
  assert.throws(() => applyCommandFamilies([def("bl"), def("unbl"), blacklist]), /purge ne serait plus accessible/);
});

test("décision 173 : la façade présente /role temp add comme /roletemp donner, /bl list comme /blacklist list", () => {
  const groupInteraction = (commandName, group, sub) => ({
    commandName, isChatInputCommand: () => true, isAutocomplete: () => false,
    options: { getSubcommand: () => sub, getSubcommandGroup: () => group, getRole: () => ({ id: "9" }) },
  });
  const temp = familyInteractionFacade(groupInteraction("role", "temp", "add"));
  assert.equal(temp.commandName, "roletemp");
  assert.equal(temp.options.getSubcommand(true), "donner");
  assert.equal(temp.options.getSubcommandGroup(false), null);
  assert.deepEqual(temp.options.getRole("role"), { id: "9" });
  assert.equal(temp.familyPath, "/role temp add");
  const add = familyInteractionFacade(groupInteraction("role", null, "add"));
  assert.equal(add.commandName, "roleadd");
  assert.equal(add.options.getSubcommand(false), null);
  const list = familyInteractionFacade(groupInteraction("bl", null, "list"));
  assert.equal(list.commandName, "blacklist");
  assert.equal(list.options.getSubcommand(false), "list");
  assert.equal(familyInteractionFacade(groupInteraction("access", null, "reset")).commandName, "accesreset");
  assert.equal(familyInteractionFacade(groupInteraction("warn", null, "list")).commandName, "warnings");
  assert.equal(familyInteractionFacade(groupInteraction("warn", null, "remove")).commandName, "unwarn");
});

test("décision 173 : aide et textes affichent les nouveaux chemins", async () => {
  const { familyHelpPath } = await import("./command-families.js");
  assert.equal(familyHelpPath("roletemp"), "/role temp");
  assert.equal(familyHelpPath("rankacces"), "/role access");
  assert.equal(familyHelpPath("unbl"), "/bl remove");
  assert.equal(familyHelpPath("blacklist"), "/bl");
  assert.equal(familyHelpPath("ban"), null);
  assert.equal(slashifyText("`=blacklist list`"), "`/bl list`");
  assert.equal(slashifyText("`=untipeu @x`"), "`/tipeu remove @x`");
});

test("décision 176 : les mentions `/ancienne-commande` des réponses affichent le chemin enregistré", () => {
  assert.equal(slashifyText("Relance `/rankall` puis `/unaccess @x`."), "Relance `/role all` puis `/access remove @x`.");
  assert.equal(slashifyText("`/tempmute membre sanction`"), "`/sanction add membre sanction`");
  assert.equal(slashifyText("`/roletemp donner`"), "`/role temp add`");
  assert.equal(slashifyText("`/sanction-type modifier`"), "`/sanction type edit`");
  assert.equal(slashifyText("`/warn list` et `/role temp add`"), "`/warn list` et `/role temp add`", "chemins déjà nouveaux inchangés");
  assert.equal(slashifyText("`/ban membre` et `/pv`"), "`/ban membre` et `/pv`", "hors familles : inchangé");
  assert.equal(slashifyText("https://exemple/tempmute"), "https://exemple/tempmute", "seulement entre accents graves");
});
