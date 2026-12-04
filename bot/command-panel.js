// Menu des bots (décision OWNER du 04/12) : /menu ouvre un panneau privé
// catégories → commande → sous-commande → options, puis un résumé « Exécuter ».
//
// Aucune logique métier ici : l'action choisie est remise au chemin normal des commandes
// slash (gel du staff, hiérarchie, permissions, couche de réponses, handlers) sous la forme
// d'une interaction simulée, exactement comme le pont des préfixes. Le panneau est lié à
// son auteur ; chaque exécution est revérifiée par le handler au moment du clic.
import { randomUUID } from "node:crypto";

const T = Object.freeze({ SUB: 1, GROUP: 2, STRING: 3, INTEGER: 4, BOOLEAN: 5, USER: 6, CHANNEL: 7, ROLE: 8, MENTIONABLE: 9, NUMBER: 10, ATTACHMENT: 11 });
const C = Object.freeze({ ROW: 1, BUTTON: 2, STRING_SELECT: 3, TEXT: 4, USER_SELECT: 5, ROLE_SELECT: 6, MENTIONABLE_SELECT: 7, CHANNEL_SELECT: 8 });
const BTN = Object.freeze({ PRIMARY: 1, SECONDARY: 2, SUCCESS: 3, DANGER: 4 });
const PREFIX = "cp:";
const TTL_MS = 15 * 60_000;
const SELECT_TYPES = new Set([T.USER, T.ROLE, T.CHANNEL, T.MENTIONABLE, T.BOOLEAN]);
const sessions = new Map();

const cut = (text, max) => { const value = String(text ?? ""); return value.length > max ? `${value.slice(0, max - 1)}…` : value; };
const id = (token, op, arg = "") => `${PREFIX}${token}:${op}${arg === "" ? "" : `:${arg}`}`;
const row = (...components) => ({ type: C.ROW, components });
const button = (custom_id, label, style = BTN.SECONDARY, emoji) => ({ type: C.BUTTON, custom_id, label: cut(label, 80), style, ...(emoji ? { emoji: { name: emoji } } : {}) });

function prune(now = Date.now()) {
  for (const [token, session] of sessions) if (session.expiresAt <= now) sessions.delete(token);
}

/** Sous-commandes d'une commande, aplaties en chemins « groupe sous » ou « sous ». */
export function actionsOf(definition) {
  const out = [];
  for (const option of definition?.options ?? []) {
    if (option.type === T.SUB) out.push({ group: null, sub: option.name, description: option.description, options: option.options ?? [] });
    if (option.type === T.GROUP) for (const sub of option.options ?? []) if (sub.type === T.SUB) out.push({ group: option.name, sub: sub.name, description: sub.description, options: sub.options ?? [] });
  }
  return out;
}

/** Une étape par option : sélecteur pour membre/rôle/salon/oui-non/choix, formulaire pour le texte. */
export function planSteps(options) {
  const steps = [];
  let batch = [];
  const flush = () => { if (batch.length) steps.push({ kind: "text", options: batch }); batch = []; };
  for (const option of options ?? []) {
    if (option.type === T.ATTACHMENT) { flush(); steps.push({ kind: "attachment", options: [option] }); continue; }
    if (SELECT_TYPES.has(option.type) || option.choices?.length) { flush(); steps.push({ kind: "select", options: [option] }); continue; }
    batch.push(option);
    if (batch.length === 5) flush(); // un formulaire Discord a au plus 5 champs
  }
  flush();
  return steps;
}

