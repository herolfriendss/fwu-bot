import test from "node:test";
import assert from "node:assert/strict";
import { HELP_PAGE_SIZE, HELP_TUTORIALS, PUBLIC_HELP_PREFIX, botPageEmbed, commandsByBot, handleHelpComponent, helpAudienceAllows, helpPayload, memberHelpContext, helpViewFromInteraction, overviewEmbed, permissionsEmbed, publicHelpPayload, tutorialPayload } from "./help-panel.js";

const profiles = {
  fwu: { id: "fwu", label: "FWU PRIME", summary: "Centre général" },
  guard: { id: "guard", label: "GUARD", summary: "Sécurité" },
};
const prefixes = { fwu: "p", guard: "g" };
const catalog = [
  { name: "aide", description: "Aide" },
  { name: "tempmute", description: "Rend muet" },
  { name: "ban", description: "Bannit", defaultMemberPermissions: "4" },
  { name: "profil", description: "Affiche ton profil" },
  { name: "niveau", description: "Affiche ton niveau" },
  ...Array.from({ length: 25 }, (_, i) => ({ name: `g${String(i).padStart(2, "0")}`, description: "x".repeat(120) })),
];
const owners = (name) => (name === "aide" ? null : ["tempmute", "profil", "niveau"].includes(name) ? "fwu" : "guard");
const commands = commandsByBot(catalog, owners);
const ctx = { profiles, prefixes, commands };

test("commandes rangées par bot, aide partagée exclue, quota et permission repérés", () => {
  assert.deepEqual(commands.fwu.map((c) => c.name), ["niveau", "profil", "tempmute"]);
  assert.equal(commands.fwu.find((command) => command.name === "tempmute")?.quota, true);
  assert.equal(commands.guard.find((c) => c.name === "ban").permission, "Bannir");
  assert.equal(commands.guard.find((c) => c.name === "ban").requiresDiscordPermission, true);
  assert.equal(commands.guard.length, 26);
});

test("pages : préfixe du bot, 20 par page, descriptions coupées, sous les limites Discord", () => {
  const first = botPageEmbed({ ...ctx, botId: "guard", page: 0 });
  assert.equal(first.pages, 2);
  assert.match(first.embed.description, /`gban` ⏳🔒 Bannit/);
  assert.equal(first.embed.description.split("\n").length, HELP_PAGE_SIZE);
  assert.ok(first.embed.description.length < 4096);
  assert.match(botPageEmbed({ ...ctx, botId: "fwu" }).embed.description, /`\/tempmute` ⏳ Rend muet/);
  assert.equal(botPageEmbed({ ...ctx, botId: "guard", page: 99 }).page, 1, "page bornée");
});

test("vue d'ensemble et permissions : préfixes, paliers, tempmute expliqué", () => {
  const overview = overviewEmbed(ctx);
  assert.match(overview.fields[1].name, /GUARD · préfixe `g`/);
  const perms = permissionsEmbed({ prefixes: { suckme: "s" } });
  assert.match(perms.description, /Modérateur test.*tempmute 2\/30 min/);
  assert.match(perms.description, /ban ⛔/);
  assert.match(perms.description, /`spourquoi commande`/);
  assert.doesNotMatch(perms.description, /FWU/);
});

test("menu et boutons : la vue suit le composant, boutons seulement s'il y a plusieurs pages", () => {
  assert.deepEqual(helpViewFromInteraction({ customId: "aide:menu", values: ["permissions"] }), { section: "permissions", page: 0 });
  assert.deepEqual(helpViewFromInteraction({ customId: "aide:guard:1" }), { section: "guard", page: 1 });
  assert.equal(helpViewFromInteraction({ customId: "autre" }), null);
  assert.equal(helpPayload({ section: "guard" }, ctx).components.length, 2);
  assert.equal(helpPayload({ section: "fwu" }, ctx).components.length, 1);
  assert.equal(helpPayload({ section: "accueil" }, ctx).embeds[0].title, "📖 Aide · toutes les commandes");
});


test("panneau public : ne montre que les commandes de découverte et utilise des composants isolés", () => {
  const payload = publicHelpPayload(ctx);
  assert.match(payload.embeds[0].title, /Aide/);
  assert.equal(payload.components[0].components[0].data.custom_id, `${PUBLIC_HELP_PREFIX}menu`);
  const publicOptions = payload.components[0].components[0].toJSON().options.map((option) => option.value);
  assert.ok(publicOptions.includes("fwu"));
  assert.ok(!publicOptions.includes("guard"), "un bot sans commande de découverte n'est pas exposé");
  assert.ok(!publicOptions.includes("permissions"), "le panneau public ne liste pas les permissions du staff");
  const publicTutorials = tutorialPayload({ tutorialId: null, page: -1, userId: "123456789012345678" }, { ...ctx, publicMode: true }, PUBLIC_HELP_PREFIX);
  const tutorialOptions = publicTutorials.components[1].components[0].toJSON().options.map((option) => option.value);
  assert.deepEqual(tutorialOptions.sort(), ["start", "support", "troubleshoot"]);
  const parsed = helpViewFromInteraction({ customId: `${PUBLIC_HELP_PREFIX}menu`, values: ["guard"] });
  assert.deepEqual(parsed, { section: "guard", page: 0, public: true });
  assert.equal(helpViewFromInteraction({ customId: "aide:menu", values: ["guard"] }).public, undefined);
});


