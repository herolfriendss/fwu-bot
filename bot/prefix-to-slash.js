// FWU — the former "=" commands and their slash replacement (owner decision 23/11/2026).
// Used to translate help texts written for "=" into slash commands, and by the
// parity test that guarantees every former command has a slash equivalent.

import { familySlashPath, isFamilyPath } from "./command-families.js";

/** Former prefix → slash path ("root", "root sub" or "root group sub"). */
export const SLASH_FOR_PREFIX = Object.freeze({
  ticket: "ticket", candidature: "candidature", candidatures: "candidature liste", ia: "ia", pndia: "ia demande",
  profil: "profil", profile: "profil", bio: "bio", color: "color", couleur: "color", rep: "rep donner",
  rephistorique: "rep historique", rephistory: "rep historique", toprep: "toprep", card: "card", cards: "cards",
  pack: "pack", trade: "trade", trades: "trade liste", dice: "dice", coinflip: "coinflip", trivia: "trivia",
  giveaway: "giveaway", event: "event", pndevent: "pndevent", academy: "academy", award: "award", story: "story",
  radar: "radar", wrapped: "wrapped", afk: "afk", blacklist: "blacklist", live: "live",
  ban: "ban", tempban: "tempban", doublecompte: "doublecompte", kick: "kick", purge: "purge", nettoyer: "clear", clear: "clear", slowmode: "slowmode", lock: "lock", unlock: "unlock",
  "guardian-review": "guildguard review", verification: "verify reaction",
  pv: "voice private activer", unpv: "voice private retirer", access: "voice access grant", unaccess: "voice access revoke", panel: "voc vocal-panel",
  demandevocal: "voc demander", play: "music player play", p: "music player play", pause: "music player pause",
  resume: "music player resume", skip: "music player skip", stop: "music player stop", queue: "music player queue",
  nowplaying: "music player nowplaying", np: "music player nowplaying", volume: "music player volume",
  vol: "music player volume", loop: "music player loop", shuffle: "music player shuffle",
  clearqueue: "music player clearqueue", remove: "music player remove", join: "music player join",
  leave: "music player leave", musicpanel: "music player panel", radio: "radio",
  sysp: "sysp", rank: "rank", unrank: "unrank", addrole: "roleadd", removerole: "removerole", rankall: "rankall", rolepanel: "rolepanel",
  staffhistory: "staffhistory", vocalpresence: "vocalpresence", lockname: "lockname proteger",
  unlockname: "lockname retirer", locknamelist: "lockname liste", automation: "automation",
  autorule: "automation regles creer", knowledge: "knowledge", dog: "dog", dogall: "dogall", undog: "undog", doginfo: "doginfo",
  doglist: "dog", menotte: "menotte", unmenotte: "unmenotte", menotteinfo: "menotteinfo", wakeup: "wakeup",
  "anti-moove": "anti-moove", "anti-move": "anti-moove", wouaf: "wouaf", waouf: "wouaf", dmall: "dmall",
  balance: "balance", solde: "balance", daily: "daily", work: "work", job: "job", mission: "job mission status",
  bank: "bank", history: "history", rob: "rob", lottery: "lottery", pay: "pay", leaderboard: "leaderboard",
  inventory: "inventory", shop: "shop", buy: "buy", market: "shop market list", auction: "shop auction list",
  pnd: "pnd", "pnd-history": "pnd historique", "pnd-audit": "pnd audit", "pnd-add": "pnd ajouter",
  "pnd-remove": "pnd retirer", roulette: "roulette", blackjack: "blackjack", casino: "casino",
  business: "business", invest: "invest",
  abonnement: "abonnement voir", abo: "abonnement voir",
  logs: "logs", dossier: "dossier", blr: "blr", tipeu: "tipeu", untipeu: "untipeu", piege: "piege", raid: "raid", scan: "scan", panic: "panic", guide: "guide voir", pourquoi: "pourquoi",
  accessall: "accessall", accesreset: "accesreset", mvall: "mvall", moveall: "mvall", mvrole: "mvrole", pull: "pull", swap: "swap", muteall: "muteall", unmuteall: "unmuteall", vclear: "vclear", undo: "undo",
});