/** Lecture et validation d'un champ de formulaire. Retourne { value } ou { error }. */
export function parseTextValue(option, raw) {
  const text = String(raw ?? "").trim();
  if (!text) return option.required ? { error: `« ${option.name} » est obligatoire.` } : { value: undefined };
  if (option.type === T.INTEGER || option.type === T.NUMBER) {
    const number = Number(text.replace(",", "."));
    if (!Number.isFinite(number) || (option.type === T.INTEGER && !Number.isInteger(number))) return { error: `« ${option.name} » doit être un nombre${option.type === T.INTEGER ? " entier" : ""}.` };
    if (option.min_value !== undefined && number < option.min_value) return { error: `« ${option.name} » : au moins ${option.min_value}.` };
    if (option.max_value !== undefined && number > option.max_value) return { error: `« ${option.name} » : au plus ${option.max_value}.` };
    return { value: number };
  }
  if (option.min_length !== undefined && text.length < option.min_length) return { error: `« ${option.name} » : au moins ${option.min_length} caractères.` };
  if (option.max_length !== undefined && text.length > option.max_length) return { error: `« ${option.name} » : au plus ${option.max_length} caractères.` };
  return { value: text };
}

/** Catégories visibles : seulement les commandes de ce bot que le membre peut voir. */
export function visibleCategories(layout, { catalogue, carried, canSee }) {
  const byName = new Map(catalogue.map((command) => [command.name, command]));
  return (layout?.categories ?? [])
    .map((category) => ({ ...category, commands: category.commands.filter((name) => carried.has(name) && byName.has(name) && canSee(byName.get(name))) }))
    .filter((category) => category.commands.length);
}

/**
 * Disposition du menu pour un ensemble de bots : catégories des bots réorganisés
 * (PANEL_LAYOUTS), sinon regroupement par catégorie du catalogue (25 commandes au plus par page).
 */
export function panelLayoutFor(profiles, { layouts, ownedBy, catalogue }) {
  const categories = [];
  for (const profile of profiles) {
    if (layouts[profile]) { categories.push(...layouts[profile].categories.map((category) => ({ ...category, id: `${profile}-${category.id}` }))); continue; }
    const groups = new Map();
    for (const name of ownedBy(profile)) {
      const command = catalogue.find((entry) => entry.name === name);
      if (!command) continue;
      const key = command.category || "Autres";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(name);
    }
    for (const [label, names] of groups) {
      for (let start = 0; start < names.length; start += 25) {
        const page = start ? ` (${start / 25 + 1})` : "";
        categories.push({ id: `${profile}-${categories.length}`, label: `${label}${page}`, emoji: "📁", description: `Commandes « ${label} »`, commands: names.slice(start, start + 25) });
      }
    }
  }
  return { categories: categories.slice(0, 25) };
}

const pathOf = (session) => [session.definition?.name, session.group ?? "", session.sub ?? ""].join("/");
const pathText = (path) => `/${String(path).split("/").filter(Boolean).join(" ")}`;
const fold = (text) => String(text ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Chemins encore accessibles : commande d'une catégorie visible et action existante. */
function resolvePath(session, path) {
  const [command, group, sub] = String(path ?? "").split("/");
  if (!session.categories.some((category) => category.commands.includes(command))) return null;
  const definition = session.catalogue.find((entry) => entry.name === command);
  if (!definition) return null;
  const actions = actionsOf(definition);
  if (!actions.length) return group || sub ? null : { definition, action: null };
  const action = actions.find((entry) => (entry.group ?? "") === (group ?? "") && entry.sub === sub);
  return action ? { definition, action } : null;
}

/** Recherche dans les commandes visibles : nom, groupe, action et descriptions (sans accents). */
export function searchActions(session, query, limit = 25) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const byName = new Map(session.catalogue.map((command) => [command.name, command]));
  const out = [];
  for (const name of new Set(session.categories.flatMap((category) => category.commands))) {
    const definition = byName.get(name);
    const actions = actionsOf(definition);
    const entries = actions.length
      ? actions.map((action) => ({ path: `${name}/${action.group ?? ""}/${action.sub}`, text: `${name} ${action.group ?? ""} ${action.sub} ${action.description ?? ""} ${definition.description ?? ""}`, description: action.description }))
      : [{ path: `${name}//`, text: `${name} ${definition.description ?? ""}`, description: definition.description }];
    for (const entry of entries) {
      const haystack = fold(entry.text);
      if (words.every((word) => haystack.includes(word))) out.push({ path: entry.path, description: entry.description, exact: fold(entry.path).startsWith(words[0]) });
    }
  }
  return out.sort((a, b) => Number(b.exact) - Number(a.exact)).slice(0, limit);
}

