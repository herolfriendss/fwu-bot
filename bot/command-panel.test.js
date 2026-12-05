import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { PANEL_LAYOUTS, slashCommandNamesForProfile } from "./bot-runtime.js";
import { _resetCommandPanelSessions, actionEntries, actionsOf, buildPanelInteraction, handleCommandPanelInteraction, openCommandPanel, panelLayoutFor, parseTextValue, planSteps, visibleCategories } from "./command-panel.js";

const sharedCatalogue = new URL("../src/lib/slash-commands.ts", import.meta.url);
const { SLASH_COMMANDS, EXTRA_SLASH_COMMANDS = [] } = await import((existsSync(sharedCatalogue) ? sharedCatalogue : new URL("./slash-commands.ts", import.meta.url)).href);
const SLASH_COMMANDS_FOR_TEST = [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS];
const shared = ["aide", "status", "menu"];

test("bots réorganisés : chaque commande est dans une catégorie, les raccourcis en font partie", () => {
  assert.ok(PANEL_LAYOUTS.suckme && PANEL_LAYOUTS.guard && PANEL_LAYOUTS.fdpdlavoc && PANEL_LAYOUTS.fisc && PANEL_LAYOUTS.fwu && PANEL_LAYOUTS.social && PANEL_LAYOUTS.event);
  for (const [profile, layout] of Object.entries(PANEL_LAYOUTS)) {
    const owned = slashCommandNamesForProfile(profile).filter((name) => !shared.includes(name)).sort();
    const listed = layout.categories.flatMap((category) => category.commands);
    assert.deepEqual([...new Set(listed)].sort(), owned, `${profile} : commandes manquantes ou en trop`);
    for (const name of layout.shortcuts) assert.ok(owned.includes(name), `${profile} : raccourci /${name}`);
    // Bots à 1 ou 2 commandes (Invest +, AUTHORITY) : autant de raccourcis que de commandes.
    assert.ok(layout.shortcuts.length >= Math.min(3, owned.length) && layout.shortcuts.length <= 10, profile);
    assert.ok(layout.categories.length <= 25, profile);
    assert.equal(new Set(layout.categories.map((category) => category.id)).size, layout.categories.length, profile);
    for (const category of layout.categories) assert.ok(category.commands.length <= 25 && category.label.length <= 100, `${profile} ${category.id}`);
  }
});

test("chaque action du menu tient dans les limites Discord (25 options par liste, 5 champs par formulaire)", () => {
  for (const command of SLASH_COMMANDS_FOR_TEST) {
    const actions = actionsOf(command);
    assert.ok(actionEntries(command).length <= 25, `/${command.name} : trop d'entrées`);
    for (const group of new Set(actions.map((action) => action.group).filter(Boolean))) assert.ok(actionEntries(command, group).length <= 25, `/${command.name} ${group}`);
    for (const action of actions.length ? actions : [{ options: command.options ?? [] }]) {
      for (const step of planSteps(action.options)) {
        assert.ok(step.options.length <= 5, `/${command.name}`);
        if (step.kind === "select") assert.ok((step.options[0].choices?.length ?? 0) <= 25, `/${command.name} ${step.options[0].name}`);
      }
    }
  }
});

test("plus de 25 actions : un niveau groupe intermédiaire, chaque sous-commande reste atteignable", () => {
  const sysp = SLASH_COMMANDS_FOR_TEST.find((command) => command.name === "sysp");
  const top = actionEntries(sysp);
  const reached = new Set();
  for (const entry of top) {
    if (!entry.value.startsWith("group:")) { reached.add(entry.value); continue; }
    for (const leaf of actionEntries(sysp, entry.value.slice(6))) reached.add(leaf.value);
  }
  assert.deepEqual([...reached].sort(), actionsOf(sysp).map((action) => (action.group ? `${action.group}/${action.sub}` : action.sub)).sort());
});