test("panneau public : masque les profils internes et les commandes soumises à une permission sensible, y compris après un clic", async () => {
  const sensitiveCtx = {
    ...ctx,
    profiles: {
      ...profiles,
      fwu: { ...profiles.fwu, summary: "OWNER · SYS+ · permissions staff" },
      guard: { ...profiles.guard, summary: "Outils internes du staff" },
    },
    commands: {
      ...commands,
      fwu: [...commands.fwu, { name: "ui", description: "Outils internes", permission: null, requiresDiscordPermission: true, quota: false }],
    },
  };

  const published = publicHelpPayload(sensitiveCtx);
  const publishedText = JSON.stringify(published);
  assert.doesNotMatch(publishedText, /OWNER|SYS\+|staff|Gérer le serveur|🔒/i);
  const publishedOptions = published.components[0].components[0].toJSON().options.map((option) => option.value);
  assert.deepEqual(publishedOptions, ["accueil", "fwu", "tutorials"]);

  const calls = [];
  const interaction = {
    customId: `${PUBLIC_HELP_PREFIX}menu`,
    values: ["accueil"],
    user: { id: "123456789012345678" },
    reply: async (payload) => calls.push(payload),
    update: async () => assert.fail("le panneau public ne doit jamais être modifié par un membre"),
  };
  assert.equal(await handleHelpComponent(interaction, sensitiveCtx), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].ephemeral, true);
  const followUpText = JSON.stringify(calls[0]);
  assert.doesNotMatch(followUpText, /OWNER|SYS\+|staff|Gérer le serveur|🔒/i);
  const followUpOptions = calls[0].components[0].components[0].toJSON().options.map((option) => option.value);
  assert.deepEqual(followUpOptions, ["accueil", "fwu", "tutorials"]);

  const pageCalls = [];
  const pageInteraction = {
    customId: `${PUBLIC_HELP_PREFIX}fwu:0`,
    user: { id: "123456789012345678" },
    reply: async (payload) => pageCalls.push(payload),
    update: async () => assert.fail("une page ouverte depuis le panneau public doit rester privée"),
  };
  assert.equal(await handleHelpComponent(pageInteraction, sensitiveCtx), true);
  assert.equal(pageCalls.length, 1);
  assert.equal(pageCalls[0].ephemeral, true);
  const pageText = JSON.stringify(pageCalls[0]);
  assert.doesNotMatch(pageText, /OWNER|SYS\+|staff|Gérer le serveur|🔒/i);
  assert.doesNotMatch(pageCalls[0].embeds[0].description, /Outils internes|ui/i);
});