function quickOptions(session) {
  const list = session.shortcuts?.list?.() ?? { favorites: [], recents: [] };
  return [
    ...list.favorites.map((path) => ({ path, emoji: "⭐" })),
    ...list.recents.map((path) => ({ path, emoji: "🕘" })),
  ].filter((entry) => resolvePath(session, entry.path)).slice(0, 25)
    .map((entry) => ({ label: cut(pathText(entry.path), 100), value: entry.path, emoji: { name: entry.emoji } }));
}

function homeView(session) {
  const categories = session.categories;
  const quick = categories.length ? quickOptions(session) : [];
  return {
    embeds: [{
      title: `📋 Menu — ${session.label}`,
      description: categories.length
        ? `${categories.map((category) => `${category.emoji} **${category.label}** — ${category.description}`).join("\n")}\n\nChoisis une catégorie ci-dessous.`
        : "Aucune commande de ce bot ne t'est accessible.",
    }],
    components: categories.length ? [
      ...(quick.length ? [row({ type: C.STRING_SELECT, custom_id: id(session.token, "quick"), placeholder: "⭐ Favoris et 🕘 récents", options: quick })] : []),
      row({ type: C.STRING_SELECT, custom_id: id(session.token, "cat"), placeholder: "Choisis une catégorie", options: categories.slice(0, 25).map((category) => ({ label: cut(category.label, 100), value: category.id, description: cut(category.description, 100), emoji: { name: category.emoji } })) }),
      row(button(id(session.token, "search"), "Rechercher", BTN.PRIMARY, "🔍"), button(id(session.token, "cancel"), "Fermer", BTN.SECONDARY)),
    ] : [],
  };
}

function categoryView(session) {
  const category = session.categories.find((entry) => entry.id === session.category);
  const byName = new Map(session.catalogue.map((command) => [command.name, command]));
  return {
    embeds: [{ title: `${category.emoji} ${category.label}`, description: category.commands.map((name) => `**/${name}** — ${cut(byName.get(name)?.description, 90)}`).join("\n") }],
    components: [
      row({ type: C.STRING_SELECT, custom_id: id(session.token, "cmd"), placeholder: "Choisis une commande", options: category.commands.slice(0, 25).map((name) => ({ label: `/${name}`, value: name, description: cut(byName.get(name)?.description, 100) })) }),
      row(button(id(session.token, "home"), "Retour", BTN.SECONDARY, "↩️"), button(id(session.token, "cancel"), "Fermer", BTN.SECONDARY)),
    ],
  };
}

/** Entrées du choix d'action : directes si ≤ 25, sinon un niveau « groupe » intermédiaire. */
export function actionEntries(definition, groupFilter = null) {
  const actions = actionsOf(definition);
  const entry = (action) => ({ label: action.group ? `${action.group} ${action.sub}` : action.sub, value: action.group ? `${action.group}/${action.sub}` : action.sub, description: action.description });
  if (groupFilter) return actions.filter((action) => action.group === groupFilter).map(entry);
  if (actions.length <= 25) return actions.map(entry);
  const out = [];
  for (const option of definition?.options ?? []) {
    if (option.type === T.SUB) out.push(entry({ group: null, sub: option.name, description: option.description }));
    if (option.type === T.GROUP) out.push({ label: `${option.name} ▸`, value: `group:${option.name}`, description: option.description });
  }
  return out;
}

function subView(session) {
  const entries = actionEntries(session.definition, session.groupFilter);
  const back = session.groupFilter ? id(session.token, "sub-back") : id(session.token, "cat-back");
  return {
    embeds: [{ title: `/${[session.definition.name, session.groupFilter].filter(Boolean).join(" ")}`, description: cut(session.definition.description, 300) }],
    components: [
      row({ type: C.STRING_SELECT, custom_id: id(session.token, "sub"), placeholder: "Choisis une action", options: entries.slice(0, 25).map((entry) => ({ label: cut(entry.label, 100), value: entry.value, description: cut(entry.description, 100) })) }),
      row(button(back, "Retour", BTN.SECONDARY, "↩️"), button(id(session.token, "cancel"), "Fermer", BTN.SECONDARY)),
    ],
  };
}