// Same-name commands keep their arguments ("=casino roulette" → "/casino roulette").
// These start with a default subcommand when used without arguments.
const DEFAULT_SUB = Object.freeze({ pv: "activer", rep: "donner" });

function slashFor(token, args) {
  const path = SLASH_FOR_PREFIX[token];
  if (!path) return null;
  const rest = args.trim();
  if (path.split(" ")[0] === token && !path.includes(" ")) {
    if (DEFAULT_SUB[token] && !/^(liste|retirer|historique|history|activer|donner|mode|cohotes?|revoquer)\b/i.test(rest)) return `/${token} ${DEFAULT_SUB[token]}${rest ? ` ${rest}` : ""}`;
    return `/${token}${rest ? ` ${rest}` : ""}`;
  }
  if (token === "guardian-review") return /^resolve\b/i.test(rest) ? `/guildguard resolve${rest.replace(/^resolve/i, "")}` : "/guildguard review";
  if (token === "pv") {
    if (/^liste\b/i.test(rest)) return "/voice private liste";
    if (/^(mode|revoquer|historique)\b/i.test(rest)) return `/voice private ${rest}`;
    if (/^cohotes\b/i.test(rest)) return "/voice private cohote action:liste";
    if (/^cohote\b/i.test(rest)) {
      const removing = /^cohote\s+retirer\b/i.test(rest);
      const target = rest.replace(/^cohote\s*(retirer\s*)?/i, "");
      return `/voice private cohote action:${removing ? "retirer" : "ajouter"}${target ? ` membre:${target}` : ""}`;
    }
    return `/${path}${rest ? ` ${rest}` : ""}`;
  }
  if (token === "rep") {
    if (/^(historique|history)\b/i.test(rest)) return `/rep historique${rest.replace(/^(historique|history)/i, "")}`;
    return `/${path}${rest ? ` ${rest}` : ""}`;
  }
  return `/${path}${rest ? ` ${rest}` : ""}`;
}

/** Familles (décision 157) : `/dogall` s'affiche `/dog all`, le chemin réellement enregistré. */
function familyDisplay(path) {
  if (!path) return path;
  const [head, ...rest] = path.slice(1).split(" ");
  // `/roletemp donner …` → `/role temp add …` (sous-commande reprise), sinon `/dogall …` → `/dog all …`.
  const withSub = rest.length ? familySlashPath(head, rest[0]) : null;
  if (withSub) return `${withSub}${rest.length > 1 ? ` ${rest.slice(1).join(" ")}` : ""}`;
  const family = familySlashPath(head);
  return family ? `${family}${rest.length ? ` ${rest.join(" ")}` : ""}` : path;
}

/**
 * Rewrites every `=command …` mention of a text into its slash equivalent, and every
 * `/ancienne-commande …` mention into the family path really registered (décision 176).
 */
export function slashifyText(text) {
  if (typeof text !== "string") return text;
  let out = text;
  if (out.includes("`=")) {
    out = out.replace(/`=([a-z][a-z0-9-]*)([^`\n]*)`/gi, (whole, token, args) => {
      const replacement = familyDisplay(slashFor(token.toLowerCase(), args));
      return replacement ? `\`${replacement}\`` : whole;
    });
  }
  if (out.includes("`/")) {
    out = out.replace(/`\/([a-z][a-z0-9-]*)((?: [^`\n]*)?)`/g, (whole, head, args) => {
      if (isFamilyPath(head, args.trim().split(" ")[0])) return whole;
      const replacement = familyDisplay(`/${head}${args}`);
      return replacement !== `/${head}${args}` ? `\`${replacement}\`` : whole;
    });
  }
  return out;
}

function slashifyEmbed(embed) {
  if (!embed) return embed;
  const data = typeof embed.toJSON === "function" ? embed.toJSON() : embed;
  return {
    ...data,
    ...(data.title ? { title: slashifyText(data.title) } : {}),
    ...(data.description ? { description: slashifyText(data.description) } : {}),
    ...(data.footer?.text ? { footer: { ...data.footer, text: slashifyText(data.footer.text) } } : {}),
    ...(Array.isArray(data.fields) ? { fields: data.fields.map((field) => ({ ...field, name: slashifyText(field.name), value: slashifyText(field.value) })) } : {}),
  };
}

