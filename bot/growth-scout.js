// GROWTH SCOUT (T10) — fiche d'annuaire du serveur, préparée par les agents, validée par l'OWNER.
//
// Règles (mission du 05/12, AGENTS.md) :
//  • aucun envoi : rien n'est publié sur un annuaire, aucun message privé, aucun démarchage.
//    Le bot prépare un texte ; l'OWNER le valide puis le soumet lui-même sur les annuaires listés ;
//  • annuaires autorisés figés dans ce fichier (jamais lus depuis une demande) ;
//  • la fiche passe le contrôle des livrables (aucun identifiant Discord, secret ou lien) ;
//  • une fiche modifiée redevient un brouillon : seule la dernière version validée est « prête ».
import { db as defaultDb } from "./database.js";
import { reviewDeliverable } from "./core-agents.js";

/** Annuaires publics de serveurs Discord où l'OWNER peut soumettre la fiche lui-même. */
export const GROWTH_DIRECTORIES = Object.freeze([
  { key: "disboard", label: "DISBOARD", rule: "Fiche + bump manuel toutes les 2 h avec la commande du bot DISBOARD (jamais automatisé)." },
  { key: "topgg", label: "Top.gg (serveurs)", rule: "Fiche longue et étiquettes ; votes par les membres volontaires uniquement." },
  { key: "discadia", label: "Discadia", rule: "Fiche courte, étiquettes, bump manuel." },
  { key: "discordme", label: "Discord.me", rule: "Fiche et catégorie ; pas d'invitation achetée ni d'échange de votes." },
]);

/** Points forts proposables (fonctions réelles des bots, sans nom de produit). */
export const GROWTH_HIGHLIGHTS = Object.freeze({
  economie: "Économie et boutique avec monnaie du serveur",
  musique: "Musique et radio en vocal",
  jeux: "Jeux, tournois et événements",
  vocal: "Salons vocaux privés à la demande",
  tickets: "Support par tickets avec un staff joignable",
  securite: "Modération et anti-raid actifs 24 h/24",
  niveaux: "Niveaux, quêtes et récompenses",
  aide: "Centre d'aide avec assistant intégré",
});

export const SHORT_MAX = 200;
export const LONG_MAX = 1500;
const TAG_RE = /^[a-z0-9à-ÿ-]{2,20}$/i;

export function ensureGrowthTables(db = defaultDb) {
  db.exec(`CREATE TABLE IF NOT EXISTS growth_listing_drafts (
    guild_id TEXT PRIMARY KEY,
    short_text TEXT NOT NULL,
    long_text TEXT NOT NULL,
    tags TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('brouillon', 'validee')),
    updated_by TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    validated_by TEXT,
    validated_at INTEGER
  )`);
}