test("un clic sur le panneau public ouvre une aide privée et ne modifie pas le message commun", async () => {
  const calls = [];
  const interaction = {
    customId: `${PUBLIC_HELP_PREFIX}fwu:0`,
    user: { id: "123456789012345678" },
    reply: async (payload) => calls.push(payload),
    update: async () => assert.fail("le panneau public ne doit pas être modifié par un membre"),
  };
  assert.equal(await handleHelpComponent(interaction, ctx), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].ephemeral, true);
  assert.match(calls[0].embeds[0].description, /profil|niveau/);
  assert.doesNotMatch(calls[0].embeds[0].description, /\`ban\`/);
});

test("tutoriels interactifs : choix, étapes, retour, recommencer et quitter", () => {
  assert.equal(Object.keys(HELP_TUTORIALS).length, 4);
  assert.ok(Object.values(HELP_TUTORIALS).every((tutorial) => tutorial.steps.length >= 3));
  assert.equal(HELP_TUTORIALS.troubleshoot.steps.length, 5);
  assert.match(HELP_TUTORIALS.troubleshoot.steps[3].content, /panneau de tickets existant/);
  const intro = tutorialPayload({ tutorialId: "permissions", page: -1, userId: "123456789012345678" }, ctx);
  assert.match(intro.embeds[0].title, /Comprendre les permissions/);
  assert.equal(intro.components.length, 3);
  const introButtons = intro.components[2].components.map((button) => button.data.custom_id);
  assert.ok(introButtons.some((id) => id.endsWith(":start:0")));
  assert.ok(introButtons.some((id) => id.endsWith(":quit:0")));

  const first = tutorialPayload({ tutorialId: "permissions", page: 0, userId: "123456789012345678" }, ctx);
  const firstButtons = first.components[2].components;
  assert.deepEqual(firstButtons.map((button) => button.data.label), ["Retour", "Suivant", "Recommencer", "Quitter"]);
  assert.equal(firstButtons[0].data.disabled, true);
  assert.equal(firstButtons[1].data.disabled, false);
  assert.ok(firstButtons.every((button) => button.data.custom_id.includes("123456789012345678")));

  const lastPage = HELP_TUTORIALS.permissions.steps.length - 1;
  const last = tutorialPayload({ tutorialId: "permissions", page: lastPage, userId: "123456789012345678" }, ctx);
  assert.equal(last.components[2].components[1].data.disabled, true);
  assert.equal(helpPayload({ section: "tutorials" }, ctx).embeds[0].title, "🧭 Tutoriels interactifs");
});

test("tutoriel : les boutons sont liés à l'utilisateur et pilotent la navigation", async () => {
  const parsed = helpViewFromInteraction({ customId: "aide:tutorial:123456789012345678:permissions:start:0" });
  assert.deepEqual(parsed, { section: "tutorials", ownerId: "123456789012345678", tutorialId: "permissions", action: "start", page: 0 });
  const calls = [];
  const allowed = {
    customId: "aide:tutorial:123456789012345678:permissions:next:1",
    user: { id: "123456789012345678" },
    update: async (payload) => calls.push(payload),
    reply: async () => assert.fail("authorized tutorial owner should update"),
  };
  assert.equal(await handleHelpComponent(allowed, ctx), true);
  assert.match(calls[0].embeds[0].title, /étape 2/);

  let refused = false;
  const denied = {
    ...allowed,
    user: { id: "999999999999999999" },
    update: async () => assert.fail("another user must not control this tutorial"),
    reply: async (payload) => { refused = /autre session/.test(payload.content); },
  };
  assert.equal(await handleHelpComponent(denied, ctx), true);
  assert.equal(refused, true);
});

test("=help : seulement les commandes du public du membre (description, jamais un nom de rôle)", () => {
  const member = {};
  const sys = { sysPlus: true };
  const owner = { owner: true };
  assert.equal(helpAudienceAllows("OWNER : met à jour les bots", member), false);
  assert.equal(helpAudienceAllows("OWNER : met à jour les bots", sys), false);
  assert.equal(helpAudienceAllows("OWNER : met à jour les bots", owner), true);
  assert.equal(helpAudienceAllows("OWNER et SYS+ : blackliste", member), false);
  assert.equal(helpAudienceAllows("OWNER et SYS+ : blackliste", sys), true);
  assert.equal(helpAudienceAllows("SYS+ : panneau", { adminPlus: true }), false);
  assert.equal(helpAudienceAllows("Admins : réglages", { admin: true }), true);
  assert.equal(helpAudienceAllows("Admins : réglages", member), false);
  assert.equal(helpAudienceAllows("Staff : main courante", { staff: true }), true);
  assert.equal(helpAudienceAllows("Staff : main courante", member), false);
  assert.equal(helpAudienceAllows("Propriétaire : DM à tous", { guildOwner: true }), true);
  assert.equal(helpAudienceAllows("Affiche ton profil", member), true);

  const ctx = { profiles, prefixes, commands: { guard: [{ name: "ban", description: "Bannit" }, { name: "wet", description: "OWNER : registre" }] } };
  const filtered = memberHelpContext(ctx, (name, command) => helpAudienceAllows(command.description, member));
  assert.deepEqual(filtered.commands.guard.map((c) => c.name), ["ban"]);
  assert.equal(ctx.commands.guard.length, 2, "le contexte partagé n'est pas modifié");
  const page = botPageEmbed({ ...filtered, botId: "guard" });
  assert.match(page.embed.footer.text, /que tu peux utiliser/);
});

test("centre d'aide (T6) : le panneau public propose « Poser une question » sur une ligne à part", async () => {
  const { HELP_ASK_BUTTON_ID } = await import("../help-assistant.js");
  const ctx = { profiles: { fwu: { label: "Bot principal" } }, prefixes: { fwu: "*" }, commands: { fwu: [] } };
  const payload = publicHelpPayload(ctx);
  const last = payload.components.at(-1).toJSON();
  assert.equal(last.components[0].custom_id, HELP_ASK_BUTTON_ID);
  assert.ok(payload.components.length <= 5, "limite Discord de 5 lignes");
});

test("centre d'aide (T6) : lecture seule = @everyone sans écriture ni fil, le bot garde l'envoi", async () => {
  const { lockHelpChannel } = await import("./help-panel.js");
  const edits = [];
  const channel = { permissionOverwrites: { edit: async (target, perms, opts) => edits.push([target, perms, opts]) } };
  const everyone = { id: "1" };
  await lockHelpChannel(channel, { roles: { everyone } }, "99");
  assert.equal(edits[0][0], everyone);
  assert.equal(edits[0][1].SendMessages, false);
  assert.equal(edits[0][1].CreatePublicThreads, false);
  assert.equal("ViewChannel" in edits[0][1], false, "la lecture n'est pas touchée");
  assert.deepEqual(edits[1].slice(0, 2), ["99", { ViewChannel: true, SendMessages: true, EmbedLinks: true }]);
});
