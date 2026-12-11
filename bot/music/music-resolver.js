import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { normalizeAudioHost, sanitizeAudioRequestHeaders, sanitizeMediaProcessEnv } from "./audio-source-policy.js";

const TRUSTED_MEDIA_SUFFIXES = ["googlevideo.com", "youtube.com", "sndcdn.com", "soundcloud.com", "soundcloud.cloud"];
const TRUSTED_PAGE_HOSTS = new Set(["youtube.com", "www.youtube.com", "music.youtube.com", "youtu.be", "www.youtu.be", "soundcloud.com", "www.soundcloud.com", "m.soundcloud.com"]);

function isTrustedMediaHost(hostname) {
  const host = String(hostname).toLowerCase().replace(/\.$/, "");
  return TRUSTED_MEDIA_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

/**
 * Flux d'un seul tenant (https) d'abord : SoundCloud propose souvent aussi un flux HLS découpé.
 * Le HLS reste accepté en dernier recours (lu par audio-source.js, segments SoundCloud vérifiés).
 */
export const MUSIC_FORMAT = "bestaudio[protocol=https]/bestaudio[protocol=http]/bestaudio/best";

export function normalizeMusicQuery(input) {
  const value = String(input ?? "").trim();
  if (!value || value.length > 500) throw new Error("Indique un lien YouTube/SoundCloud ou un titre de 1 à 500 caractères.");
  if (/^https?:\/\//i.test(value)) {
    let url;
    try { url = new URL(value); } catch { throw new Error("Lien musical invalide."); }
    if (url.protocol !== "https:" || !TRUSTED_PAGE_HOSTS.has(url.hostname.toLowerCase()) || url.username || url.password) {
      throw new Error("Source non prise en charge. Utilise un lien YouTube ou SoundCloud sécurisé.");
    }
    return url.toString();
  }
  return `ytsearch1:${value}`;
}

/**
 * Depuis fin 2025, yt-dlp a besoin d'un moteur JavaScript pour déchiffrer les flux YouTube
 * (sinon « Requested format is not available » ou aucun flux audio). Deno est le seul activé
 * par défaut ; le VPS a déjà Node : on désigne le Node qui exécute le bot. Désactivable avec
 * PND_YTDLP_JS_RUNTIME=off, ou remplaçable (ex. « deno »).
 */
export function ytDlpJsRuntimeArgs(env = process.env, nodePath = process.execPath) {
  const configured = String(env.PND_YTDLP_JS_RUNTIME ?? "").trim();
  if (/^(off|none|0|false)$/i.test(configured)) return [];
  if (configured) return /^[a-z]+(:[\w./-]+)?$/i.test(configured) ? ["--js-runtimes", configured] : [];
  return nodePath && /^[\w./-]+$/.test(nodePath) ? ["--js-runtimes", `node:${nodePath}`] : ["--js-runtimes", "node"];
}

/**
 * Moteur à utiliser : PND_YTDLP_PATH, sinon l'exécutable autonome que /maj tient à jour
 * (~/.local/bin/yt-dlp), sinon celui du PATH (souvent un ancien paquet système périmé).
 */
export function ytDlpBinary(env = process.env, fileExists = existsSync) {
  const configured = String(env.PND_YTDLP_PATH ?? "").trim();
  if (configured) return configured;
  const home = String(env.HOME ?? "").trim();
  const local = home ? `${home}/.local/bin/yt-dlp` : "";
  return local && fileExists(local) ? local : "yt-dlp";
}

/**
 * Cookies YouTube facultatifs (décision 115) : fichier Netscape d'un compte dédié, accès 600 sur le VPS,
 * désigné par PND_YTDLP_COOKIES. Jamais dans le dépôt ni dans les journaux.
 */
export function ytDlpCookieArgs(env = process.env, fileExists = existsSync) {
  const path = String(env.PND_YTDLP_COOKIES ?? "").trim();
  if (!path || !/^\/[\w./-]+$/.test(path) || !fileExists(path)) return [];
  return ["--cookies", path];
}

/**
 * Accès YouTube des lectures « à plat » (recherche, playlist) : mêmes cookies que la lecture
 * d'un titre. Pas de moteur JavaScript ici (inutile pour une liste, et refusé par un ancien yt-dlp).
 */
export function ytDlpFlatAccessArgs(options = {}) {
  return ytDlpCookieArgs(options.env ?? process.env, options.fileExists);
}

/** Pur : texte à chercher sur SoundCloud quand YouTube bloque (recherche texte ou titre connu). */
export function soundCloudFallbackText(query, fallbackTitle = null) {
  const search = /^ytsearch\d*:(.+)$/i.exec(String(query ?? ""));
  const text = (search?.[1] ?? fallbackTitle ?? "").replace(/[\r\n]+/g, " ").trim();
  return text ? text.slice(0, 200) : null;
}

/**
 * Titre d'une vidéo YouTube par l'oEmbed public (sans flux, donc sans vérification anti-robot).
 * Sert au repli SoundCloud quand un lien YouTube est collé directement. null si indisponible.
 */
export async function youTubeOEmbedTitle(link, { fetchImpl = globalThis.fetch, timeoutMs = 5_000 } = {}) {
  let url;
  try { url = new URL(String(link)); } catch { return null; }
  if (url.protocol !== "https:" || !/^(www\.|music\.)?youtube\.com$|^(www\.)?youtu\.be$/i.test(url.hostname) || typeof fetchImpl !== "function") return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const response = await fetchImpl(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url.toString())}`, { signal: controller.signal, redirect: "error" });
    if (!response?.ok) return null;
    const body = await response.json();
    const title = String(body?.title ?? "").replace(/[\r\n]+/g, " ").trim();
    const author = String(body?.author_name ?? "").replace(/\s*-\s*topic\s*$/i, "").trim();
    if (!title) return null;
    return (author && !title.toLowerCase().includes(author.toLowerCase()) ? `${author} ${title}` : title).slice(0, 200);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Pur : cause d'un échec yt-dlp à partir de sa sortie d'erreur (jamais montrée telle quelle). */
export function classifyYtDlpFailure(stderr = "") {
  const text = String(stderr);
  if (/no such option|unrecognized arguments/i.test(text)) return "unknown_option";
  if (/sign in to confirm|not a bot|confirm you.?re not/i.test(text)) return "bot_check";
  if (/private video|video unavailable|this video is unavailable|has been removed|age.?restricted|confirm your age|members-only/i.test(text)) return "unavailable";
  if (/requested format is not available|no supported javascript runtime|js challenge|n challenge|signature extraction failed|nsig|only images are available|unable to extract/i.test(text)) return "outdated";
  if (/HTTP Error 4(03|29)|too many requests/i.test(text)) return "blocked";
  return "unknown";
}

export function ytDlpFailureMessage(stderr = "") {
  switch (classifyYtDlpFailure(stderr)) {
    case "unavailable": return "Cette vidéo est privée, indisponible ou soumise à une restriction.";
    case "bot_check": return "YouTube bloque temporairement le serveur du bot (vérification anti-robot). Réessaie plus tard ou utilise un lien SoundCloud.";
    case "outdated": return "Le moteur musical doit être mis à jour sur le serveur (yt-dlp). Préviens le staff : `/maj` le met à jour.";
    case "blocked": return "YouTube limite les requêtes du serveur du bot. Réessaie dans quelques minutes.";
    default: return "Impossible de récupérer ce morceau. Vérifie le lien ou réessaie plus tard.";
  }
}

export async function resolveMusicInput(input, options = {}) {
  const query = options.rawSearch ? String(input) : normalizeMusicQuery(input);
  const spawnProcess = options.spawn ?? spawn;
  const binary = options.ytDlpPath ?? ytDlpBinary(options.env ?? process.env);
  const mediaEnv = sanitizeMediaProcessEnv(options.env ?? process.env);
  const timeoutMs = options.timeoutMs ?? 25_000;
  const maxOutputBytes = options.maxOutputBytes ?? 2_000_000;
  const baseArgs = ["--ignore-config", "--no-plugin-dirs", "--dump-single-json", "--no-warnings", "--no-playlist", "--no-call-home", "--format", MUSIC_FORMAT];
  const runtimeArgs = [...ytDlpJsRuntimeArgs(options.env ?? process.env, options.nodePath), ...ytDlpCookieArgs(options.env ?? process.env, options.fileExists)];

  const run = (extraArgs, target = query) => new Promise((resolve, reject) => {
    let child;
    try { child = spawnProcess(binary, [...baseArgs, ...extraArgs, "--", target], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env: mediaEnv }); }
    catch { reject(new Error("Le moteur yt-dlp est indisponible. Installe yt-dlp sur le serveur du bot.")); return; }
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => { child.kill("SIGKILL"); finish(new Error("La recherche musicale a dépassé le délai autorisé.")); }, timeoutMs);
    timer.unref?.();
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve(value);
    };
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      if (Buffer.byteLength(stdout) > maxOutputBytes) { child.kill("SIGKILL"); finish(new Error("La réponse du moteur musical est trop volumineuse.")); }
    });
    child.stderr.on("data", (chunk) => { if (stderr.length < 8_000) stderr += chunk.toString("utf8"); });
    child.once("error", (error) => finish(new Error(error.code === "ENOENT" ? "yt-dlp n'est pas installé sur le serveur du bot." : "Impossible de démarrer le moteur musical.")));
    child.once("close", (code) => {
      if (settled) return;
      if (code !== 0) {
        const error = new Error(ytDlpFailureMessage(stderr));
        error.ytDlpFailure = classifyYtDlpFailure(stderr);
        return finish(error);
      }
      try { finish(null, JSON.parse(stdout)); } catch { finish(new Error("Le moteur musical a renvoyé une réponse invalide.")); }
    });
  });

  let result;
  let fallbackUsed = false;
  try {
    try {
      result = await run(runtimeArgs);
    } catch (error) {
      // Ancien yt-dlp sans --js-runtimes : on réessaie une fois sans l'option.
      if (!runtimeArgs.length || error.ytDlpFailure !== "unknown_option") throw error;
      result = await run([]);
    }
  } catch (error) {
    // YouTube bloque le serveur (« Sign in to confirm you're not a bot ») : même titre sur SoundCloud.
    if (!["bot_check", "blocked"].includes(error.ytDlpFailure) || options.noFallback) throw error;
    let text = soundCloudFallbackText(query, options.fallbackTitle);
    // Lien YouTube collé sans titre connu : titre public par oEmbed.
    if (!text && /^https:\/\//i.test(query)) text = await youTubeOEmbedTitle(query, { fetchImpl: options.fetch ?? globalThis.fetch });
    if (!text) throw error;
    try {
      result = await run(runtimeArgs, `scsearch1:${text}`);
      fallbackUsed = true;
    } catch {
      throw error;
    }
  }

  const excluded = options.exclude ?? new Set();
  const entry = Array.isArray(result.entries)
    ? result.entries.find((item) => (item?.url || item?.formats?.length) && !excluded.has(item.webpage_url) && !excluded.has(String(item.title ?? "").toLowerCase()))
    : result;
  if (!entry) throw new Error("Aucun résultat musical trouvé.");
  const mediaUrl = entry.url ?? entry.formats?.find((format) => format.acodec && format.acodec !== "none")?.url;
  if (!mediaUrl) throw new Error("Aucun flux audio exploitable n'a été trouvé.");
  let parsed;
  try { parsed = new URL(mediaUrl); } catch { throw new Error("Le flux audio retourné est invalide."); }
  if (parsed.protocol !== "https:" || !isTrustedMediaHost(parsed.hostname)) throw new Error("Le moteur a retourné une source audio non autorisée.");
  let webpageUrl = null;
  if (typeof entry.webpage_url === "string") {
    try {
      const normalizedPage = normalizeMusicQuery(entry.webpage_url);
      if (normalizedPage.startsWith("https://")) webpageUrl = normalizedPage;
    } catch {
      // Never persist an extractor-provided page URL outside the supported source hosts.
    }
  }
  const httpHeaders = sanitizeAudioRequestHeaders(entry.http_headers);
  return {
    title: String(entry.title ?? "Titre inconnu").slice(0, 250),
    artist: String(entry.uploader ?? entry.artist ?? "").slice(0, 150),
    url: parsed.toString(),
    duration: Number.isFinite(Number(entry.duration)) ? Number(entry.duration) : 0,
    thumbnail: typeof entry.thumbnail === "string" && /^https:\/\//i.test(entry.thumbnail) ? entry.thumbnail : null,
    source: fallbackUsed ? "SoundCloud (YouTube indisponible)" : (entry.extractor_key ?? "YouTube"),
    webpageUrl,
    ...(Object.keys(httpHeaders).length ? { httpHeaders } : {}),
    allowedMediaHost: normalizeAudioHost(parsed.hostname),
  };
}

/** Search query for a track similar to `track` (same artist first, else title words). */
export function autoplaySearch(track) {
  const clean = (text) => String(text ?? "").replace(/\(.*?\)|\[.*?\]|official|video|clip|lyrics|audio|paroles|hd|4k/gi, " ").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
  const artist = clean(String(track?.artist ?? "").replace(/\s*-\s*topic\s*$/i, ""));
  const title = clean(track?.title).split(" ").slice(0, 4).join(" ");
  const seed = artist || title;
  if (!seed) return null;
  return `ytsearch6:${seed.slice(0, 120)} ${artist ? "mix" : "similaire"}`;
}

const SOUNDCLOUD_PAGE = /^https:\/\/(?:www\.|m\.)?soundcloud\.com\/[\w-]+\/[\w-]+\/?$/i;

/** Parses yt-dlp's flat search output into at most `limit` safe results. Pure. */
export function parseSearchResults(json, limit = 5, { source = "youtube" } = {}) {
  const entries = Array.isArray(json?.entries) ? json.entries : [];
  return entries.map((entry) => {
    let url = null;
    if (source === "soundcloud") {
      // Recherche SoundCloud : seul le lien public du morceau est gardé (jamais l'adresse d'API).
      const page = [entry?.webpage_url, entry?.url].find((value) => typeof value === "string" && SOUNDCLOUD_PAGE.test(value.split("?")[0]));
      url = page ? page.split("?")[0] : null;
    } else {
      const id = String(entry?.id ?? "");
      url = /^[\w-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
    }
    return url ? {
      url,
      title: String(entry.title ?? "Sans titre").replace(/[\r\n]/g, " ").slice(0, 90),
      channel: String(entry.channel ?? entry.uploader ?? "").slice(0, 40),
      duration: Number.isFinite(Number(entry.duration)) ? Math.round(Number(entry.duration)) : null,
      ...(source === "soundcloud" ? { source: "SoundCloud" } : {}),
    } : null;
  }).filter(Boolean).slice(0, limit);
}

/** Searches YouTube for a title and returns up to 5 results (no download). */
export async function searchMusic(input, options = {}) {
  const value = String(input ?? "").trim();
  if (!value || value.length > 200 || /^https?:\/\//i.test(value)) throw new Error("Indique un titre à rechercher (1 à 200 caractères, pas un lien).");
  const spawnProcess = options.spawn ?? spawn;
  const binary = options.ytDlpPath ?? ytDlpBinary(options.env ?? process.env);
  const mediaEnv = sanitizeMediaProcessEnv(options.env ?? process.env);
  const args = (target) => ["--ignore-config", "--no-plugin-dirs", "--dump-single-json", "--flat-playlist", "--no-warnings", "--no-call-home", ...ytDlpFlatAccessArgs(options), "--", target];
  const run = (target) => new Promise((resolve, reject) => {
    let child;
    try { child = spawnProcess(binary, args(target), { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env: mediaEnv }); }
    catch { reject(new Error("Le moteur yt-dlp est indisponible.")); return; }
    let stdout = "";
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("La recherche a dépassé le délai autorisé.")); }, options.timeoutMs ?? 20_000);
    timer.unref?.();
    child.stdout.on("data", (chunk) => { stdout += chunk.toString("utf8"); if (stdout.length > 1_000_000) child.kill("SIGKILL"); });
    child.stderr.on("data", () => {});
    child.once("error", (error) => { clearTimeout(timer); reject(new Error(error.code === "ENOENT" ? "yt-dlp n'est pas installé sur le serveur du bot." : "Impossible de lancer la recherche.")); });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error("Recherche impossible pour le moment. Réessaie."));
      try { resolve(JSON.parse(stdout)); } catch { reject(new Error("Réponse de recherche invalide.")); }
    });
  });
  let youTubeError = null;
  try {
    const results = parseSearchResults(await run(`ytsearch5:${value}`), 5);
    if (results.length || options.noFallback) return results;
  } catch (error) {
    if (options.noFallback || /n'est pas installé|indisponible/.test(error.message)) throw error;
    youTubeError = error;
  }
  // YouTube bloque ou ne trouve rien : mêmes mots sur SoundCloud (source publique, aucun contournement).
  try {
    const results = parseSearchResults(await run(`scsearch5:${value}`), 5, { source: "soundcloud" });
    if (results.length || !youTubeError) return results;
  } catch {
    // On garde l'erreur YouTube, plus parlante.
  }
  throw youTubeError;
}

// ─── Playlists YouTube et liens Spotify (décision OWNER du 05/12) ─────────────
// Une playlist YouTube est lue d'un coup (100 titres au plus, flux résolu à la lecture).
// Spotify ne fournit pas de son : on lit le titre et l'artiste de chaque morceau sur sa page
// publique d'intégration, puis chaque morceau est cherché sur YouTube au moment de le jouer.

export const MAX_PLAYLIST_TRACKS = 100;
const SPOTIFY_ID = /^[A-Za-z0-9]{10,40}$/;

/** Pur : quel type de lien ? null si ce n'est ni une playlist YouTube ni un lien Spotify. */
export function classifyMusicLink(input) {
  const value = String(input ?? "").trim();
  if (!/^https:\/\//i.test(value)) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (["youtube.com", "www.youtube.com", "music.youtube.com", "m.youtube.com"].includes(host)) {
    const list = url.searchParams.get("list");
    if (list && /^[\w-]{10,64}$/.test(list)) return { type: "youtube-playlist", url: `https://www.youtube.com/playlist?list=${list}` };
    return null;
  }
  if (host === "open.spotify.com") {
    const parts = url.pathname.split("/").filter(Boolean).filter((part) => !/^intl-[a-z-]+$/i.test(part));
    const [kind, id] = parts[0] === "embed" ? parts.slice(1) : parts;
    if (["playlist", "album", "track"].includes(kind) && SPOTIFY_ID.test(id ?? "")) return { type: `spotify-${kind}`, kind, id };
    throw new Error("Lien Spotify non pris en charge : partage une playlist, un album ou un titre.");
  }
  return null;
}

