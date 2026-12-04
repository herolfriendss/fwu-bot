// Discord embed imagery uses the shared monochrome pack hosted by SITE_URL.
// Embed colors and per-profile footers remain separately configurable.
// Decision 2026-11-26 (FWU V2): no product name in Discord. Dedicated bots sign with their own
// name, the main bot signs nothing (an empty footer is omitted).
import { bannerUrl } from "./banners.js";
const PROFILE_SIGNATURES = Object.freeze({ fwu: "", guard: "GUARD", fdpdlavoc: "FDPDLAVOC", suckme: "SUCK ME", fisc: "LE FISC", investplus: "Invest +", social: "SOCIAL", event: "EVENT", dispatch: "DISPATCH", arcade: "ARCADE", authority: "AUTHORITY" });

export function themeColorFrom(value, fallback = 0xe21d2f) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(value ?? "").trim());
  return match ? Number.parseInt(match[1], 16) : fallback;
}

const profileOf = (env) => String(env.PND_BOT_PROFILE ?? "").trim().toLowerCase() || "fwu";

export function themeFooterFrom(env = process.env) {
  const profile = profileOf(env);
  const custom = String(env[`PND_${profile.toUpperCase()}_FOOTER`] ?? "").trim().slice(0, 60);
  if (custom) return custom;
  return PROFILE_SIGNATURES[profile] ?? "";
}

export function themeColorForProfile(env = process.env) {
  return themeColorFrom(env[`PND_${profileOf(env).toUpperCase()}_COLOR`]);
}

export const HER_THEME_COLOR = themeColorForProfile();
export const HER_THEME_FOOTER = themeFooterFrom();

export function herThemeImageUrl() {
  // Deliberately no arbitrary override: Discord embed GIFs must use the reviewed pack.
  return bannerUrl("fwu");
}

/**
 * LIVE announcement artwork is served from the shared monochrome Discord pack.
 */
export function herLiveAlertImageUrl(platform = "youtube") {
  return bannerUrl(String(platform).toLowerCase() === "tiktok" ? "live-tiktok" : "live-youtube");
}

export function themePanelEmbed(embed, { animated = true, footer = HER_THEME_FOOTER, thumbnailUrl = null } = {}) {
  embed.setColor(HER_THEME_COLOR);
  const imageUrl = animated ? herThemeImageUrl() : null;
  if (imageUrl) embed.setImage(imageUrl);
  if (thumbnailUrl && /^https:\/\//i.test(thumbnailUrl)) embed.setThumbnail(thumbnailUrl);
  if (footer) embed.setFooter({ text: footer });
  return embed;
}

export function herBotAvatar(guild) {
  try {
    const avatar = guild?.client?.user?.displayAvatarURL?.({ extension: "png", size: 128 });
    return typeof avatar === "string" && avatar.startsWith("https://") ? avatar : null;
  } catch {
    return null;
  }
}

/** Compact Her? branding for result cards and menus that should not carry the large GIF. */
export function brandEmbed(embed) {
  if (!embed.data?.color) embed.setColor(HER_THEME_COLOR);
  const previousFooter = embed.data?.footer?.text;
  const footer = [previousFooter, HER_THEME_FOOTER].filter(Boolean).join(" · ");
  if (footer) embed.setFooter({ text: footer.slice(0, 2048) });
  return embed;
}
