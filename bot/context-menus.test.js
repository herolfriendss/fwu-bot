import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { CONTEXT_MENUS, CONTEXT_USER, contextMenuBody, contextMenuByName, contextMenusFor, contextMenuValue } from "./context-menus.js";
import { slashCommandNamesForProfile, BOT_PROFILE_IDS } from "./bot-runtime.js";
import { _resetCommandPanelSessions, actionsOf, handleCommandPanelInteraction, openPanelAt } from "./command-panel.js";

const sharedCatalogue = new URL("../src/lib/slash-commands.ts", import.meta.url);
const { SLASH_COMMANDS, EXTRA_SLASH_COMMANDS = [] } = await import((existsSync(sharedCatalogue) ? sharedCatalogue : new URL("./slash-commands.ts", import.meta.url)).href);
const catalogue = [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS];

test("chaque menu clic droit vise une vraie action de son bot, avec la bonne option", () => {
  for (const menu of CONTEXT_MENUS) {
    assert.ok(slashCommandNamesForProfile(menu.profile).includes(menu.command), `${menu.name} : /${menu.command} porté par ${menu.profile}`);
    const definition = catalogue.find((entry) => entry.name === menu.command);
    const actions = actionsOf(definition);
    const options = menu.sub ? actions.find((action) => action.sub === menu.sub && (action.group ?? null) === (menu.group ?? null))?.options : definition.options;
    const option = options?.find((entry) => entry.name === menu.option);
    assert.ok(option, `${menu.name} : option ${menu.option}`);
    assert.equal(option.type, menu.type === CONTEXT_USER ? 6 : 3, `${menu.name} : type d'option`);
    assert.ok(menu.name.length >= 1 && menu.name.length <= 32, menu.name);
  }
});

test("limite Discord : au plus 5 menus membre et 5 menus message par application, sans doublon", () => {
  for (const profile of BOT_PROFILE_IDS) {
    const menus = contextMenusFor(profile);
    // GUARD porte déjà « Signaler au staff » (menu message).
    const extraMessage = profile === "guard" ? 1 : 0;
    assert.ok(menus.filter((menu) => menu.type === 2).length <= 5, profile);
    assert.ok(menus.filter((menu) => menu.type === 3).length + extraMessage <= 5, profile);
    assert.equal(new Set(menus.map((menu) => `${menu.type}:${menu.name}`)).size, menus.length, profile);
  }
  assert.equal(contextMenuByName("Bannir", 2, "fwu"), null, "un bot ne répond pas aux menus d'un autre");
  assert.equal(contextMenuByName("Bannir", 2, "guard").command, "ban");
  assert.deepEqual(contextMenuBody(CONTEXT_MENUS[0], "4"), { name: "Casier", type: 2, dm_permission: false, default_member_permissions: "4" });
});

test("valeur pré-remplie : membre visé ou lien du message", () => {
  const user = CONTEXT_MENUS.find((menu) => menu.name === "Avertir");
  const message = CONTEXT_MENUS.find((menu) => menu.name === "Citer");
  assert.equal(contextMenuValue(user, { targetUser: { id: "42" } }), "42");
  assert.equal(contextMenuValue(message, { guildId: "1", channelId: "2", targetMessage: { id: "3", channelId: "2" } }), "https://discord.com/channels/1/2/3");
});

test("clic droit « Bannir » : cible remplie, raison demandée, puis résumé et Exécuter", async () => {
  _resetCommandPanelSessions();
  const ban = catalogue.find((entry) => entry.name === "ban");
  const calls = [];
  const base = { user: { id: "1" }, guildId: "g", guild: { members: { fetch: async (id) => ({ id, user: { id } }) }, roles: { cache: new Map() }, channels: { cache: new Map() } }, member: { permissions: { has: () => true } } };
  const ctx = { label: "GUARD", catalogue, carried: new Set(["ban"]), canSee: () => true, layout: { categories: [{ id: "s", label: "S", emoji: "🔨", description: "d", commands: ["ban"] }] } };
  await openPanelAt({ ...base, reply: async (payload) => calls.push(payload) }, ctx, { command: "ban", preset: { membre: "42" } });
  const view = calls[0];
  assert.equal(view.ephemeral, true);
  assert.match(view.embeds[0].description, /raison/);
  const token = view.components[0].components[0].custom_id.split(":")[1];
  const fields = { raison: "spam", preuve: "" };
  const updates = [];
  await handleCommandPanelInteraction({ ...base, customId: `cp:${token}:modal`, isModalSubmit: () => true, fields: { getTextInputValue: (name) => fields[name] ?? "" }, update: async (payload) => updates.push(payload) }, { dispatch: () => {} });
  assert.match(updates[0].embeds[0].description, /<@42>[\s\S]*spam/);
  const dispatched = [];
  await handleCommandPanelInteraction({ ...base, customId: `cp:${token}:run`, update: async () => {}, reply: async () => {} }, { dispatch: (fake) => dispatched.push(fake) });
  assert.equal(dispatched[0].commandName, "ban");
  assert.equal(dispatched[0].options.getUser("membre", true).id, "42");
  assert.equal(dispatched[0].options.getString("raison"), "spam");
  assert.ok(ban);
});

test("clic droit sur une commande cachée au membre : refusé", async () => {
  _resetCommandPanelSessions();
  const calls = [];
  const ctx = { label: "GUARD", catalogue, carried: new Set(["ban"]), canSee: () => false, layout: { categories: [{ id: "s", label: "S", emoji: "🔨", description: "d", commands: ["ban"] }] } };
  await openPanelAt({ user: { id: "1" }, guildId: "g", reply: async (payload) => calls.push(payload) }, ctx, { command: "ban", preset: { membre: "42" } });
  assert.match(calls[0].content, /pas accessible/);
});
