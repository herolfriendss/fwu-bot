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