test("étapes : sélecteurs pour membres/rôles/choix, formulaire groupé pour le texte", () => {
  const steps = planSteps([
    { type: 6, name: "membre", required: true },
    { type: 3, name: "raison" },
    { type: 4, name: "minutes" },
    { type: 3, name: "mode", choices: [{ name: "A", value: "a" }] },
    { type: 5, name: "public" },
  ]);
  assert.deepEqual(steps.map((step) => [step.kind, step.options.map((o) => o.name)]), [
    ["select", ["membre"]], ["text", ["raison", "minutes"]], ["select", ["mode"]], ["select", ["public"]],
  ]);
  assert.deepEqual(parseTextValue({ type: 4, name: "n", min_value: 1 }, "0"), { error: "« n » : au moins 1." });
  assert.deepEqual(parseTextValue({ type: 4, name: "n" }, "2,5"), { error: "« n » doit être un nombre entier." });
  assert.deepEqual(parseTextValue({ type: 10, name: "n" }, "2,5"), { value: 2.5 });
  assert.deepEqual(parseTextValue({ type: 3, name: "t", required: true }, "  "), { error: "« t » est obligatoire." });
  assert.deepEqual(parseTextValue({ type: 3, name: "t" }, ""), { value: undefined });
});

test("catégories visibles : seulement les commandes du bot que le membre peut voir", () => {
  const catalogue = [{ name: "a" }, { name: "b", staff: true }, { name: "c" }];
  const layout = { categories: [{ id: "x", commands: ["a", "b"] }, { id: "y", commands: ["c"] }, { id: "z", commands: ["b"] }] };
  const out = visibleCategories(layout, { catalogue, carried: new Set(["a", "b"]), canSee: (command) => !command.staff });
  assert.deepEqual(out.map((category) => [category.id, category.commands]), [["x", ["a"]]]);
  const fallback = panelLayoutFor(["p"], { layouts: {}, ownedBy: () => ["a", "c"], catalogue: [{ name: "a", category: "Jeux" }, { name: "c", category: "Jeux" }] });
  assert.deepEqual(fallback.categories.map((category) => [category.label, category.commands]), [["Jeux", ["a", "c"]]]);
});

function fakeInteraction(overrides = {}) {
  const calls = [];
  const interaction = {
    user: { id: "1" }, guildId: "g", guild: { members: { fetch: async (id) => ({ id, user: { id } }) }, roles: { cache: new Map() }, channels: { cache: new Map() } },
    member: { permissions: { has: () => true } }, deferred: false, replied: false, calls,
    reply: async (payload) => { calls.push(["reply", payload]); interaction.replied = true; },
    update: async (payload) => { calls.push(["update", payload]); },
    showModal: async (payload) => { calls.push(["modal", payload]); },
    followUp: async (payload) => { calls.push(["followUp", payload]); },
    ...overrides,
  };
  return interaction;
}

const definition = {
  name: "malus", description: "Malus",
  options: [{ type: 1, name: "perroquet", description: "Perroquet", options: [{ type: 6, name: "membre", description: "Cible", required: true }, { type: 4, name: "minutes", description: "Durée", required: false }] }],
};
const ctx = (overrides = {}) => ({ label: "SUCK ME", catalogue: [definition], carried: new Set(["malus"]), canSee: () => true, layout: { categories: [{ id: "m", label: "Malus", emoji: "😈", description: "d", commands: ["malus"] }] }, ...overrides });
const tokenOf = (payload) => payload.components[0].components[0].custom_id.split(":")[1];