function runYtDlpJson(args, options, { timeoutMs = 30_000, maxBytes = 3_000_000 } = {}) {
  const spawnProcess = options.spawn ?? spawn;
  const binary = options.ytDlpPath ?? ytDlpBinary(options.env ?? process.env);
  const mediaEnv = sanitizeMediaProcessEnv(options.env ?? process.env);
  return new Promise((resolve, reject) => {
    let child;
    try { child = spawnProcess(binary, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env: mediaEnv }); }
    catch { reject(new Error("Le moteur yt-dlp est indisponible.")); return; }
    let stdout = "";
    let settled = false;
    const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); if (error) reject(error); else resolve(value); };
    const timer = setTimeout(() => { child.kill("SIGKILL"); finish(new Error("La lecture de la playlist a dépassé le délai autorisé.")); }, timeoutMs);
    timer.unref?.();
    child.stdout.on("data", (chunk) => { stdout += chunk.toString("utf8"); if (stdout.length > maxBytes) { child.kill("SIGKILL"); finish(new Error("Playlist trop volumineuse.")); } });
    child.stderr.on("data", () => {});
    child.once("error", (error) => finish(new Error(error.code === "ENOENT" ? "yt-dlp n'est pas installé sur le serveur du bot." : "Impossible de lire la playlist.")));
    child.once("close", (code) => {
      if (code !== 0) return finish(new Error("Impossible de lire cette playlist : elle est peut-être privée ou supprimée."));
      try { finish(null, JSON.parse(stdout)); } catch { finish(new Error("Réponse invalide du moteur musical.")); }
    });
  });
}