function pathLabel(session) {
  return `/${[session.definition.name, session.group, session.sub].filter(Boolean).join(" ")}`;
}

function describeValue(option, value) {
  if (value === undefined) return "—";
  if (option.type === T.USER || option.type === T.MENTIONABLE) return `<@${value}>`;
  if (option.type === T.ROLE) return `<@&${value}>`;
  if (option.type === T.CHANNEL) return `<#${value}>`;
  if (option.type === T.BOOLEAN) return value ? "oui" : "non";
  const choice = option.choices?.find((entry) => String(entry.value) === String(value));
  return cut(choice ? choice.name : value, 200);
}

function selectView(session, step, notice = "") {
  const option = step.options[0];
  const token = session.token;
  const base = { custom_id: id(token, "opt"), placeholder: cut(`${option.name} — ${option.description ?? ""}`, 150) };
  let control;
  if (option.type === T.USER) control = { type: C.USER_SELECT, ...base };
  else if (option.type === T.ROLE) control = { type: C.ROLE_SELECT, ...base };
  else if (option.type === T.MENTIONABLE) control = { type: C.MENTIONABLE_SELECT, ...base };
  else if (option.type === T.CHANNEL) control = { type: C.CHANNEL_SELECT, ...base, ...(option.channel_types ? { channel_types: option.channel_types } : {}) };
  const buttons = [];
  if (option.type === T.BOOLEAN) buttons.push(button(id(token, "bool", "1"), "Oui", BTN.SUCCESS), button(id(token, "bool", "0"), "Non", BTN.DANGER));
  else if (!control) control = { type: C.STRING_SELECT, ...base, options: option.choices.slice(0, 25).map((choice) => ({ label: cut(choice.name, 100), value: String(choice.value) })) };
  if (!option.required) buttons.push(button(id(token, "skip"), "Passer", BTN.SECONDARY));
  buttons.push(button(id(token, "cancel"), "Annuler", BTN.SECONDARY));
  return {
    embeds: [{ title: pathLabel(session), description: `${notice ? `⚠️ ${notice}\n\n` : ""}**${option.name}**${option.required ? "" : " (facultatif)"} — ${cut(option.description, 200)}` }],
    components: [...(control ? [row(control)] : []), row(...buttons)],
  };
}

function textPromptView(session, step, notice = "") {
  return {
    embeds: [{ title: pathLabel(session), description: `${notice ? `⚠️ ${notice}\n\n` : ""}À remplir : ${step.options.map((option) => `**${option.name}**${option.required ? "" : " (facultatif)"}`).join(", ")}.` }],
    components: [row(button(id(session.token, "form"), "Remplir le formulaire", BTN.PRIMARY, "📝"), button(id(session.token, "cancel"), "Annuler", BTN.SECONDARY))],
  };
}

function modalFor(session, step) {
  return {
    custom_id: id(session.token, "modal"),
    title: cut(pathLabel(session), 45),
    components: step.options.map((option) => row({
      type: C.TEXT,
      custom_id: option.name,
      label: cut(`${option.name}${option.required ? "" : " (facultatif)"}`, 45),
      style: option.type === T.STRING && (option.max_length ?? 4000) > 100 ? 2 : 1,
      required: Boolean(option.required),
      placeholder: cut(option.description, 100),
      ...(option.type === T.STRING && option.max_length ? { max_length: Math.min(option.max_length, 4000) } : {}),
    })),
  };
}

function searchModal(session) {
  return {
    custom_id: id(session.token, "search-modal"),
    title: "Rechercher une commande",
    components: [row({ type: C.TEXT, custom_id: "q", label: "Mots-clés (ex. ban, rôle, musique)", style: 1, required: true, max_length: 60 })],
  };
}