test("parcours complet : catégorie → commande → action → membre → formulaire → exécution unique", async () => {
  _resetCommandPanelSessions();
  const open = fakeInteraction();
  await openCommandPanel(open, ctx());
  const home = open.calls[0][1];
  assert.equal(home.ephemeral, true);
  const token = tokenOf(home);
  const step = async (op, extra = {}, arg = "") => {
    const interaction = fakeInteraction({ customId: `cp:${token}:${op}${arg ? `:${arg}` : ""}`, ...extra });
    assert.equal(await handleCommandPanelInteraction(interaction, { dispatch: (fake) => dispatched.push(fake) }), true);
    return interaction;
  };
  const dispatched = [];
  await step("cat", { values: ["m"] });
  await step("cmd", { values: ["malus"] });
  const member = await step("sub", { values: ["perroquet"] });
  assert.equal(member.calls[0][1].components[0].components[0].type, 5, "sélecteur de membre");
  const modal = await step("opt", { values: ["42"] });
  assert.equal(modal.calls[0][0], "modal", "le formulaire s'ouvre directement après le sélecteur");
  const bad = await step("modal", { isModalSubmit: () => true, fields: { getTextInputValue: () => "abc" } });
  assert.match(bad.calls[0][1].embeds[0].description, /nombre entier/);
  await step("form");
  const summary = await step("modal", { isModalSubmit: () => true, fields: { getTextInputValue: () => "5" } });
  assert.match(summary.calls[0][1].embeds[0].description, /<@42>[\s\S]*5/);
  await step("run");
  assert.equal(dispatched.length, 1);
  const fake = dispatched[0];
  assert.equal(fake.commandName, "malus");
  assert.equal(fake.options.getSubcommand(), "perroquet");
  assert.equal(fake.options.getUser("membre", true).id, "42");
  assert.equal(fake.options.getMember("membre").id, "42");
  assert.equal(fake.options.getInteger("minutes"), 5);
  assert.equal(fake.isChatInputCommand(), true);
  const again = await step("run");
  assert.match(again.calls[0][1].content, /expiré/, "une session exécutée ne peut pas être rejouée");
  assert.equal(dispatched.length, 1);
});

test("le menu est lié à son auteur et au serveur ; la permission est revérifiée au clic", async () => {
  _resetCommandPanelSessions();
  const open = fakeInteraction();
  await openCommandPanel(open, ctx());
  const token = tokenOf(open.calls[0][1]);
  const intruder = fakeInteraction({ customId: `cp:${token}:cat`, values: ["m"], user: { id: "2" } });
  await handleCommandPanelInteraction(intruder, { dispatch: () => assert.fail("pas d'exécution") });
  assert.match(intruder.calls[0][1].content, /autre membre/);
  const otherGuild = fakeInteraction({ customId: `cp:${token}:cat`, values: ["m"], guildId: "h" });
  await handleCommandPanelInteraction(otherGuild, { dispatch: () => assert.fail("pas d'exécution") });
  assert.match(otherGuild.calls[0][1].content, /autre membre/);
  for (const [op, values] of [["cat", ["m"]], ["cmd", ["malus"]], ["sub", ["perroquet"]], ["opt", ["42"]]]) {
    await handleCommandPanelInteraction(fakeInteraction({ customId: `cp:${token}:${op}`, values }), { dispatch: () => {} });
  }
  await handleCommandPanelInteraction(fakeInteraction({ customId: `cp:${token}:modal`, isModalSubmit: () => true, fields: { getTextInputValue: () => "" } }), { dispatch: () => {} });
  const denied = fakeInteraction({ customId: `cp:${token}:run` });
  await handleCommandPanelInteraction(denied, { dispatch: () => assert.fail("refusé avant exécution"), canRun: () => false });
  assert.match(denied.calls[0][1].embeds[0].description, /permission/);
});

test("une commande hors catégorie visible ne peut pas être choisie en forgeant la valeur", async () => {
  _resetCommandPanelSessions();
  const open = fakeInteraction();
  await openCommandPanel(open, ctx({ canSee: () => false }));
  assert.match(open.calls[0][1].embeds[0].description, /Aucune commande/);
  const token = open.calls[0][1].components.length ? tokenOf(open.calls[0][1]) : null;
  assert.equal(token, null);
});