/** Pur : texte sans mention, lien, identifiant ni nom de produit ; espaces normalisés. */
export function cleanListingText(value, max) {
  return String(value ?? "")
    .replace(/<[@#][!&]?\d+>/g, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/discord\.gg\/\S+/gi, "")
    .replace(/\b\d{17,20}\b/g, "")
    .replace(/\bFWU\b/gi, "")
    .replace(/@(everyone|here)/gi, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

/** Pur : étiquettes valides, sans doublon, 5 au plus. */
export function parseTags(raw) {
  const tags = String(raw ?? "").split(/[,\s]+/).map((t) => t.trim().toLowerCase()).filter((t) => TAG_RE.test(t) && t !== "fwu");
  return [...new Set(tags)].slice(0, 5);
}

/**
 * Pur : fiche d'annuaire. `guildName`, `memberCount` (null si inconnu : jamais inventé),
 * `pitch` (texte de l'OWNER, facultatif), `highlights` (clés de GROWTH_HIGHLIGHTS).
 */
export function buildListingDraft({ guildName, memberCount = null, pitch = "", highlights = [], tags = "" }) {
  const name = cleanListingText(guildName, 80) || "Notre serveur";
  const chosen = [...new Set(highlights)].filter((key) => GROWTH_HIGHLIGHTS[key]).slice(0, 6);
  const points = chosen.length ? chosen : ["securite", "aide", "jeux"];
  const intro = cleanListingText(pitch, 400);
  const size = Number.isFinite(memberCount) && memberCount > 0 ? `Déjà ${memberCount} membres.` : "";
  const short = cleanListingText(`${name} : ${intro || "une communauté active et bien encadrée."} ${size}`, SHORT_MAX);
  const long = cleanListingText([
    `**${name}**`,
    intro || "Une communauté active, accueillante et bien encadrée.",
    "",
    "Ce que tu trouveras ici :",
    ...points.map((key) => `• ${GROWTH_HIGHLIGHTS[key]}`),
    "",
    size,
    "Règlement clair, staff présent et aucune publicité en message privé.",
  ].join("\n"), LONG_MAX);
  const draft = { short, long, tags: parseTags(tags) };
  const review = reviewDeliverable(draft);
  if (!review.ok) throw new Error(`Fiche refusée par le contrôle : ${review.reason}.`);
  return draft;
}

export function saveListingDraft(guildId, actorId, draft, { db = defaultDb, now = Date.now() } = {}) {
  ensureGrowthTables(db);
  db.prepare(`INSERT INTO growth_listing_drafts(guild_id, short_text, long_text, tags, status, updated_by, updated_at, validated_by, validated_at)
    VALUES (?, ?, ?, ?, 'brouillon', ?, ?, NULL, NULL)
    ON CONFLICT(guild_id) DO UPDATE SET short_text=excluded.short_text, long_text=excluded.long_text, tags=excluded.tags,
      status='brouillon', updated_by=excluded.updated_by, updated_at=excluded.updated_at, validated_by=NULL, validated_at=NULL`)
    .run(String(guildId), draft.short, draft.long, JSON.stringify(draft.tags), String(actorId), now);
  return getListing(guildId, { db });
}

export function getListing(guildId, { db = defaultDb } = {}) {
  ensureGrowthTables(db);
  const row = db.prepare("SELECT * FROM growth_listing_drafts WHERE guild_id=?").get(String(guildId));
  if (!row) return null;
  let tags = [];
  try { tags = JSON.parse(row.tags); } catch { tags = []; }
  return { short: row.short_text, long: row.long_text, tags, status: row.status, updatedAt: row.updated_at, validatedAt: row.validated_at ?? null };
}

/** OWNER seulement (contrôlé par l'appelant) : la fiche actuelle devient la version prête. */
export function validateListing(guildId, actorId, { db = defaultDb, now = Date.now() } = {}) {
  ensureGrowthTables(db);
  const result = db.prepare("UPDATE growth_listing_drafts SET status='validee', validated_by=?, validated_at=? WHERE guild_id=? AND status='brouillon'")
    .run(String(actorId), now, String(guildId));
  return Number(result.changes) > 0;
}

/** Pur : affichage privé de la fiche (texte à copier). */
export function formatListing(listing) {
  if (!listing) return "Aucune fiche pour ce serveur. Prépare-la avec `/agents fiche`.";
  const state = listing.status === "validee"
    ? `✅ Validée par l'OWNER <t:${Math.floor(listing.validatedAt / 1000)}:R> : prête à être soumise **à la main** sur les annuaires (\`/agents annuaires\`).`
    : "📝 Brouillon : l'OWNER doit la valider avec `/agents fiche-valider` avant toute soumission.";
  return [
    state,
    "",
    "**Description courte**",
    listing.short,
    "",
    "**Description longue**",
    listing.long,
    "",
    `**Étiquettes** : ${listing.tags.length ? listing.tags.join(", ") : "aucune"}`,
  ].join("\n").slice(0, 1900);
}

export function formatDirectories(listing) {
  const ready = listing?.status === "validee";
  return [
    ready ? "✅ Fiche validée : tu peux la soumettre toi-même sur ces annuaires." : "⏳ Fiche non validée : rien ne doit être soumis pour l'instant.",
    "Le bot ne publie rien et n'envoie aucun message privé : chaque soumission est faite à la main par l'OWNER.",
    "",
    ...GROWTH_DIRECTORIES.map((d) => `• **${d.label}** — ${d.rule}`),
  ].join("\n");
}