function resultsView(session, query, results) {
  return {
    embeds: [{ title: `🔍 « ${cut(query, 60)} »`, description: results.length ? `${results.length} résultat${results.length > 1 ? "s" : ""} : choisis l'action.` : "Aucune commande accessible ne correspond. Essaie un autre mot." }],
    components: [
      ...(results.length ? [row({ type: C.STRING_SELECT, custom_id: id(session.token, "quick"), placeholder: "Choisis une action", options: results.map((entry) => ({ label: cut(pathText(entry.path), 100), value: entry.path, description: cut(entry.description, 100) })) })] : []),
      row(button(id(session.token, "search"), "Autre recherche", BTN.PRIMARY, "🔍"), button(id(session.token, "home"), "Retour", BTN.SECONDARY, "↩️")),
    ],
  };
}

function summaryView(session) {
  const lines = session.options.map((option) => `**${option.name}** : ${describeValue(option, session.values.get(option.name))}`);
  return {
    embeds: [{ title: `✅ ${pathLabel(session)}`, description: `${lines.length ? lines.join("\n") : "Aucune option."}\n\nVérifie puis clique sur **Exécuter**.` }],
    components: [row(
      button(id(session.token, "run"), "Exécuter", BTN.SUCCESS, "▶️"),
      ...(session.shortcuts ? [button(id(session.token, "fav"), session.shortcuts.isFavorite(pathOf(session)) ? "Retirer des favoris" : "Épingler", BTN.SECONDARY, "⭐")] : []),
      button(id(session.token, "cancel"), "Annuler", BTN.SECONDARY),
    )],
  };
}

function startAction(session, action) {
  session.group = action?.group ?? null;
  session.sub = action?.sub ?? null;
  session.options = action ? action.options : (session.definition.options ?? []);
  session.steps = planSteps(session.options);
  session.stepIndex = 0;
  session.values = new Map();
}

/** Étape suivante : formulaire ouvert directement quand Discord le permet, sinon un bouton. */
async function advance(interaction, session, notice = "") {
  const step = session.steps[session.stepIndex];
  if (!step) return interaction.update(summaryView(session));
  if (step.kind === "attachment") {
    const option = step.options[0];
    if (!option.required) { session.stepIndex++; return advance(interaction, session, notice); }
    sessions.delete(session.token);
    return interaction.update({ embeds: [{ title: pathLabel(session), description: `📎 Cette action demande un fichier : envoie-le avec le préfixe du bot (\`${session.prefix ?? ""}${session.definition.name} …\` et le fichier joint).` }], components: [] });
  }
  if (step.kind === "select") return interaction.update(selectView(session, step, notice));
  if (!notice && !interaction.isModalSubmit?.()) return interaction.showModal(modalFor(session, step));
  return interaction.update(textPromptView(session, step, notice));
}

/**
 * Ouvre le menu. `ctx` : { label, layout, catalogue, carried (Set des commandes de ce bot),
 * canSee(definition) }. Réponse privée, liée à l'auteur.
 */
export async function openCommandPanel(interaction, ctx) {
  prune();
  const token = randomUUID().slice(0, 12);
  const session = {
    token, userId: interaction.user.id, guildId: interaction.guildId, label: ctx.label, prefix: ctx.prefix ?? null,
    catalogue: ctx.catalogue, categories: visibleCategories(ctx.layout, ctx), shortcuts: ctx.shortcuts ?? null, expiresAt: Date.now() + TTL_MS, done: false,
  };
  sessions.set(token, session);
  return interaction.reply({ ...homeView(session), ephemeral: true, allowedMentions: { parse: [] } });
}

/**
 * Ouvre le menu directement sur une action, avec des options déjà remplies (menus clic
 * droit). La commande doit être visible du membre ; la suite (options restantes, résumé,
 * Exécuter) est celle du menu. Réponse privée.
 */
