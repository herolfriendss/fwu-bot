// Emojis animés du serveur dans les réponses des bots.
// Chaque type de réponse (succès, refus, attention, information) reçoit un emoji choisi dans
// une liste de préférence ; certains bots ont leur propre ton pour les succès (EVENT fête,
// ARCADE joue, SOCIAL envoie des cœurs). L'emoji est cherché par NOM parmi les emojis du
// serveur (importés avec scripts/import-emojis.mjs) : s'il n'existe pas, la réponse garde
// simplement son symbole habituel. Rien n'est envoyé à Discord pour le trouver (cache local).

/** Préférences par type de réponse (le premier présent sur le serveur est utilisé). */
export const EMOJI_THEME = Object.freeze({
  success: ["neon_check", "verify", "lightpurplecheck", "red_check", "minecraft_accept"],
  refusal: ["neon_cross", "cat_disagreeing", "minecraft_deny"],
  warning: ["neon_warning", "animated_arrow_yellow", "animated_arrow_orange", "huh"],
  info: ["neon_info", "animated_arrow_white", "animated_arrow_bluelite"],
});

/** Ton propre à certains bots pour les succès (sinon le thème commun). */
export const BOT_SUCCESS_THEME = Object.freeze({
  event: ["hyper_popper", "pink_stars"],
  arcade: ["catjam", "vibecat"],
  social: ["flyinghearts_purplex10", "hearts"],
});

const NAME_RE = /^[A-Za-z0-9_]{2,32}$/;

/** Pur : texte Discord d'un emoji (`<a:nom:id>` animé, `<:nom:id>` fixe). */
export function emojiMarkup(emoji) {
  if (!emoji?.id || !NAME_RE.test(String(emoji.name ?? ""))) return null;
  return `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`;
}

/**
 * Pur : emojis par type pour un serveur. `emojis` : liste { id, name, animated, available, roles }.
 * Un emoji réservé à certains rôles ou indisponible (boost perdu) n'est jamais choisi.
 */
export function pickThemeEmojis(emojis, bot = null) {
  const byName = new Map();
  for (const emoji of emojis ?? []) {
    if (emoji?.available === false) continue;
    const restricted = emoji?.roles?.cache?.size ?? emoji?.roles?.length ?? 0;
    if (restricted) continue;
    if (!byName.has(emoji.name)) byName.set(emoji.name, emoji);
  }
  const first = (names) => {
    for (const name of names) {
      const markup = emojiMarkup(byName.get(name));
      if (markup) return markup;
    }
    return null;
  };
  const out = {};
  for (const [kind, names] of Object.entries(EMOJI_THEME)) {
    const value = first(kind === "success" && BOT_SUCCESS_THEME[bot] ? [...BOT_SUCCESS_THEME[bot], ...names] : names);
    if (value) out[kind] = value;
  }
  return out;
}

const cache = new Map();
const TTL_MS = 10 * 60_000;

/** Emojis du thème pour un serveur discord.js (cache 10 min, aucune requête réseau). */
export function themeEmojisFor(guild, bot = null) {
  if (!guild?.id || !guild.emojis?.cache) return {};
  const key = `${guild.id}:${bot ?? ""}`;
  const hit = cache.get(key);
  if (hit && hit.at + TTL_MS > Date.now()) return hit.value;
  let value = {};
  try { value = pickThemeEmojis([...guild.emojis.cache.values()], bot); } catch { value = {}; }
  cache.set(key, { at: Date.now(), value });
  return value;
}
