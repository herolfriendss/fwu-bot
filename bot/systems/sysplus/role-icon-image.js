// Image d'icône de rôle perso (mission 08, B-21). Tout est vérifié sur les octets reçus,
// jamais sur le nom du fichier ni le type annoncé par le client : type réel (signature),
// taille (limite Discord des icônes de rôle : 256 Kio), dimensions lues dans l'en-tête.
// Le fichier vient uniquement du CDN Discord (pièce jointe du formulaire), en HTTPS.

export const ROLE_ICON_MAX_BYTES = 256 * 1024;
export const ROLE_ICON_MIN_SIDE = 64;
export const ROLE_ICON_MAX_SIDE = 2048;
const DISCORD_CDN_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);

const u16be = (b, o) => (b[o] << 8) | b[o + 1];
const u32be = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
const u24le = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);

function pngSize(b) {
  if (b.length < 24 || b.toString("ascii", 12, 16) !== "IHDR") return null;
  return { width: u32be(b, 16), height: u32be(b, 20) };
}

function jpegSize(b) {
  let o = 2;
  while (o + 9 < b.length) {
    if (b[o] !== 0xff) { o += 1; continue; }
    const marker = b[o + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { o += 2; continue; }
    const length = u16be(b, o + 2);
    // SOF0..SOF15 sauf DHT (C4), JPG (C8), DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: u16be(b, o + 7), height: u16be(b, o + 5) };
    if (length < 2) return null;
    o += 2 + length;
  }
  return null;
}

function webpSize(b) {
  if (b.length < 30) return null;
  const chunk = b.toString("ascii", 12, 16);
  if (chunk === "VP8X") return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  if (chunk === "VP8L" && b[20] === 0x2f) {
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8 " && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
  return null;
}

/** Pur : type réel et dimensions d'après les octets ; null si ce n'est pas un PNG, JPEG, WebP ou GIF lisible. */
export function detectImage(buffer) {
  const b = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer ?? []);
  let type = null;
  let size = null;
  if (b.length >= 8 && b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG" && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) { type = "png"; size = pngSize(b); }
  else if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) { type = "jpeg"; size = jpegSize(b); }
  else if (b.length >= 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") { type = "webp"; size = webpSize(b); }
  // GIF (décision 156) : en-tête « GIF87a » ou « GIF89a », largeur et hauteur en petit-boutiste.
  else if (b.length >= 10 && /^GIF8[79]a$/.test(b.toString("ascii", 0, 6))) { type = "gif"; size = { width: b[6] | (b[7] << 8), height: b[8] | (b[9] << 8) }; }
  if (!type || !size || !size.width || !size.height) return null;
  return { type, ...size };
}

/** Pur : refuse tout ce qui n'est pas une icône de rôle acceptable ; renvoie le type et les dimensions. */
export function validateRoleIconImage(buffer) {
  const length = buffer?.length ?? 0;
  if (!length) throw new Error("Fichier vide.");
  if (length > ROLE_ICON_MAX_BYTES) throw new Error("Image trop lourde : 256 Ko maximum.");
  const info = detectImage(buffer);
  if (!info) throw new Error("Format refusé : envoie une image PNG, JPEG, WebP ou GIF.");
  if (info.width < ROLE_ICON_MIN_SIDE || info.height < ROLE_ICON_MIN_SIDE) throw new Error(`Image trop petite : ${ROLE_ICON_MIN_SIDE}×${ROLE_ICON_MIN_SIDE} pixels minimum.`);
  if (info.width > ROLE_ICON_MAX_SIDE || info.height > ROLE_ICON_MAX_SIDE) throw new Error(`Image trop grande : ${ROLE_ICON_MAX_SIDE} pixels maximum par côté.`);
  return info;
}

/** Pur : seule une pièce jointe hébergée par Discord, en HTTPS, peut être téléchargée. */
export function isDiscordAttachmentUrl(value) {
  try {
    const url = new URL(String(value ?? ""));
    return url.protocol === "https:" && DISCORD_CDN_HOSTS.has(url.hostname) && !url.username && !url.password && !url.port;
  } catch { return false; }
}

/** Télécharge une pièce jointe Discord en coupant au-delà de la limite, puis la valide. */
export async function downloadRoleIcon(attachment, { fetchImpl = globalThis.fetch, timeoutMs = 10_000 } = {}) {
  if (!attachment?.url || !isDiscordAttachmentUrl(attachment.url)) throw new Error("Pièce jointe introuvable.");
  if (Number(attachment.size) > ROLE_ICON_MAX_BYTES) throw new Error("Image trop lourde : 256 Ko maximum.");
  const response = await fetchImpl(attachment.url, { redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
  if (!response?.ok || !response.body) throw new Error("Téléchargement de l'image impossible. Réessaie.");
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > ROLE_ICON_MAX_BYTES) throw new Error("Image trop lourde : 256 Ko maximum.");
    chunks.push(Buffer.from(chunk));
  }
  const buffer = Buffer.concat(chunks);
  const info = validateRoleIconImage(buffer);
  return { buffer, ...info };
}