export async function openPanelAt(interaction, ctx, { command, group = null, sub = null, preset = {} }) {
  prune();
  const token = randomUUID().slice(0, 12);
  const session = {
    token, userId: interaction.user.id, guildId: interaction.guildId, label: ctx.label, prefix: ctx.prefix ?? null,
    catalogue: ctx.catalogue, categories: visibleCategories(ctx.layout, ctx), shortcuts: ctx.shortcuts ?? null, expiresAt: Date.now() + TTL_MS, done: false,
  };
  const target = resolvePath(session, `${command}/${group ?? ""}/${sub ?? ""}`);
  if (!target) return interaction.reply({ content: "⛔ Cette action ne t'est pas accessible.", ephemeral: true, allowedMentions: { parse: [] } });
  session.definition = target.definition;
  session.groupFilter = null;
  startAction(session, target.action);
  for (const [name, value] of Object.entries(preset)) if (value !== null && value !== undefined) session.values.set(name, value);
  session.steps = planSteps(session.options.filter((option) => !session.values.has(option.name) && !(option.type === T.ATTACHMENT && !option.required)));
  sessions.set(token, session);
  const step = session.steps[0];
  const view = !step ? summaryView(session) : step.kind === "select" ? selectView(session, step) : textPromptView(session, step);
  return interaction.reply({ ...view, ephemeral: true, allowedMentions: { parse: [] } });
}

/** Construit l'interaction slash simulée remise au chemin normal (même forme que le pont des préfixes). */
export function buildPanelInteraction(real, session, { members = new Map() } = {}) {
  const guild = real.guild;
  const values = session.values;
  const missing = (name) => { throw Object.assign(new Error(`Option manquante : ${name}`), { code: "PANEL_MISSING" }); };
  const get = (read) => (name, required = false) => { const value = read(name); if ((value === null || value === undefined) && required) missing(name); return value ?? null; };
  const raw = (name) => values.get(name);
  const userOf = (userId) => members.get(userId)?.user ?? real.client?.users?.cache?.get?.(userId) ?? { id: userId, bot: false, toString: () => `<@${userId}>` };
  const leaf = session.options.filter((option) => values.get(option.name) !== undefined).map((option) => ({ name: option.name, type: option.type, value: values.get(option.name) }));
  const data = session.sub
    ? [session.group ? { name: session.group, type: T.GROUP, options: [{ name: session.sub, type: T.SUB, options: leaf }] } : { name: session.sub, type: T.SUB, options: leaf }]
    : leaf;
  const fake = {
    __commandPanel: true,
    id: randomUUID(),
    type: 2,
    commandType: 1,
    commandName: session.definition.name,
    user: real.user,
    member: real.member,
    guild,
    guildId: real.guildId,
    channel: real.channel,
    channelId: real.channelId,
    client: real.client,
    locale: real.locale ?? "fr",
    createdTimestamp: Date.now(),
    get deferred() { return Boolean(real.deferred); },
    get replied() { return Boolean(real.replied); },
    ephemeral: false,
    options: {
      data,
      getSubcommand: (required = true) => session.sub ?? (required ? missing("sous-commande") : null),
      getSubcommandGroup: () => session.group ?? null,
      getString: get((name) => (raw(name) === undefined ? null : String(raw(name)))),
      getInteger: get((name) => (raw(name) === undefined ? null : Number(raw(name)))),
      getNumber: get((name) => (raw(name) === undefined ? null : Number(raw(name)))),
      getBoolean: get((name) => (raw(name) === undefined ? null : Boolean(raw(name)))),
      getUser: get((name) => (raw(name) === undefined ? null : userOf(raw(name)))),
      getMember: get((name) => (raw(name) === undefined ? null : members.get(raw(name)) ?? guild?.members?.cache?.get?.(raw(name)) ?? null)),
      getRole: get((name) => (raw(name) === undefined ? null : guild?.roles?.cache?.get?.(raw(name)) ?? null)),
      getChannel: get((name) => (raw(name) === undefined ? null : guild?.channels?.cache?.get?.(raw(name)) ?? null)),
      getMentionable: get((name) => (raw(name) === undefined ? null : guild?.roles?.cache?.get?.(raw(name)) ?? members.get(raw(name)) ?? userOf(raw(name)))),
      getAttachment: () => null,
      getFocused: () => "",
    },
    inGuild: () => Boolean(guild),
    inCachedGuild: () => Boolean(guild),
    isRepliable: () => true,
    isCommand: () => true,
    isChatInputCommand: () => true,
    isAutocomplete: () => false,
    isButton: () => false,
    isStringSelectMenu: () => false,
    isAnySelectMenu: () => false,
    isUserSelectMenu: () => false,
    isRoleSelectMenu: () => false,
    isChannelSelectMenu: () => false,
    isMessageComponent: () => false,
    isModalSubmit: () => false,
    isContextMenuCommand: () => false,
    reply: (payload) => (real.deferred || real.replied ? real.followUp(payload) : real.reply(payload)),
    deferReply: (options) => (real.deferred || real.replied ? Promise.resolve(null) : real.deferReply(options)),
    editReply: (payload) => (real.deferred || real.replied ? real.editReply(payload) : real.reply(payload)),
    followUp: (payload) => real.followUp(payload),
    fetchReply: () => real.fetchReply(),
    deleteReply: () => real.deleteReply(),
    showModal: (modal) => real.showModal(modal),
    awaitModalSubmit: (options) => real.awaitModalSubmit(options),
  };
  return fake;
}

