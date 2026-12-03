import test from "node:test";
import assert from "node:assert/strict";
import { hasRequiredPermissions, isMonobotEnabled, monobotRegistrationPlan, routeMonobotInteraction } from "./monobot-runtime.js";

const { MONOBOT_SLASH_COMMANDS, MONOBOT_SLASH_ROUTES, resolveMonobotSlashRoute, legacyInteractionFacade } = await import("../src/lib/monobot-slash.ts");
const { SLASH_COMMANDS, EXTRA_SLASH_COMMANDS } = await import("../src/lib/slash-commands.ts");

const deps = { routes: MONOBOT_SLASH_ROUTES, rootNames: new Set(MONOBOT_SLASH_COMMANDS.map((c) => c.name)), resolve: resolveMonobotSlashRoute, facade: legacyInteractionFacade };
const fake = (commandName, group, sub, permissions = "0") => ({
  commandName,
  memberPermissions: { bitfield: BigInt(permissions) },
  options: { getSubcommandGroup: () => group, getSubcommand: () => sub, getString: () => "x" },
});

test("monobot mode is explicit and limited to the fwu profile", () => {
  assert.equal(isMonobotEnabled({}), false);
  assert.equal(isMonobotEnabled({ FWU_MONOBOT: "1" }), true);
  assert.equal(isMonobotEnabled({ FWU_MONOBOT: "1" }, "guard"), false);
});

test("registration publishes the projection and retires only first-party legacy roots", () => {
  const legacy = [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS];
  const plan = monobotRegistrationPlan({ monobotCommands: MONOBOT_SLASH_COMMANDS, legacyCommands: legacy, retired: ["mute"] });
  assert.ok(plan.register.length > 0 && plan.register.length <= 100);
  assert.deepEqual(plan.skipped, []);
  const kept = new Set(plan.register.map((c) => c.name));
  assert.ok(plan.retire.every((name) => !kept.has(name)));
  assert.ok(plan.retire.includes("mute"));
  assert.ok(!plan.retire.includes("ma-commande-perso"));
  const over = monobotRegistrationPlan({ monobotCommands: Array.from({ length: 101 }, (_, i) => ({ name: `c${i}` })), legacyCommands: legacy });
  assert.equal(over.register.length, 0);
  assert.equal(over.retire.length, 0);
});

test("permission bitfields: exact match or Administrator", () => {
  assert.equal(hasRequiredPermissions(null, 0n), true);
  assert.equal(hasRequiredPermissions("32", "0"), false);
  assert.equal(hasRequiredPermissions("32", "32"), true);
  assert.equal(hasRequiredPermissions("32", "8"), true);
  assert.equal(hasRequiredPermissions("bad", "8"), false);
});

test("every grouped route is presented with its legacy command name, and keeps native permissions", () => {
  let checked = 0;
  for (const route of MONOBOT_SLASH_ROUTES.values()) {
    if (!route.grouped) continue;
    const required = route.command.defaultMemberPermissions;
    const denied = routeMonobotInteraction(fake(route.registeredName, route.groupName, route.leafName, "0"), deps);
    if (required) assert.ok(denied.refusal, `${route.canonicalName} doit exiger ${required}`);
    const allowed = routeMonobotInteraction(fake(route.registeredName, route.groupName, route.leafName, required ?? "0"), deps);
    assert.equal(allowed.refusal, null);
    assert.equal(allowed.interaction.commandName, route.canonicalName);
    assert.equal(allowed.interaction.options.getSubcommandGroup(false), null);
    assert.equal(allowed.interaction.options.getString("a"), "x");
    if (!route.hasLegacySubcommands) assert.equal(allowed.interaction.options.getSubcommand(false), null);
    checked += 1;
  }
  assert.ok(checked > 50);
});

test("unknown monobot paths fail closed; legacy names pass through untouched", () => {
  const root = MONOBOT_SLASH_COMMANDS.find((c) => c.options?.some((o) => o.type === 2 && o.options?.some((s) => s.name === "run")));
  const unknown = routeMonobotInteraction(fake(root.name, "inexistante", "run"), deps);
  assert.ok(unknown.refusal);
  const legacy = fake("une-commande-legacy", null, null);
  assert.equal(routeMonobotInteraction(legacy, deps).interaction, legacy);
});

test("help shows the registered monobot path for grouped commands", async () => {
  const { monobotSlashPaths } = await import("./monobot-runtime.js");
  const { commandsByBot } = await import("./features/help-panel.js");
  const paths = monobotSlashPaths(MONOBOT_SLASH_ROUTES);
  const grouped = [...MONOBOT_SLASH_ROUTES.values()].find((r) => r.grouped && !r.hasLegacySubcommands);
  assert.equal(paths.get(grouped.canonicalName), `/${grouped.registeredName} ${grouped.canonicalName} run`);
  const byBot = commandsByBot([grouped.command], () => "fwu", { slashPathOf: (n) => paths.get(n) ?? null });
  assert.equal(byBot.fwu[0].slashPath, paths.get(grouped.canonicalName));
});

test("prefix commands: one process owns every domain prefix in monobot, never crosses domains", async () => {
  const { prefixCommandDomain } = await import("./monobot-runtime.js");
  assert.equal(prefixCommandDomain({ monobot: false, profile: "fwu", prefixedOwner: "guard" }), null);
  assert.equal(prefixCommandDomain({ monobot: false, profile: "guard", prefixedOwner: "guard" }), "guard");
  assert.equal(prefixCommandDomain({ monobot: true, profile: "fwu", prefixedOwner: "guard" }), "guard");
  assert.equal(prefixCommandDomain({ monobot: true, profile: "fwu", prefixedOwner: null }), null);
});
