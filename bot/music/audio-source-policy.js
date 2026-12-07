import { isIP } from "node:net";

const MEDIA_PROCESS_ENV_KEYS = Object.freeze([
  "PATH",
  "HOME",
  "USERPROFILE",
  "XDG_CACHE_HOME",
  "TMPDIR",
  "TMP",
  "TEMP",
  "LANG",
  "LC_ALL",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "SYSTEMROOT",
  "WINDIR",
]);

/**
 * Do not pass Discord tokens, bot-sync credentials, webhook keys or arbitrary
 * process configuration into external media executables. Only runtime paths,
 * locale, temporary directories and certificate bundle paths are inherited.
 */
export function sanitizeMediaProcessEnv(input = process.env) {
  const safe = {};
  for (const key of MEDIA_PROCESS_ENV_KEYS) {
    const value = input?.[key];
    if (typeof value !== "string" || value.length > 4096 || value.includes("\0") || value.includes("\r") || value.includes("\n")) continue;
    safe[key] = value;
  }
  return safe;
}

export function normalizeAudioHost(input) {
  const value = String(input ?? "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
  if (!value || value.includes("*") || value.includes("/") || value.includes("://")) {
    throw new Error("Indique un nom d’hôte exact, par exemple audio.example.org.");
  }
  const url = new URL(`https://${value}`);
  if (
    url.hostname !== value ||
    url.port ||
    url.pathname !== "/" ||
    url.hash ||
    isIP(url.hostname) ||
    !url.hostname.includes(".") ||
    url.hostname === "localhost" ||
    url.hostname.endsWith(".localhost") ||
    url.hostname.endsWith(".local") ||
    url.hostname.endsWith(".internal")
  ) {
    throw new Error("Seul un nom DNS public exact est accepté, sans port ni joker.");
  }
  return url.hostname;
}

export function validateAudioUrl(input, allowedHosts = []) {
  let url;
  try {
    url = new URL(String(input));
  } catch {
    throw new Error("Indique une URL de flux audio HTTPS valide.");
  }

  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443") ||
    url.hash ||
    isIP(url.hostname)
  ) {
    throw new Error(
      "La source doit être une URL HTTPS publique, sans identifiant ni port personnalisé.",
    );
  }

  const host = normalizeAudioHost(url.hostname);
  if (/(^|\.)(youtube\.com|youtu\.be|spotify\.com|soundcloud\.com|deezer\.com)$/.test(host)) {
    throw new Error("Ce lien est une page de musique, pas un flux radio. Pour YouTube, Spotify ou SoundCloud, utilise `/music play` avec le lien (les playlists sont acceptées) : rien à autoriser.");
  }
  const allowed = new Set(allowedHosts.map(normalizeAudioHost));
  if (!allowed.has(host)) {
    throw new Error(
      `L’hôte ${host} n’est pas autorisé sur ce serveur. Un administrateur doit l’ajouter avec \`=radio host-add ${host}\`.`,
    );
  }
  return url;
}

export function isPublicIpv4(address) {
  if (isIP(address) !== 4) return false;
  const [a, b, c] = address.split(".").map(Number);
  if (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  )
    return false;
  return true;
}

/** Keep only non-sensitive extractor headers needed by public media CDNs. */
export function sanitizeAudioRequestHeaders(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const allowed = new Set(["user-agent", "accept", "accept-language"]);
  const headers = {};
  for (const [rawName, rawValue] of Object.entries(input)) {
    const name = String(rawName).trim().toLowerCase();
    if (!allowed.has(name) || (typeof rawValue !== "string" && typeof rawValue !== "number")) continue;
    const value = String(rawValue).trim();
    if (!value || value.length > 512 || /[\u0000-\u001f\u007f]/u.test(value)) continue;
    headers[name] = value;
  }
  return headers;
}

/** Hôtes autorisés pour une liste HLS et ses segments : SoundCloud uniquement (décision 125). */
export const HLS_MEDIA_SUFFIXES = Object.freeze(["sndcdn.com", "soundcloud.cloud"]);

export function isHlsContentType(value) {
  const type = String(value ?? "").split(";", 1)[0].trim().toLowerCase();
  return type.includes("mpegurl") || type.includes("m3u");
}

export function isHlsMediaHost(hostname) {
  let host;
  try { host = normalizeAudioHost(hostname); } catch { return false; }
  return Boolean(host) && !isIP(host) && HLS_MEDIA_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

/**
 * Pur : lecture d'une liste HLS. Retourne `{ variant }` pour une liste maîtresse (premier flux),
 * sinon `{ init, segments }`. Refuse le chiffré, les adresses hors SoundCloud et les listes géantes.
 */
export function parseHlsPlaylist(text, baseUrl, { maxSegments = 3_000 } = {}) {
  const lines = String(text ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines[0] !== "#EXTM3U") throw new Error("audio_hls_invalid");
  const resolveUrl = (value) => {
    let url;
    try { url = new URL(value, baseUrl); } catch { throw new Error("audio_hls_invalid"); }
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443") || !isHlsMediaHost(url.hostname)) {
      throw new Error("audio_hls_host");
    }
    return url;
  };
  let init = null;
  const segments = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.startsWith("#EXT-X-STREAM-INF")) {
      const next = lines.slice(index + 1).find((candidate) => !candidate.startsWith("#"));
      if (!next) throw new Error("audio_hls_invalid");
      return { variant: resolveUrl(next) };
    }
    if (line.startsWith("#EXT-X-KEY") && !/METHOD=NONE/i.test(line)) throw new Error("audio_hls_encrypted");
    if (line.startsWith("#EXT-X-MAP")) {
      const uri = /URI="([^"]+)"/.exec(line)?.[1];
      if (!uri) throw new Error("audio_hls_invalid");
      init = resolveUrl(uri);
      continue;
    }
    if (line.startsWith("#")) continue;
    segments.push(resolveUrl(line));
    if (segments.length > maxSegments) throw new Error("audio_hls_too_long");
  }
  if (!segments.length) throw new Error("audio_hls_invalid");
  return { init, segments };
}

export function isPlayableAudioContentType(value) {
  const type = String(value ?? "")
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (type.includes("mpegurl") || type.includes("m3u") || type.includes("dash+xml")) return false;
  return type.startsWith("audio/") || type === "application/octet-stream";
}

/**
 * `filter` is an ffmpeg audio filter chain from music-extras AUDIO_FILTERS (never user text).
 * `volume` (0 à 1, décision 126) est appliqué par FFmpeg : aucune bibliothèque Opus n'est
 * nécessaire côté Node (le flux Ogg/Opus est transmis tel quel à Discord).
 * `seekSeconds` : reprise à une position (changement de volume en cours de titre).
 */
export function ffmpegOpusArgs(filter = null, { volume = null, seekSeconds = 0 } = {}) {
  const level = Number(volume);
  const volumeFilter = volume !== null && Number.isFinite(level) && level >= 0 && level <= 1 && level !== 1 ? `volume=${level.toFixed(2)}` : null;
  const chain = [filter, volumeFilter].filter(Boolean).join(",");
  const seek = Number(seekSeconds);
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-protocol_whitelist",
    "pipe",
    "-i",
    "pipe:0",
    ...(Number.isFinite(seek) && seek >= 1 ? ["-ss", String(Math.floor(seek))] : []),
    "-vn",
    ...(chain ? ["-af", chain] : []),
    "-c:a",
    "libopus",
    "-b:a",
    "96k",
    "-f",
    "ogg",
    "pipe:1",
  ];
}