test("l'interaction simulée renvoie les réponses vers la vraie interaction", async () => {
  const real = fakeInteraction();
  const fake = buildPanelInteraction(real, { definition: { name: "rank" }, options: [], values: new Map(), sub: null, group: null });
  await fake.reply({ content: "ok" });
  await fake.reply({ content: "encore" });
  assert.deepEqual(real.calls.map(([kind]) => kind), ["reply", "followUp"]);
  assert.equal(fake.options.getString("absent"), null);
  assert.throws(() => fake.options.getString("absent", true), /manquante/);
});

test("les réponses signalent qu'une commande rangée dans /menu s'y trouve", async () => {
  const { menuifyPayload, menuifyText } = await import("./prefix-to-slash.js");
  const only = new Set(["dogall"]);
  assert.equal(menuifyText("Utilise `/dogall @x` ou `/dog @x`.", only), "Utilise `/dogall @x` (dans `/menu`) ou `/dog @x`.");
  assert.equal(menuifyText(menuifyText("`/dogall`", only), only), "`/dogall` (dans `/menu`)");
  const out = menuifyPayload({ content: "`/dogall`", embeds: [{ description: "`/dogall`", fields: [{ name: "a", value: "`/dogall`" }] }] }, only);
  assert.equal(out.embeds[0].fields[0].value, "`/dogall` (dans `/menu`)");
  assert.equal(out.content, "`/dogall` (dans `/menu`)");
});

test("recherche sans accents dans les commandes visibles, raccourcis et favoris depuis l'accueil", async () => {
  _resetCommandPanelSessions();
  const { searchActions } = await import("./command-panel.js");
  const recorded = [];
  const favs = new Set();
  const shortcuts = {
    list: () => ({ favorites: [...favs], recents: ["malus//perroquet", "absente//", "malus//inconnue"] }),
    record: (path) => recorded.push(path),
    toggle: (path) => (favs.has(path) ? (favs.delete(path), false) : (favs.add(path), true)),
    isFavorite: (path) => favs.has(path),
  };
  const open = fakeInteraction();
  await openCommandPanel(open, ctx({ shortcuts }));
  const home = open.calls[0][1];
  const quick = home.components[0].components[0];
  assert.equal(quick.custom_id.split(":")[2], "quick");
  assert.deepEqual(quick.options.map((option) => option.value), ["malus//perroquet"], "les raccourcis disparus ou cachés sont ignorés");
  const token = quick.custom_id.split(":")[1];
  const session = { categories: [{ commands: ["malus"] }], catalogue: [definition] };
  assert.deepEqual(searchActions(session, "PERROQUÉT").map((entry) => entry.path), ["malus//perroquet"]);
  assert.deepEqual(searchActions(session, "inexistant"), []);
  const go = async (op, extra = {}) => {
    const interaction = fakeInteraction({ customId: `cp:${token}:${op}`, ...extra });
    await handleCommandPanelInteraction(interaction, { dispatch: () => {} });
    return interaction;
  };
  assert.equal((await go("search")).calls[0][0], "modal");
  const results = await go("search-modal", { isModalSubmit: () => true, fields: { getTextInputValue: () => "perroquet" } });
  assert.equal(results.calls[0][1].components[0].components[0].options[0].value, "malus//perroquet");
  const picked = await go("quick", { values: ["malus//perroquet"] });
  assert.equal(picked.calls[0][1].components[0].components[0].type, 5, "le raccourci mène directement à l'action");
  await go("opt", { values: ["42"] });
  const summary = await go("modal", { isModalSubmit: () => true, fields: { getTextInputValue: () => "" } });
  assert.ok(summary.calls[0][1].components[0].components.some((entry) => entry.label === "Épingler"));
  const pinned = await go("fav");
  assert.ok(favs.has("malus//perroquet"));
  assert.ok(pinned.calls[0][1].components[0].components.some((entry) => entry.label === "Retirer des favoris"));
  await go("run");
  assert.deepEqual(recorded, ["malus//perroquet"]);
});
