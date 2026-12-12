// =help / /aide personnalisé (décision OWNER du 05/12) : une fiche par membre.
// En tête : nom, rôle, accès (OWNER, SYS+…), palier ; puis ses quotas ; puis, bot par bot
// et catégorie par catégorie, uniquement les commandes qu'il peut utiliser.
// Pages bornées aux limites Discord (25 champs, 1 024 caractères par champ, 6 000 par message).
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";

export const PERSONAL_HELP_PREFIX = "phelp:";
const MAX_FIELDS = 22;
const MAX_PAGE_CHARS = 5000;
const FIELD_MAX = 1024;
const COLOR = 0x5865f2;

/** Forme à taper : /nom si la commande est enregistrée, sinon le préfixe du bot, sinon /menu. */
export function invocationOf(name, { registered, prefix }) {
  if (registered) return `/${name}`;
  if (prefix) return `${prefix}${name}`;
  return `${name}`;
}

/** Découpe une liste de commandes en champs de 1 024 caractères au plus. */
function commandFields(title, invocations) {
  const fields = [];
  let current = [];
  let size = 0;
  for (const text of invocations) {
    const piece = `\`${text}\``;
    if (current.length && size + piece.length + 1 > FIELD_MAX) {
      fields.push({ name: fields.length ? `${title} (suite)` : title, value: current.join(" ") });
      current = [];
      size = 0;
    }
    current.push(piece);
    size += piece.length + 1;
  }
  if (current.length) fields.push({ name: fields.length ? `${title} (suite)` : title, value: current.join(" ") });
  return fields;
}

/**
 * Pur. identity : { name, avatarUrl, roleText, accessText, tierText, quotaText }.
 * sections : [{ label, emoji, categories: [{ label, emoji, commands: [invocation] }] }].
 */
export function personalHelpPages(identity, sections) {
  const header = [
    { name: "🎭 Rôle", value: String(identity.roleText || "Membre").slice(0, FIELD_MAX) },
    { name: "🔑 Accès", value: `${identity.accessText || "Membre"}\n${identity.tierText || "Aucun palier de modération"}`.slice(0, FIELD_MAX) },
    { name: "🎚️ Quotas", value: String(identity.quotaText || "Aucune commande à quota.").slice(0, FIELD_MAX) },
  ];
  const commandFieldsList = [];
  for (const section of sections) {
    for (const category of section.categories) {
      if (!category.commands.length) continue;
      commandFieldsList.push(...commandFields(`${section.emoji ?? "🤖"} ${section.label} · ${category.emoji ? `${category.emoji} ` : ""}${category.label}`.slice(0, 250), category.commands));
    }
  }
  const pages = [];
  let fields = [...header];
  let chars = header.reduce((sum, field) => sum + field.name.length + field.value.length, 0);
  for (const field of commandFieldsList) {
    const cost = field.name.length + field.value.length;
    if (fields.length >= MAX_FIELDS || chars + cost > MAX_PAGE_CHARS) {
      pages.push(fields);
      fields = [];
      chars = 0;
    }
    fields.push(field);
    chars += cost;
  }
  if (fields.length) pages.push(fields);
  if (!commandFieldsList.length) pages[0].push({ name: "📋 Commandes", value: "Aucune commande réservée : les commandes publiques restent disponibles dans `/menu`." });
  return pages.map((pageFields, index) => ({
    author: { name: String(identity.name || "Membre").slice(0, 256), ...(identity.avatarUrl ? { icon_url: identity.avatarUrl } : {}) },
    title: index === 0 ? "📖 Ton aide personnelle" : `📖 Ton aide personnelle · suite`,
    color: COLOR,
    ...(index === 0 && identity.avatarUrl ? { thumbnail: { url: identity.avatarUrl } } : {}),
    ...(index === 0 ? { description: "Seulement ce que **tu** peux utiliser, d'après tes rôles actuels. `/commande` : à taper directement · `préfixe+commande` : à taper dans le salon · les autres sont dans `/menu`." } : {}),
    fields: pageFields,
    footer: { text: `Page ${index + 1}/${pages.length} · les droits sont revérifiés à chaque commande` },
  }));
}

export function personalHelpPayload(pages, page, userId) {
  const current = Math.max(0, Math.min(pages.length - 1, Number(page) || 0));
  const components = pages.length > 1 ? [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`${PERSONAL_HELP_PREFIX}${userId}:${current - 1}`).setLabel("◀").setStyle(ButtonStyle.Secondary).setDisabled(current === 0),
    new ButtonBuilder().setCustomId(`${PERSONAL_HELP_PREFIX}${userId}:${current + 1}`).setLabel("▶").setStyle(ButtonStyle.Secondary).setDisabled(current >= pages.length - 1),
  )] : [];
  return { embeds: [pages[current]], components, allowedMentions: { parse: [] } };
}