/** Pur : titres d'une playlist YouTube (sortie « flat » de yt-dlp). */
export function parsePlaylistEntries(json, limit = MAX_PLAYLIST_TRACKS) {
  const entries = Array.isArray(json?.entries) ? json.entries : [];
  return entries.map((entry) => {
    const id = String(entry?.id ?? "");
    if (!/^[\w-]{11}$/.test(id)) return null;
    const title = String(entry.title ?? "");
    if (/^\[(private|deleted)/i.test(title)) return null;
    return {
      title: (title || "Titre").replace(/[\r\n]/g, " ").slice(0, 200),
      url: `https://www.youtube.com/watch?v=${id}`,
      duration: Number.isFinite(Number(entry.duration)) ? Number(entry.duration) : 0,
      resolveOnPlay: true,
    };
  }).filter(Boolean).slice(0, limit);
}

export async function resolveYoutubePlaylist(url, options = {}) {
  const json = await runYtDlpJson(["--ignore-config", "--no-plugin-dirs", "--dump-single-json", "--flat-playlist", "--no-warnings", "--no-call-home",
    ...ytDlpFlatAccessArgs(options), "--playlist-end", String(MAX_PLAYLIST_TRACKS), "--", url], options);
  const tracks = parsePlaylistEntries(json);
  if (!tracks.length) throw new Error("Cette playlist est vide ou privée.");
  return { name: String(json?.title ?? "Playlist YouTube").slice(0, 100), tracks };
}

/** Pur : morceaux d'une page d'intégration Spotify (JSON __NEXT_DATA__). Tolérant aux variantes. */
export function parseSpotifyEmbed(html, limit = MAX_PLAYLIST_TRACKS) {
  const match = /<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i.exec(String(html ?? ""));
  if (!match) return { name: null, tracks: [] };
  let data;
  try { data = JSON.parse(match[1]); } catch { return { name: null, tracks: [] }; }
  const entity = data?.props?.pageProps?.state?.data?.entity ?? null;
  const artistsOf = (item) => (Array.isArray(item?.artists) ? item.artists.map((a) => a?.name).filter(Boolean).join(", ") : String(item?.subtitle ?? "")).replace(/ /g, " ");
  const clean = (text, max) => String(text ?? "").replace(/[\r\n]/g, " ").trim().slice(0, max);
  const toTrack = (item) => {
    const title = clean(item?.title ?? item?.name, 150);
    if (!title) return null;
    const artist = clean(artistsOf(item), 100);
    const ms = Number(item?.duration ?? item?.duration_ms);
    return { title: artist ? `${artist} – ${title}` : title, artist, query: `${artist} ${title}`.trim(), duration: Number.isFinite(ms) ? Math.round(ms / 1000) : 0 };
  };
  let list = Array.isArray(entity?.trackList) ? entity.trackList : null;
  if (!list && entity && (entity.type === "track" || (entity.title || entity.name) && entity.artists)) list = [entity];
  const tracks = (list ?? []).map(toTrack).filter(Boolean).slice(0, limit);
  return { name: clean(entity?.name ?? entity?.title, 100) || null, tracks };
}

export async function resolveSpotify(link, options = {}) {
  const fetchImpl = options.fetch ?? fetch;
  const response = await fetchImpl(`https://open.spotify.com/embed/${link.kind}/${link.id}`, {
    headers: { "User-Agent": "Mozilla/5.0", "Accept-Language": "fr-FR,fr;q=0.9" },
    signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
    redirect: "error",
  }).catch(() => null);
  if (!response?.ok) throw new Error("Spotify ne répond pas pour ce lien. Vérifie qu'il est public, ou réessaie.");
  const html = (await response.text()).slice(0, 3_000_000);
  const { name, tracks } = parseSpotifyEmbed(html);
  if (!tracks.length) throw new Error("Impossible de lire les titres de ce lien Spotify (privé, vide ou format changé).");
  return {
    name: name ?? "Spotify",
    // Le son vient de YouTube : chaque morceau est cherché au moment de le jouer.
    tracks: tracks.map((track) => ({ title: track.title, artist: track.artist, url: track.query, duration: track.duration, resolveOnPlay: true, source: "Spotify → YouTube" })),
  };
}

/** Lien de playlist (YouTube ou Spotify) : { name, tracks } ; null si ce n'est pas une playlist. */
export async function resolveMusicCollection(input, options = {}) {
  const link = classifyMusicLink(input);
  if (!link) return null;
  if (link.type === "youtube-playlist") return resolveYoutubePlaylist(link.url, options);
  return resolveSpotify(link, options);
}

// ─── /play sans lien : éviter de lancer un résultat ambigu (mission 06) ──────────
const FILLER = new Set(["the", "a", "an", "le", "la", "les", "de", "des", "du", "et", "and", "feat", "ft", "official", "video", "clip", "audio", "lyrics", "paroles"]);
function tokens(text) {
  return String(text ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((word) => word.length >= 2 && !FILLER.has(word));
}
function coverage(queryTokens, result) {
  const haystack = new Set(tokens(`${result?.title ?? ""} ${result?.channel ?? ""}`));
  return queryTokens.filter((word) => haystack.has(word)).length / queryTokens.length;
}

/**
 * Pur. Le premier résultat est-il un choix évident ? Oui s'il contient tous les mots utiles
 * de la recherche et que le deuxième ne les contient pas tous. Une recherche d'un seul mot
 * (« jul », « daft ») est toujours jugée ambiguë dès qu'il y a plusieurs résultats.
 */
export function isClearMusicMatch(query, results) {
  if (!Array.isArray(results) || results.length === 0) return false;
  if (results.length === 1) return true;
  const words = [...new Set(tokens(query))];
  if (words.length < 2) return false;
  return coverage(words, results[0]) === 1 && coverage(words, results[1]) < 1;
}

export function musicPlayPickEnabled(env = process.env) {
  return String(env.PND_MUSIC_PLAY_PICK ?? "on").trim().toLowerCase() !== "off";
}