/** Same rewrite for a whole reply payload (string or { content, embeds }). */
export function slashifyPayload(payload) {
  if (typeof payload === "string") return slashifyText(payload);
  if (!payload || typeof payload !== "object") return payload;
  const out = { ...payload };
  if (typeof out.content === "string") out.content = slashifyText(out.content);
  if (Array.isArray(out.embeds)) out.embeds = out.embeds.map(slashifyEmbed);
  return out;
}

/** Rewrites every `=command` mention of a text with this bot's prefix (";play", "+ban"…). */
export function prefixifyText(text, prefix) {
  if (typeof text !== "string" || !prefix || prefix === "=" || !text.includes("`=")) return text;
  return text.replace(/`=([a-z][a-z0-9-]*)/gi, (_whole, token) => `\`${prefix}${token}`);
}

function prefixifyEmbed(embed, prefix) {
  if (!embed) return embed;
  const data = typeof embed.toJSON === "function" ? embed.toJSON() : embed;
  return {
    ...data,
    ...(data.title ? { title: prefixifyText(data.title, prefix) } : {}),
    ...(data.description ? { description: prefixifyText(data.description, prefix) } : {}),
    ...(data.footer?.text ? { footer: { ...data.footer, text: prefixifyText(data.footer.text, prefix) } } : {}),
    ...(Array.isArray(data.fields) ? { fields: data.fields.map((field) => ({ ...field, name: prefixifyText(field.name, prefix), value: prefixifyText(field.value, prefix) })) } : {}),
  };
}

/** Same rewrite for a whole message payload. */
export function prefixifyPayload(payload, prefix) {
  if (!prefix || prefix === "=") return payload;
  if (typeof payload === "string") return prefixifyText(payload, prefix);
  if (!payload || typeof payload !== "object") return payload;
  const out = { ...payload };
  if (typeof out.content === "string") out.content = prefixifyText(out.content, prefix);
  if (Array.isArray(out.embeds)) out.embeds = out.embeds.map((embed) => prefixifyEmbed(embed, prefix));
  return out;
}

/**
 * Menus réorganisés (décision 73) : une commande rangée dans /menu n'est plus tapable en slash.
 * « `/dogall @x` » devient « `/dogall @x` (dans `/menu`) ». Idempotent.
 */
export function menuifyText(text, menuOnly) {
  if (typeof text !== "string" || !menuOnly?.size || !text.includes("`/")) return text;
  return text.replace(/`\/([a-z][a-z0-9-]*)([^`\n]*)`(?! \(dans `\/menu`\))/gi, (whole, name) => (menuOnly.has(name.toLowerCase()) ? `${whole} (dans \`/menu\`)` : whole));
}

function mapEmbedText(embed, map) {
  if (!embed) return embed;
  const data = typeof embed.toJSON === "function" ? embed.toJSON() : embed;
  return {
    ...data,
    ...(data.title ? { title: map(data.title) } : {}),
    ...(data.description ? { description: map(data.description) } : {}),
    ...(data.footer?.text ? { footer: { ...data.footer, text: map(data.footer.text) } } : {}),
    ...(Array.isArray(data.fields) ? { fields: data.fields.map((field) => ({ ...field, name: map(field.name), value: map(field.value) })) } : {}),
  };
}

export function menuifyPayload(payload, menuOnly) {
  if (typeof payload === "string") return menuifyText(payload, menuOnly);
  if (!payload || typeof payload !== "object" || !menuOnly?.size) return payload;
  const out = { ...payload };
  if (typeof out.content === "string") out.content = menuifyText(out.content, menuOnly);
  if (Array.isArray(out.embeds)) out.embeds = out.embeds.map((embed) => mapEmbedText(embed, (text) => menuifyText(text, menuOnly)));
  return out;
}