/** Lit un bouton de page ; null si ce n'est pas le nôtre. */
export function parsePersonalHelpButton(customId) {
  const match = /^phelp:(\d{5,25}):(-?\d{1,3})$/.exec(String(customId ?? ""));
  return match ? { userId: match[1], page: Number(match[2]) } : null;
}

// ---- /aide commande:<nom> : fiche détaillée d'UNE commande accessible ----

const OPTION_TYPE_LABEL = Object.freeze({ 3: "texte", 4: "nombre", 5: "oui/non", 6: "membre", 7: "salon", 8: "rôle", 9: "membre ou rôle", 10: "nombre", 11: "fichier" });

/**
 * Pur : « /role add », « role add », « roleadd » → { name, path } (nom historique et chemin à taper).
 * `families` : [{ root, members: [{ sub, legacy, legacySub, group }] }]. null si introuvable.
 */
export function resolveHelpCommand(input, definitions, families = []) {
  const words = String(input ?? "").trim().replace(/^[/=+!.-]+/, "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 3);
  if (!words.length) return null;
  const family = families.find((entry) => entry.root === words[0]);
  if (family && words.length > 1) {
    const [group, sub] = words.length === 3 ? [words[1], words[2]] : [null, words[1]];
    const member = family.members.find((entry) => entry.sub === sub && (entry.group ?? null) === group);
    if (member && definitions.has(member.legacy)) return { name: member.legacy, legacySub: member.legacySub ?? null, path: `/${words.join(" ")}` };
  }
  if (family && words.length === 1) return { family, path: `/${family.root}` };
  if (definitions.has(words[0])) {
    const owner = families.flatMap((entry) => entry.members.filter((m) => m.legacy === words[0] && !m.legacySub).map((m) => `/${entry.root}${m.group ? ` ${m.group}` : ""} ${m.sub}`))[0];
    return { name: words[0], legacySub: null, path: owner ?? `/${words[0]}` };
  }
  return null;
}

const optionLine = (option) => `\`${option.name}\`${option.required ? " (obligatoire)" : ""} · ${OPTION_TYPE_LABEL[option.type] ?? "valeur"} — ${option.description}`;

/** Pur : fiche d'une commande (description, accès, sous-commandes ou options, exemple), bornée aux limites Discord. */
export function commandDetailEmbed(definition, { path, legacySub = null, permissionText = null } = {}) {
  const options = Array.isArray(definition.options) ? definition.options : [];
  const subs = options.filter((option) => option.type === 1 || option.type === 2);
  const chosen = legacySub ? subs.find((option) => option.name === legacySub) : null;
  const fields = [
    { name: "🔑 Accès", value: [`Catégorie : **${definition.category ?? "Général"}**`, permissionText, "Les droits sont revérifiés à chaque utilisation."].filter(Boolean).join("\n").slice(0, FIELD_MAX) },
  ];
  const list = chosen ? (chosen.options ?? []).map(optionLine) : subs.length ? subs.map((option) => `\`${option.name}\` — ${option.description}`) : options.map(optionLine);
  if (list.length) fields.push({ name: chosen || !subs.length ? "⚙️ Options" : "🧩 Sous-commandes", value: list.join("\n").slice(0, FIELD_MAX) });
  if (definition.usage && !legacySub) fields.push({ name: "💡 Exemple", value: `\`${String(definition.usage).slice(0, 300)}\`` });
  else fields.push({ name: "💡 Exemple", value: `\`${path}${chosen?.options?.length ? ` ${chosen.options.filter((o) => o.required).map((o) => o.name).join(" ")}` : ""}\``.slice(0, FIELD_MAX) });
  return { title: `📘 ${path}`.slice(0, 256), color: COLOR, description: String(chosen?.description ?? definition.description ?? "").slice(0, 2000), fields, footer: { text: "/aide sans option : toutes tes commandes" } };
}

/** Pur : fiche d'une famille (`/role`) : seulement les sous-commandes visibles. */
export function familyDetailEmbed(family, visibleMembers) {
  const lines = visibleMembers.map((m) => `\`/${family.root}${m.group ? ` ${m.group}` : ""} ${m.sub}\``);
  return { title: `📘 /${family.root}`, color: COLOR, description: String(family.description ?? "").slice(0, 2000), fields: [{ name: "🧩 Sous-commandes accessibles", value: (lines.join("\n") || "Aucune pour toi.").slice(0, FIELD_MAX) }], footer: { text: "Détail : /aide commande:\"" + family.root + " <sous-commande>\"" } };
}
