import assert from "node:assert/strict";
import test from "node:test";
import { EXTRA_SLASH_COMMANDS, SLASH_COMMANDS } from "../src/lib/slash-commands.ts";
import {
  MONOBOT_SLASH_COMMANDS,
  MONOBOT_SLASH_ROUTES,
  legacyInteractionFacade,
  resolveMonobotSlashRoute,
} from "../src/lib/monobot-slash.ts";

const allCommands = [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS];

test("the monobot projection registers every command through at most 100 Discord roots", () => {
  assert.ok(MONOBOT_SLASH_COMMANDS.length <= 100);
  // Décision 174 : moderation, systeme et vocal dépassent 25 commandes et ont une racine « -2 ».
  assert.equal(MONOBOT_SLASH_COMMANDS.length, 33);
  for (const name of ["moderation-2", "systeme-2", "vocal-2"]) assert.ok(MONOBOT_SLASH_COMMANDS.some((root) => root.name === name), name);
  assert.equal(new Set(MONOBOT_SLASH_COMMANDS.map((command) => command.name)).size, MONOBOT_SLASH_COMMANDS.length);
  for (const root of MONOBOT_SLASH_COMMANDS) {
    assert.match(root.name, /^[a-z0-9_-]{1,32}$/);
    assert.ok((root.options?.length ?? 0) <= 25, `/${root.name} root option count`);
    const kinds = new Set((root.options ?? []).map((option) => option.type));
    assert.ok(!(kinds.has(1) && kinds.has(2)), `/${root.name} mixes subcommands and groups`);
    for (const group of root.options ?? []) {
      assert.match(group.name, /^[a-z0-9_-]{1,32}$/);
      assert.ok((group.options?.length ?? 0) <= 25, `/${root.name} ${group.name} option count`);
      for (const leaf of group.options ?? []) {
        assert.equal(leaf.type, 1, `/${root.name} ${group.name} contains a subcommand, not a nested group or argument`);
        assert.match(leaf.name, /^[a-z0-9_-]{1,32}$/);
      }
    }
  }
});

test("every active legacy command path has exactly one canonical monobot route", () => {
  const nonShared = allCommands.filter((command) => !["aide", "status"].includes(command.name));
  const canonicalNames = new Set([...MONOBOT_SLASH_ROUTES.values()]
    .map((route) => route.canonicalName)
    .filter((name) => !["aide", "status"].includes(name)));
  assert.deepEqual([...canonicalNames].sort(), nonShared.map((command) => command.name).sort());
  for (const route of MONOBOT_SLASH_ROUTES.values()) {
    if (!route.grouped) continue;
    assert.equal(route.owner !== null, true, `/${route.canonicalName} retains an owner`);
    assert.equal(allCommands.find((command) => command.name === route.canonicalName), route.command);
  }
});

test("grouped flat commands recover their canonical name and legacy option path", () => {
  const raw = {
    commandName: "economie-pnd",
    options: {
      getSubcommandGroup: () => "pay",
      getSubcommand: () => "run",
      getString(name) { assert.equal(this, raw.options); return name === "raison" ? "cadeau" : null; },
    },
    reply() { return this; },
  };
  const route = resolveMonobotSlashRoute(raw);
  assert.equal(route?.canonicalName, "pay");
  const facade = legacyInteractionFacade(raw, route);
  assert.equal(facade.commandName, "pay");
  assert.equal(facade.options.getSubcommandGroup(false), null);
  assert.equal(facade.options.getSubcommand(false), null);
  assert.equal(facade.options.getString("raison"), "cadeau");
  assert.equal(facade.reply(), raw, "Discord interaction methods stay bound to the original instance");
  assert.throws(() => facade.options.getSubcommand(), /n'a pas de sous-commande/);
});

test("grouped commands with legacy subcommands retain their original subcommand getter", () => {
  const raw = {
    commandName: "social-cartes",
    options: {
      getSubcommandGroup: () => "rep",
      getSubcommand: () => "donner",
      getUser: (name) => ({ id: name === "membre" ? "123" : "" }),
    },
  };
  const route = resolveMonobotSlashRoute(raw);
  assert.equal(route?.canonicalName, "rep");
  const facade = legacyInteractionFacade(raw, route);
  assert.equal(facade.commandName, "rep");
  assert.equal(facade.options.getSubcommandGroup(false), null);
  assert.equal(facade.options.getSubcommand(), "donner");
  assert.equal(facade.options.getUser("membre").id, "123");
});

test("mixed legacy roots get a Discord-valid synthetic group without changing their handler path", () => {
  const root = MONOBOT_SLASH_COMMANDS.find((command) => command.name === "automation");
  assert.ok(root);
  assert.ok(root.options?.every((option) => option.type === 2));
  const raw = {
    commandName: "automation",
    options: {
      getSubcommandGroup: (required = true) => required ? "commandes" : "commandes",
      getSubcommand: () => "status",
    },
  };
  const route = resolveMonobotSlashRoute(raw);
  assert.equal(route?.canonicalName, "automation");
  assert.equal(route?.syntheticGroupName, "commandes");
  const facade = legacyInteractionFacade(raw, route);
  assert.equal(facade.options.getSubcommandGroup(false), null);
  assert.equal(facade.options.getSubcommand(), "status");
  assert.equal(resolveMonobotSlashRoute({
    commandName: "automation",
    options: { getSubcommandGroup: () => "nonsense", getSubcommand: () => "status" },
  }), null);
});

test("unknown and malformed umbrella paths do not resolve to a legacy handler", () => {
  assert.equal(resolveMonobotSlashRoute({ commandName: "not-a-root", options: {} }), null);
  assert.equal(resolveMonobotSlashRoute({
    commandName: "economie-pnd",
    options: { getSubcommandGroup: () => "pay", getSubcommand: () => "not-a-route" },
  }), null);
});

test("décision 174 : une catégorie de plus de 25 commandes est répartie sans perte ni doublon", async () => {
  const { buildMonobotSlashCatalog } = await import("../src/lib/monobot-slash.ts");
  const many = Array.from({ length: 53 }, (_, i) => ({ name: `cmd${i}`, description: "d", usage: "/x", category: "Général", dmPermission: false, requiresBotProcess: true }));
  const { commands, routes } = buildMonobotSlashCatalog(many, []);
  assert.deepEqual(commands.map((root) => [root.name, root.options.length]), [["general", 25], ["general-2", 25], ["general-3", 3]]);
  assert.equal([...routes.values()].filter((route) => route.grouped).length, 53);
  assert.equal(routes.get("general-3\0cmd52\0run").canonicalName, "cmd52");
});