/**
 * Boutons, sélecteurs et formulaires du menu. `dispatch(fake)` = chemin interactionCreate.
 * Retourne true si l'interaction appartenait au menu.
 */
export async function handleCommandPanelInteraction(interaction, { dispatch, canRun = () => true }) {
  const customId = String(interaction?.customId ?? "");
  if (!customId.startsWith(PREFIX)) return false;
  prune();
  const [, token, op, arg] = customId.split(":");
  const session = sessions.get(token);
  if (!session) {
    await interaction.reply({ content: "⌛ Ce menu a expiré : relance `/menu`.", ephemeral: true }).catch(() => {});
    return true;
  }
  if (interaction.user?.id !== session.userId || (interaction.guildId ?? null) !== (session.guildId ?? null)) {
    await interaction.reply({ content: "⛔ Ce menu appartient à un autre membre : ouvre le tien avec `/menu`.", ephemeral: true }).catch(() => {});
    return true;
  }
  session.expiresAt = Date.now() + TTL_MS;
  const value = interaction.values?.[0];
  try {
    switch (op) {
      case "cancel":
        sessions.delete(token);
        return void await interaction.update({ embeds: [{ description: "Menu fermé." }], components: [] }), true;
      case "home":
        return void await interaction.update(homeView(session)), true;
      case "cat":
      case "cat-back":
        if (op === "cat") session.category = value;
        if (!session.categories.some((category) => category.id === session.category)) return void await interaction.update(homeView(session)), true;
        return void await interaction.update(categoryView(session)), true;
      case "cmd": {
        const category = session.categories.find((entry) => entry.id === session.category);
        if (!category?.commands.includes(value)) return void await interaction.update(homeView(session)), true;
        session.definition = session.catalogue.find((command) => command.name === value);
        session.groupFilter = null;
        if (actionsOf(session.definition).length) return void await interaction.update(subView(session)), true;
        startAction(session, null);
        return void await advance(interaction, session), true;
      }
      case "quick": {
        const target = resolvePath(session, value);
        if (!target) return void await interaction.update(homeView(session)), true;
        session.definition = target.definition;
        session.groupFilter = null;
        startAction(session, target.action);
        return void await advance(interaction, session), true;
      }
      case "search":
        return void await interaction.showModal(searchModal(session)), true;
      case "search-modal": {
        const query = String(interaction.fields?.getTextInputValue?.("q") ?? "").slice(0, 60);
        return void await interaction.update(resultsView(session, query, searchActions(session, query))), true;
      }
      case "fav": {
        if (!session.shortcuts || !session.definition) return void await interaction.update(homeView(session)), true;
        let notice = null;
        try { session.shortcuts.toggle(pathOf(session)); } catch (error) { notice = error.message; }
        const view = summaryView(session);
        if (notice) view.embeds[0].description = `⚠️ ${notice}\n\n${view.embeds[0].description}`;
        return void await interaction.update(view), true;
      }
      case "sub-back":
        session.groupFilter = null;
        return void await interaction.update(subView(session)), true;
      case "sub": {
        if (String(value ?? "").startsWith("group:")) {
          const group = String(value).slice(6);
          if (!actionsOf(session.definition).some((entry) => entry.group === group)) return void await interaction.update(subView(session)), true;
          session.groupFilter = group;
          return void await interaction.update(subView(session)), true;
        }
        const [first, second] = String(value ?? "").split("/");
        const action = actionsOf(session.definition).find((entry) => (second ? entry.group === first && entry.sub === second : !entry.group && entry.sub === first));
        if (!action) return void await interaction.update(subView(session)), true;
        startAction(session, action);
        return void await advance(interaction, session), true;
      }
      case "opt":
      case "bool":
      case "skip": {
        const step = session.steps?.[session.stepIndex];
        if (step?.kind !== "select") return void await advance(interaction, session), true;
        const option = step.options[0];
        if (op === "opt") session.values.set(option.name, option.type === T.INTEGER || option.type === T.NUMBER ? Number(value) : value);
        if (op === "bool") session.values.set(option.name, arg === "1");
        if (op === "skip" && option.required) return void await advance(interaction, session, `« ${option.name} » est obligatoire.`), true;
        session.stepIndex++;
        return void await advance(interaction, session), true;
      }
      case "form": {
        const step = session.steps?.[session.stepIndex];
        if (step?.kind !== "text") return void await advance(interaction, session), true;
        return void await interaction.showModal(modalFor(session, step)), true;
      }
      case "modal": {
        const step = session.steps?.[session.stepIndex];
        if (step?.kind !== "text") return void await advance(interaction, session), true;
        for (const option of step.options) {
          const parsed = parseTextValue(option, interaction.fields?.getTextInputValue?.(option.name));
          if (parsed.error) return void await advance(interaction, session, parsed.error), true;
          if (parsed.value === undefined) session.values.delete(option.name);
          else session.values.set(option.name, parsed.value);
        }
        session.stepIndex++;
        return void await advance(interaction, session), true;
      }
      case "run": {
        if (session.done) return void await interaction.reply({ content: "Cette action a déjà été exécutée : relance `/menu` pour en faire une autre.", ephemeral: true }), true;
        if (session.stepIndex < (session.steps?.length ?? 0)) return void await advance(interaction, session), true;
        session.done = true;
        sessions.delete(token);
        // Les commandes rangées dans le menu ne sont plus déclarées à Discord : leurs
        // permissions par défaut sont donc revérifiées ici, avec le membre du clic.
        if (!canRun(session.definition, interaction.member)) {
          await interaction.update({ embeds: [{ description: "⛔ Tu n'as pas la permission d'utiliser cette commande." }], components: [] });
          return true;
        }
        try { session.shortcuts?.record?.(pathOf(session)); } catch { /* les récents ne bloquent jamais l'action */ }
        const members = new Map();
        for (const option of session.options) {
          if (option.type !== T.USER && option.type !== T.MENTIONABLE) continue;
          const target = session.values.get(option.name);
          if (!target) continue;
          const member = await interaction.guild?.members?.fetch?.(target).catch(() => null);
          if (member) members.set(target, member);
        }
        await dispatch(buildPanelInteraction(interaction, session, { members }));
        // Le panneau ne garde que le rappel de l'action lancée (la réponse de la commande arrive à part).
        await interaction.webhook?.editMessage?.(interaction.message?.id, { embeds: [{ description: `▶️ ${pathLabel(session)} lancée. Relance \`/menu\` pour une autre action.` }], components: [] }).catch(() => {});
        return true;
      }
      default:
        return void await interaction.update(homeView(session)), true;
    }
  } catch {
    const failure = { content: "❌ Le menu n'a pas pu continuer : relance `/menu`.", ephemeral: true };
    await (interaction.deferred || interaction.replied ? interaction.followUp(failure) : interaction.reply(failure)).catch(() => {});
    return true;
  }
}

export function _resetCommandPanelSessions() {
  sessions.clear();
}
