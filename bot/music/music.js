import { DATA_DIR, dataPath } from "../data-dir.js";
import {
  EmbedBuilder, PermissionFlagsBits, ChannelType
} from "discord.js";
import {
  joinVoiceChannel, createAudioPlayer, createAudioResource,
  AudioPlayerStatus, NoSubscriberBehavior, VoiceConnectionStatus, StreamType,
  entersState
} from "@discordjs/voice";
import { readFile, writeFile, rename, mkdir } from "node:fs/promises";
import {
  assertSameVoice,
  pauseAction,
} from "./music-policy.js";
import {
  advancePlayback,
  awaitVoiceReady,
  scheduleConfiguredRadioRetry,
} from "./music-engine.js";
import { openAuthorizedAudioStream } from "./audio-source.js";
import { autoplaySearch, classifyMusicLink, isClearMusicMatch, musicPlayPickEnabled, resolveMusicCollection, resolveMusicInput, searchMusic } from "./music-resolver.js";
import { randomUUID } from "node:crypto";
import { normalizeAudioHost, validateAudioUrl } from "./audio-source-policy.js";
import { brandEmbed } from "../theme.js";
import { isBlindTestRunning } from "../features/blindtest.js";
import { isTtsRunning } from "../features/tts.js";
import { AUDIO_FILTERS, DJ_COMMANDS, FILTER_LABELS, LIKED_PLAYLIST, addToPlaylist, createVoteSkip, deletePlaylist, djRoleId, isDj, listPlaylists, loadPlaylist, savePlaylist, removeFromPlaylist, setDjRole, toggleLike } from "./music-extras.js";
import { LOOP_LABELS, buildMusicPanel, plain, playlistMenus, queueText } from "./music-panel.js";

const voteSkip = createVoteSkip();

const queues = new Map();
const commandActivity = new Map();
const radioReconnectTimers = new Map();
const radioConfigFile = dataPath("radio-config.json");
let radioConfigs;
let radioWrite = Promise.resolve();
const MAX_TRACKS_PER_GUILD = 100;

function enforceMusicCooldown(guildId, userId) {
  const now = Date.now();
  const key = `${guildId}:${userId}`;
  const previous = commandActivity.get(key) ?? 0;
  if (now - previous < 1_500) throw new Error("Attends un instant avant de relancer une commande musicale.");
  commandActivity.set(key, now);
  if (commandActivity.size > 2_000) {
    for (const [entry, at] of commandActivity) if (now - at > 60_000) commandActivity.delete(entry);
  }
}


function stateFor(guildId) {
  if (!queues.has(guildId)) {
    const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
    const state = {
      guildId, player, connection: null, queue: [], current: null,
      textChannel: null, volume: 0.5, loop: "off", panelMessage: null,
      advancing: false, filterKey: "aucun",
    };
    player.on(AudioPlayerStatus.Idle, () => { void advance(state); });
    player.on("error", (error) => {
      console.error("[music] Erreur de lecture:", error.message);
      if (!state.radio) void state.textChannel?.send("⚠️ Une erreur est survenue pendant la lecture. Je passe au titre suivant.").catch(() => {});
      void advance(state);
    });
    queues.set(guildId, state);
  }
  return queues.get(guildId);
}

async function loadRadioConfigs() {
  if (radioConfigs) return radioConfigs;
  try { radioConfigs = JSON.parse(await readFile(radioConfigFile, "utf8")); }
  catch (error) { if (error.code !== "ENOENT") throw error; radioConfigs = {}; }
  return radioConfigs;
}

async function saveRadioConfigs() {
  const contents = JSON.stringify(radioConfigs, null, 2);
  const write = radioWrite.catch(() => {}).then(async () => {
    await mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
    const tmp = dataPath("radio-config.tmp");
    await writeFile(tmp, contents, { mode: 0o600 });
    await rename(tmp, radioConfigFile);
  });
  radioWrite = write;
  await write;
}


async function allowedAudioHosts(guildId) {
  const configs = await loadRadioConfigs();
  return Array.isArray(configs[guildId]?.allowedHosts) ? configs[guildId].allowedHosts : [];
}

/**
 * Pur : file de la radio à partir des titres d'une playlist (YouTube ou Spotify). Mélange
 * optionnel (Fisher-Yates) ; chaque titre est résolu au moment d'être joué.
 */
export function radioQueueFromPlaylist(tracks, { shuffle = false, random = Math.random } = {}) {
  const queue = (Array.isArray(tracks) ? tracks : []).map((track) => ({ ...track, requesterId: "radio" }));
  if (shuffle) {
    for (let i = queue.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [queue[i], queue[j]] = [queue[j], queue[i]];
    }
  }
  return queue;
}

// Dernière liste de titres lue avec succès, par playlist de radio. Si YouTube refuse de relire la
// playlist (blocage passager du serveur), la radio rejoue cette liste au lieu de s'arrêter.
const radioPlaylistCache = new Map();

/**
 * Pur (dépendances injectées) : relit la playlist ; en cas d'échec, reprend la dernière liste connue
 * (remélangée si demandé). Sans liste connue, l'erreur remonte.
 */
export async function loadRadioPlaylist(config, { load, cache = radioPlaylistCache, random = Math.random } = {}) {
  const key = String(config?.playlistUrl ?? "");
  try {
    const collection = await load(key);
    if (!collection?.tracks?.length) throw new Error("La playlist de la radio est vide ou privée.");
    cache.set(key, collection.tracks);
    return { tracks: radioQueueFromPlaylist(collection.tracks, { shuffle: Boolean(config.shuffle), random }), fromCache: false };
  } catch (error) {
    const known = cache.get(key);
    if (!known?.length) throw error;
    return { tracks: radioQueueFromPlaylist(known, { shuffle: Boolean(config.shuffle), random }), fromCache: true };
  }
}

/** Titres de la radio : flux HTTPS direct, ou playlist relue à chaque tour (nouveaux titres pris en compte). */
async function radioTracks(config) {
  if (config.playlistUrl) {
    const { tracks, fromCache } = await loadRadioPlaylist(config, { load: (url) => resolveMusicCollection(url) });
    if (fromCache) console.error("[radio] playlist_reload_failed_using_cache");
    return tracks;
  }
  return resolveInput(config.streamUrl, config.allowedHosts).map((track) => ({ ...track, requesterId: "radio" }));
}

// Radio playlist : après plusieurs titres illisibles d'affilée (moteur YouTube en panne…), on
// ralentit au lieu d'enchaîner les tentatives en boucle.
/** Pur : cause lisible d'un échec de lecture, sans lien (les URL de flux sont signées) ni détail technique long. */
/** Pur : position de reprise (secondes) ; 0 si inconnue ou trop près de la fin. */
export function resumePosition(elapsedSeconds, durationSeconds = 0) {
  const elapsed = Math.floor(Number(elapsedSeconds));
  if (!Number.isFinite(elapsed) || elapsed < 1) return 0;
  const duration = Number(durationSeconds);
  if (Number.isFinite(duration) && duration > 0 && elapsed >= duration - 2) return 0;
  return elapsed;
}

/** Codes internes du lecteur → phrase lisible (jamais le code brut dans Discord). */
const AUDIO_FAILURE_TEXT = Object.freeze({
  audio_source_content_type: "la source n'envoie pas un format audio lisible",
  audio_source_http_status: "la source a refusé l'accès au flux",
  audio_source_timeout: "la source ne répond pas",
  audio_stream_failed: "le flux s'est interrompu",
  audio_hls_encrypted: "ce morceau est protégé (flux chiffré)",
  audio_hls_host: "le flux renvoie vers une adresse non autorisée",
  audio_hls_invalid: "la liste du flux est illisible",
  audio_hls_too_long: "le flux est trop long",
  audio_hls_too_large: "le flux est trop volumineux",
  audio_hls_failed: "le flux découpé n'a pas pu être lu",
});

export function trackFailureCause(error) {
  const code = String(error?.message ?? "").trim();
  if (AUDIO_FAILURE_TEXT[code]) return AUDIO_FAILURE_TEXT[code];
  // Jamais de chemin du serveur ni de pile d'appels dans Discord.
  if (/cannot find module|require stack/i.test(code)) return "un composant audio manque sur le serveur du bot (préviens le staff)";
  const text = String(error?.message ?? "")
    .replace(/\s*Require stack:[\s\S]*$/i, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/(?:\/[\w.@-]+){2,}\/?/g, "").replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "");
  return text ? text.slice(0, 160) : "";
}

export const RADIO_FAILURE_PAUSE = Object.freeze({ consecutive: 5, delayMs: 60_000 });

function resolveInput(input, allowedHosts = []) {
  const url = validateAudioUrl(input, allowedHosts);
  return [{
    title: url.hostname,
    url: url.toString(),
    duration: 0,
    thumbnail: null,
    source: "Flux HTTPS autorisé",
  }];
}

/** Vue du panneau : position atteinte comprise (reprise après volume ou effet). */
function panelView(state) {
  const resource = state?.player?.state?.resource;
  return {
    track: state?.current ?? null,
    queue: state?.queue ?? [],
    volume: state?.volume ?? 0.5,
    loop: state?.loop ?? "off",
    filterLabel: state?.filterKey && state.filterKey !== "aucun" ? FILTER_LABELS[state.filterKey] : null,
    paused: state?.player?.state?.status === AudioPlayerStatus.Paused,
    radio: Boolean(state?.radio),
    elapsed: (state?.currentOffset ?? 0) + (resource?.playbackDuration ?? 0) / 1000,
  };
}

function buildPanel(state) {
  return buildMusicPanel(panelView(state));
}

async function updatePanel(state) {
  if (!state.panelMessage) return;
  await state.panelMessage.edit(buildPanel(state)).catch(() => { state.panelMessage = null; });
}

async function connectChannel(guild, channel, textChannel) {
  if (isBlindTestRunning(guild.id)) throw new Error("Un blind test est en cours : la musique reprendra après la partie.");
  if (isTtsRunning(guild.id)) throw new Error("La lecture vocale est active : `/lecture desactiver` avant de lancer la musique.");
  if (!channel || channel.type !== ChannelType.GuildVoice) {
    throw new Error("La musique demande un salon vocal classique, pas un salon Stage.");
  }
  const me = await guild.members.fetchMe();
  const perms = channel.permissionsFor(me);
  if (!perms?.has([PermissionFlagsBits.Connect, PermissionFlagsBits.Speak])) {
    throw new Error("Il me faut les permissions **Se connecter** et **Parler** dans ce vocal.");
  }
  const state = stateFor(guild.id);
  if (state.connection && state.connection.joinConfig.channelId !== channel.id) {
    const old = state.connection;
    old.destroy();
    state.connection = null;
  }
  if (!state.connection) {
    state.connection = joinVoiceChannel({
      channelId: channel.id, guildId: guild.id,
      adapterCreator: guild.voiceAdapterCreator, selfDeaf: true,
    });
    const connection = state.connection;
    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
      } catch {
        if (state.connection === connection) state.connection = null;
        connection.destroy();
        if (state.radio) {
          const config = state.radio;
          setTimeout(() => {
            if (state.radio !== config) return;
            void startRadioWithRetry(guild, config).catch((error) => {
              console.error("[radio] Reconnexion impossible:", error.message);
            });
          }, 10_000).unref?.();
        } else {
          // Bot sorti du vocal (déconnecté ou expulsé) : la file ne doit pas défiler dans le vide.
          state.queue = [];
          state.current = null;
          state.player.stop(true);
          void updatePanel(state);
        }
      }
    });
    state.connection.subscribe(state.player);
  }
  const connection = state.connection;
  await awaitVoiceReady(state, connection, () =>
    entersState(connection, VoiceConnectionStatus.Ready, 20_000),
  );
  state.textChannel = textChannel;
  return state;
}

async function connectMember(member, textChannel) {
  const channel = member.voice.channel;
  if (!channel || ![ChannelType.GuildVoice, ChannelType.GuildStageVoice].includes(channel.type)) {
    throw new Error("Rejoins un salon vocal avant de lancer la musique.");
  }
  return connectChannel(member.guild, channel, textChannel);
}

async function playTrack(state, track, { seekSeconds = 0 } = {}) {
  const resolved = track?.resolveOnPlay ? await resolveMusicInput(track.url, { fallbackTitle: track.title }) : track;
  const playable = { ...resolved, ...(track?.requesterId ? { requesterId: track.requesterId } : {}) };
  const hosts = playable.allowedMediaHost ? [playable.allowedMediaHost] : await allowedAudioHosts(state.guildId);
  const stream = await openAuthorizedAudioStream(playable.url, hosts, {
    audioFilter: AUDIO_FILTERS[state.filterKey] ?? null,
    headers: playable.httpHeaders,
    // Volume appliqué par FFmpeg (décision 126) : pas de décodage Opus dans Node.
    volume: state.volume,
    seekSeconds: state.radio ? 0 : seekSeconds,
  });
  const resource = createAudioResource(stream.stream, {
    inputType: StreamType.OggOpus,
    inlineVolume: false,
    metadata: playable,
  });
  resource.playStream.once("close", stream.stop);
  state.currentOffset = state.radio ? 0 : seekSeconds;
  state.current = playable;
  state.player.play(resource);
  await updatePanel(state);
}

async function advance(state) {
  return advancePlayback(state, {
    playTrack: (track) => playTrack(state, track),
    reloadRadio: () => radioTracks(state.radio),
    notify: async (event, track, error = null) => {
      if (event === "track_started") {
        state.radioFailures = 0;
        // Radio : le panneau affiche le titre en cours (pas un message par titre, 24 h sur 24).
        if (state.radio) return;
        await state.textChannel?.send({ content: `▶️ Lecture : **${plain(track.title, 200)}**`, allowedMentions: { parse: [] } }).catch(() => {});
      } else if (event === "track_failed") {
        state.radioFailures = (state.radioFailures ?? 0) + 1;
        if (state.radio && state.radioFailures > RADIO_FAILURE_PAUSE.consecutive) return;
        const cause = trackFailureCause(error);
        await state.textChannel?.send({ content: `⚠️ Impossible de lire **${track.title}**${cause ? ` : ${cause}` : ""}. Je passe au suivant.`, allowedMentions: { parse: [] } }).catch(() => {});
      } else {
        await state.textChannel?.send("⚠️ Radio en pause : impossible de rouvrir le flux audio. Nouvelle tentative dans 30 secondes.").catch(() => {});
      }
    },
    updatePanel: () => updatePanel(state),
    autoplay: state.loop === "auto" ? (previous) => autoplayNext(state, previous) : null,
    log: (event) => console.error(`[music] ${event}`),
    scheduleAdvance: () => {
      if (state.radio && (state.radioFailures ?? 0) >= RADIO_FAILURE_PAUSE.consecutive) {
        const radioConfig = state.radio;
        if (state.radioFailures === RADIO_FAILURE_PAUSE.consecutive) {
          void state.textChannel?.send("⚠️ Radio : plusieurs titres illisibles d'affilée. Pause d'une minute avant de continuer.").catch(() => {});
        }
        setTimeout(() => { if (state.radio === radioConfig) void advance(state); }, RADIO_FAILURE_PAUSE.delayMs).unref?.();
        return;
      }
      queueMicrotask(() => void advance(state));
    },
    scheduleRadioRetry: () => {
      const radioConfig = state.radio;
      setTimeout(() => {
        if (state.radio === radioConfig) void advance(state);
      }, 30_000).unref?.();
    },
  });
}

async function startRadio(guild, config, preloadedPlaylist = null) {
  const state = stateFor(guild.id);
  state.radio = config;
  cancelRadioReconnect(guild.id);
  const channel = await guild.channels.fetch(config.voiceChannelId);
  if (!channel || channel.type !== ChannelType.GuildVoice) throw new Error("Le salon radio configuré n’existe pas ou n’est pas un vocal classique.");
  const textChannel = config.textChannelId ? await guild.channels.fetch(config.textChannelId).catch(() => null) : null;
  const streamTracks = preloadedPlaylist ?? await radioTracks(config);
  if (!streamTracks.length) throw new Error("Aucune source de flux audio configurée.");
  await connectChannel(guild, channel, textChannel?.isTextBased() ? textChannel : null);
  state.loop = "off";
  state.queue = streamTracks.map((track) => ({ ...track, requesterId: "radio" }));
  state.current = null;
  state.radioFailures = 0;
  await advance(state);
  // Un seul panneau radio (❤️ J'aime, playlists, à suivre), réutilisé aux reconnexions.
  if (!state.panelMessage && state.textChannel) {
    state.panelMessage = await state.textChannel.send(buildPanel(state)).catch(() => null);
  }
  return state;
}

function scheduleRadioReconnect(guild, state, config) {
  if (radioReconnectTimers.has(guild.id)) return;
  scheduleConfiguredRadioRetry(state, config, (callback, delay) => {
    const timer = setTimeout(callback, delay);
    radioReconnectTimers.set(guild.id, timer);
    timer.unref?.();
  }, (isCurrent) => {
    radioReconnectTimers.delete(guild.id);
    if (!isCurrent) return;
    void startRadioWithRetry(guild, config).catch((error) => {
      console.error("[radio] Nouvelle tentative de reconnexion impossible:", error.message);
    });
  });
}

async function startRadioWithRetry(guild, config, preloadedPlaylist = null) {
  try {
    return await startRadio(guild, config, preloadedPlaylist);
  } catch (error) {
    const state = queues.get(guild.id);
    if (state?.radio === config) scheduleRadioReconnect(guild, state, config);
    throw error;
  }
}

function cancelRadioReconnect(guildId) {
  const timer = radioReconnectTimers.get(guildId);
  if (timer) clearTimeout(timer);
  radioReconnectTimers.delete(guildId);
}

export async function startConfiguredRadios(client) {
  const configs = await loadRadioConfigs();
  let started = 0;
  for (const [guildId, config] of Object.entries(configs)) {
    if (!config?.voiceChannelId || (!config?.streamUrl && !config?.playlistUrl)) continue;
    const guild = client.guilds.cache.get(guildId);
    if (!guild) continue;
    try {
      await startRadioWithRetry(guild, config);
      started++;
    } catch (error) {
      console.error(`[radio] Démarrage impossible pour le serveur ${guildId}:`, error.message);
    }
  }
  return started;
}

// Stations prêtes à l'emploi (flux HTTPS publics de Radio France) : `/radio station`.
export const RADIO_STATIONS = Object.freeze({
  fip: { label: "FIP", url: "https://icecast.radiofrance.fr/fip-midfi.mp3" },
  "fip-rock": { label: "FIP Rock", url: "https://icecast.radiofrance.fr/fiprock-midfi.mp3" },
  "fip-jazz": { label: "FIP Jazz", url: "https://icecast.radiofrance.fr/fipjazz-midfi.mp3" },
  "fip-groove": { label: "FIP Groove", url: "https://icecast.radiofrance.fr/fipgroove-midfi.mp3" },
  "fip-electro": { label: "FIP Electro", url: "https://icecast.radiofrance.fr/fipelectro-midfi.mp3" },
  mouv: { label: "Mouv'", url: "https://icecast.radiofrance.fr/mouv-midfi.mp3" },
  franceinter: { label: "France Inter", url: "https://icecast.radiofrance.fr/franceinter-midfi.mp3" },
});

export async function handleRadioMessage(message) {
  if (!message.guild || !message.member) return false;
  const parts = message.content.trim().split(/\s+/);
  if (parts[0]?.toLowerCase() !== "=radio") return false;
  const action = (parts[1] ?? "status").toLowerCase();
  try {
    const configs = await loadRadioConfigs();
    const config = configs[message.guild.id];
    const state = queues.get(message.guild.id);
    if (action === "status") {
      if (!config?.streamUrl && !config?.playlistUrl) await message.reply({ content: "📻 Radio non configurée. Un administrateur peut lancer une playlist 24/7 avec `/radio playlist`, une station avec `/radio station`, ou un flux direct avec `/radio set`.", allowedMentions: { parse: [] } });
      else {
        const source = config.playlistUrl ? `playlist 24/7${config.shuffle ? " (mélangée)" : ""}${state?.radio && state.current?.title ? ` · en cours : **${state.current.title}**` : ""}` : "flux autorisé configuré";
        await message.reply({ content: `📻 Radio ${state?.radio ? "active" : "arrêtée"} · <#${config.voiceChannelId}> · ${source}.`, allowedMentions: { parse: [] } });
      }
      return true;
    }
    if (!adminRadio(message.member)) throw new Error("La configuration de la radio est réservée aux administrateurs ou à la permission Gérer le serveur.");
    if (action === "host-add" || action === "host-remove") {
      const host = normalizeAudioHost(parts[2]);
      const current = configs[message.guild.id] ?? { allowedHosts: [] };
      const hosts = new Set(Array.isArray(current.allowedHosts) ? current.allowedHosts : []);
      if (action === "host-add") hosts.add(host);
      else hosts.delete(host);
      configs[message.guild.id] = { ...current, allowedHosts: [...hosts], updatedAt: Date.now() };
      radioConfigs = configs;
      await saveRadioConfigs();
      await message.reply({ content: `✅ Hôte ${action === "host-add" ? "autorisé" : "retiré"} : **${host}**.`, allowedMentions: { parse: [] } });
    } else if (action === "host-list") {
      const hosts = Array.isArray(config?.allowedHosts) ? config.allowedHosts : [];
      await message.reply({ content: hosts.length ? `Hôtes audio autorisés : ${hosts.map((host) => `\`${host}\``).join(", ")}` : "Aucun hôte audio n’est autorisé.", allowedMentions: { parse: [] } });
    } else if (action === "set" || action === "station") {
      const channelId = message.mentions.channels.first()?.id ?? parts[2]?.match(/^<#(\d{5,25})>$/)?.[1] ?? parts[2];
      let streamUrl = parts.slice(3).join(" ");
      if (action === "station") {
        const preset = RADIO_STATIONS[String(parts[3] ?? "").toLowerCase()];
        if (!preset) throw new Error(`Stations : ${Object.keys(RADIO_STATIONS).join(", ")}. Exemple : \`=radio station #salon fip\`.`);
        streamUrl = preset.url;
        const host = new URL(preset.url).hostname;
        const allowed = new Set(Array.isArray(config?.allowedHosts) ? config.allowedHosts : []);
        if (!allowed.has(host)) { allowed.add(host); configs[message.guild.id] = { ...(config ?? {}), allowedHosts: [...allowed] }; }
      }
      const configNow = configs[message.guild.id] ?? config;
      if (!/^\d{5,25}$/.test(channelId ?? "")) throw new Error("Utilisation : `=radio set #salon https://audio.example.org/stream` ou `=radio station #salon fip`.");
      const hosts = Array.isArray(configNow?.allowedHosts) ? configNow.allowedHosts : [];
      const track = resolveInput(streamUrl, hosts)[0];
      const channel = await message.guild.channels.fetch(channelId).catch(() => null);
      if (!channel || channel.type !== ChannelType.GuildVoice) throw new Error("Choisis un salon vocal classique de ce serveur.");
      const { playlistUrl: _oldPlaylist, shuffle: _oldShuffle, ...base } = configNow ?? {};
      configs[message.guild.id] = { ...base, allowedHosts: hosts, voiceChannelId: channel.id, streamUrl: track.url, textChannelId: message.channel.id, updatedAt: Date.now() };
      radioConfigs = configs;
      await saveRadioConfigs();
      await startRadioWithRetry(message.guild, configs[message.guild.id], [track]);
      await message.reply({ content: `✅ Radio lancée dans **${channel.name}**. Le flux reprendra après une interruption et au redémarrage du bot.`, allowedMentions: { parse: [] } });
    } else if (action === "playlist") {
      const channelId = message.mentions.channels.first()?.id ?? parts[2]?.match(/^<#(\d{5,25})>$/)?.[1] ?? parts[2];
      const link = String(parts[3] ?? "");
      const shuffle = /^(melange|mélange|shuffle|oui)$/i.test(String(parts[4] ?? ""));
      if (!/^\d{5,25}$/.test(channelId ?? "") || !link) throw new Error("Utilisation : `/radio playlist salon:#vocal lien:<playlist YouTube ou Spotify>`.");
      if (!classifyMusicLink(link)) throw new Error("Donne un lien de playlist YouTube (avec `list=`) ou une playlist/un album Spotify.");
      const channel = await message.guild.channels.fetch(channelId).catch(() => null);
      if (!channel || channel.type !== ChannelType.GuildVoice) throw new Error("Choisis un salon vocal classique de ce serveur.");
      const { streamUrl: _oldStream, ...base } = configs[message.guild.id] ?? {};
      const next = { ...base, allowedHosts: Array.isArray(base.allowedHosts) ? base.allowedHosts : [], voiceChannelId: channel.id, playlistUrl: link, shuffle, textChannelId: message.channel.id, updatedAt: Date.now() };
      const tracks = await radioTracks(next);
      configs[message.guild.id] = next;
      radioConfigs = configs;
      await saveRadioConfigs();
      await startRadioWithRetry(message.guild, next, tracks);
      await message.reply({ content: `✅ Radio 24/7 lancée dans **${channel.name}** : ${tracks.length} titre(s)${shuffle ? ", mélangés à chaque tour" : ""}. La playlist reprend du début à la fin, est relue à chaque tour (nouveaux titres inclus) et redémarre avec le bot.`, allowedMentions: { parse: [] } });
    } else if (action === "start") {
      if (!config?.streamUrl && !config?.playlistUrl) throw new Error("Configure d’abord la radio avec `/radio playlist`, `/radio station` ou `/radio set`.");
      await startRadioWithRetry(message.guild, config);
      await message.reply({ content: "✅ Radio démarrée.", allowedMentions: { parse: [] } });
    } else if (action === "stop") {
      cancelRadioReconnect(message.guild.id);
      if (state) {
        state.radio = null;
        state.queue = [];
        state.current = null;
        state.player.stop(true);
        state.connection?.destroy();
        state.connection = null;
      }
      await message.reply({ content: "⏹️ Radio arrêtée. Sa configuration est conservée pour le prochain démarrage.", allowedMentions: { parse: [] } });
    } else if (action === "clear") {
      cancelRadioReconnect(message.guild.id);
      delete configs[message.guild.id];
      radioConfigs = configs;
      await saveRadioConfigs();
      if (state?.radio) {
        state.radio = null;
        state.queue = [];
        state.current = null;
        state.player.stop(true);
        state.connection?.destroy();
        state.connection = null;
      }
      await message.reply({ content: "✅ Configuration radio supprimée et lecture arrêtée.", allowedMentions: { parse: [] } });
    } else {
      throw new Error("Commandes : `=radio status`, `=radio playlist`, `=radio station`, `=radio set`, `=radio host-add`, `=radio host-remove`, `=radio host-list`, `=radio start`, `=radio stop`, `=radio clear`.");
    }
  } catch (error) {
    await message.reply({ content: `❌ ${error.message}`, allowedMentions: { parse: [] } }).catch(() => {});
  }
  return true;
}

function adminRadio(member) {
  return member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageGuild);
}

function ensureSameVoice(message, state) {
  const userChannel = message.member?.voice.channelId;
  const botChannel = state.connection?.joinConfig.channelId;
  assertSameVoice(userChannel, botChannel);
}

/** Le volume est appliqué par FFmpeg : on relance le titre à la position atteinte. */
async function applyVolume(state, volume) {
  state.volume = Math.min(1, Math.max(0, Math.round(volume * 100) / 100));
  if (state.current && state.connection) {
    const elapsed = (state.currentOffset ?? 0) + (state.player.state.resource?.playbackDuration ?? 0) / 1000;
    await playTrack(state, state.current, { seekSeconds: resumePosition(elapsed, state.current.duration) });
  }
  await updatePanel(state);
}

function parseVolume(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error("Le volume doit être compris entre 0 et 100.");
  return n / 100;
}

export async function handleMusicMessage(message) {
  if (!message.guild || !message.member) return false;
  const parts = message.content.trim().split(/\s+/);
  const command = parts[0]?.toLowerCase();
  const known = new Set([
    "=play", "=p", "=pause", "=resume", "=skip", "=stop", "=queue",
    "=nowplaying", "=np", "=volume", "=vol", "=loop", "=shuffle",
    "=clearqueue", "=remove", "=join", "=leave", "=musicpanel", "=search", "=recherche",
  ]);
  if (!known.has(command)) return false;

  try {
    enforceMusicCooldown(message.guild.id, message.author.id);
    const input = message.content.trim().slice(parts[0].length).trim();
    let state = stateFor(message.guild.id);
    if (state.radio) throw new Error("La radio 24/7 est active sur ce serveur. Un administrateur doit utiliser `=radio stop` avant les commandes musicales.");
    if (DJ_COMMANDS.has(command) && !isDj(message.member)) throw new Error("Cette commande est réservée au rôle DJ (ou au staff).");

    if (command === "=play" || command === "=p") {
      if (!input) throw new Error("Utilisation : `=play <titre, lien YouTube/SoundCloud/Spotify ou playlist>`.");
      if (input.length > 500) throw new Error("La recherche ne peut pas dépasser 500 caractères.");
      await message.channel.sendTyping?.();
      // Playlist YouTube ou lien Spotify : tous les titres d'un coup ; sinon un titre (lien ou recherche).
      const collection = await resolveMusicCollection(input);
      // Recherche par titre : un résultat ambigu n'est jamais lancé tout seul, on propose le choix.
      let chosen = null;
      if (!collection && !/^https?:\/\//i.test(input) && musicPlayPickEnabled()) {
        const results = await searchMusic(input).catch(() => null);
        if (results?.length && !isClearMusicMatch(input, results)) {
          await offerMusicPicks(message, input, results);
          return true;
        }
        if (results?.length) chosen = results[0];
      }
      // Titre connu (choix d'une recherche) : si YouTube bloque le serveur, même titre sur SoundCloud.
      const fallbackTitle = message.musicFallbackTitle ?? chosen?.title ?? null;
      const tracks = collection ? collection.tracks : [await resolveMusicInput(chosen?.url ?? input, fallbackTitle ? { fallbackTitle } : {})];
      state = await connectMember(message.member, message.channel);
      const room = MAX_TRACKS_PER_GUILD - state.queue.length - (state.current ? 1 : 0);
      if (room <= 0) throw new Error(`La file est pleine (${MAX_TRACKS_PER_GUILD} titres). Retire des titres ou vide la file.`);
      if (!collection && tracks.length > room) throw new Error(`La file est limitée à ${MAX_TRACKS_PER_GUILD} titres.`);
      const added = tracks.slice(0, room).map((track) => ({ ...track, requesterId: message.author.id }));
      state.queue.push(...added);
      if (state.player.state.status !== AudioPlayerStatus.Playing && state.player.state.status !== AudioPlayerStatus.Paused && !state.current) {
        await advance(state);
      }
      const panel = await message.channel.send(buildPanel(state));
      state.panelMessage = panel;
      await message.reply({
        content: collection
          ? `✅ Playlist **${collection.name.replace(/[*_`~|]/g, "")}** : **${added.length}** titre(s) ajouté(s)${added.length < tracks.length ? ` (file pleine : ${tracks.length - added.length} non ajouté(s))` : ""}.`
          : `✅ **${added.length}** titre(s) ajouté(s) à la file d'attente.`,
        allowedMentions: { parse: [] },
      });
      return true;
    }

    if (command === "=search" || command === "=recherche") {
      if (!input) throw new Error("Utilisation : `=recherche <titre>`.");
      await message.channel.sendTyping?.();
      const results = await searchMusic(input);
      if (!results.length) throw new Error("Aucun résultat pour cette recherche.");
      await offerMusicPicks(message, input, results);
      return true;
    }

    if (command === "=join") {
      state = await connectMember(message.member, message.channel);
      await message.reply("🔊 Je suis connecté à ton salon vocal.");
      return true;
    }
    if (command === "=leave" || command === "=stop") {
      if (state.connection) {
        ensureSameVoice(message, state);
        state.queue = [];
        state.current = null;
        state.loop = "off";
        state.player.stop(true);
        state.connection.destroy();
        state.connection = null;
      }
      await message.reply("⏹️ Lecture arrêtée et file vidée. J'ai quitté le vocal.");
      return true;
    }

    ensureSameVoice(message, state);
    if (command === "=pause") {
      if (!state.player.pause()) throw new Error("Aucune musique n'est en cours.");
      await message.reply("⏸️ Musique en pause.");
    } else if (command === "=resume") {
      if (!state.player.unpause()) throw new Error("Aucune musique en pause.");
      await message.reply("▶️ Lecture reprise.");
    } else if (command === "=skip") {
      if (!state.current) throw new Error("Aucune musique en cours.");
      const vote = skipVote(state, message.member);
      if (!vote.skip) {
        await message.reply(`🗳️ Vote pour passer : **${vote.votes}/${vote.needed}**. Il faut la majorité des auditeurs (ou un DJ).`);
        return true;
      }
      state.player.stop(true);
      await message.reply("⏭️ Musique passée.");
    } else if (command === "=queue") {
      await message.reply({
        embeds: [brandEmbed(new EmbedBuilder().setColor(0xe21d2f).setTitle("📜 File d'attente")
          .setDescription(queueText(panelView(state)))
          .setFooter({ text: `${state.queue.length} titre(s) en attente` }))],
        allowedMentions: { parse: [] },
      });
    } else if (command === "=nowplaying" || command === "=np") {
      if (!state.current) throw new Error("Aucune musique en cours.");
      await message.reply({ embeds: [buildPanel(state).embeds[0]] });
    } else if (command === "=volume" || command === "=vol") {
      if (!input) throw new Error("Utilisation : `=volume 50` (0 à 100).");
      await applyVolume(state, parseVolume(input));
      await message.reply(`🔊 Volume réglé à **${Math.round(state.volume * 100)} %**.`);
    } else if (command === "=loop") {
      const modes = ["off", "track", "queue", "auto"];
      const requested = input.toLowerCase();
      if (requested) {
        if (!modes.includes(requested)) throw new Error("Utilisation : `/loop` avec Désactivée, Titre, File ou Auto.");
        state.loop = requested;
      } else {
        state.loop = modes[(modes.indexOf(state.loop) + 1) % modes.length];
      }
      await updatePanel(state);
      await message.reply(state.loop === "auto" ? "🔁 Lecture automatique : quand la file est vide, je lance un titre proche du dernier." : `🔁 Répétition : **${LOOP_LABELS[state.loop]}**.`);
    } else if (command === "=shuffle") {
      for (let i = state.queue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [state.queue[i], state.queue[j]] = [state.queue[j], state.queue[i]];
      }
      await updatePanel(state);
      await message.reply("🔀 File mélangée.");
    } else if (command === "=clearqueue") {
      state.queue = [];
      await updatePanel(state);
      await message.reply("🧹 File d'attente vidée.");
    } else if (command === "=remove") {
      const index = Number(input) - 1;
      if (!Number.isInteger(index) || index < 0 || index >= state.queue.length) throw new Error("Indique le numéro d'un titre dans `=queue`.");
      const [removed] = state.queue.splice(index, 1);
      await updatePanel(state);
      await message.reply(`🗑️ **${removed.title}** retiré de la file.`);
    } else if (command === "=musicpanel") {
      const panel = await message.channel.send(buildPanel(state));
      state.panelMessage = panel;
    }
    return true;
  } catch (error) {
    await message.reply({ content: `❌ ${error.message}`, allowedMentions: { parse: [] } }).catch(() => {});
    return true;
  }
}

const searchPicks = new Map(); // token -> { results, userId, guildId, channel, expiresAt }

/** Pur : texte et boutons du choix parmi les résultats d'une recherche. */
export function musicPicksPayload(input, results, token) {
  const strip = (text) => String(text ?? "").replace(/[*_`~|]/g, "");
  const fmt = (s) => (s == null ? "" : ` (${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")})`);
  return {
    content: `🔎 **Résultats pour « ${strip(input.slice(0, 80))} »** — choisis un numéro (2 min) :\n${results.map((r, i) => `**${i + 1}.** ${strip(r.title)}${r.channel ? ` · ${strip(r.channel)}` : ""}${fmt(r.duration)}`).join("\n")}`,
    components: [{ type: 1, components: results.map((_, i) => ({ type: 2, style: 1, label: String(i + 1), custom_id: `musicpick:${token}:${i}` })) }],
    allowedMentions: { parse: [] },
  };
}

async function offerMusicPicks(message, input, results) {
  const token = randomUUID().slice(0, 8);
  searchPicks.set(token, { results, userId: message.author.id, guildId: message.guild.id, channel: message.channel, expiresAt: Date.now() + 2 * 60_000 });
  for (const [key, pick] of searchPicks) if (pick.expiresAt < Date.now()) searchPicks.delete(key);
  await message.reply(musicPicksPayload(input, results, token));
}

/** Button "1…5" under a search: queues the chosen result as if =play <url> was typed. */
export async function handleMusicPick(interaction) {
  if (!interaction.isButton?.() || !String(interaction.customId ?? "").startsWith("musicpick:")) return false;
  const [, token, index] = interaction.customId.split(":");
  const pick = searchPicks.get(token);
  if (!pick || pick.expiresAt < Date.now()) { searchPicks.delete(token); await interaction.reply({ content: "⌛ Recherche expirée : relance `/music recherche`.", ephemeral: true }).catch(() => {}); return true; }
  if (interaction.user.id !== pick.userId) { await interaction.reply({ content: "⛔ Ce choix appartient à celui qui a lancé la recherche.", ephemeral: true }).catch(() => {}); return true; }
  const result = pick.results[Number(index)];
  if (!result) return true;
  searchPicks.delete(token);
  await interaction.update({ content: `🎵 Choisi : **${result.title.replace(/[*_`~|]/g, "")}**`, components: [], allowedMentions: { parse: [] } }).catch(() => {});
  const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member) return true;
  await handleMusicMessage({
    guild: interaction.guild, member, author: interaction.user, channel: pick.channel,
    content: `=play ${result.url}`,
    musicFallbackTitle: String(result.title ?? "").slice(0, 200) || null,
    reply: (payload) => pick.channel.send(typeof payload === "string" ? { content: payload, allowedMentions: { parse: [] } } : { ...payload, allowedMentions: { parse: [] } }),
  });
  return true;
}

/** Charge une playlist enregistrée du membre dans la file (et lance la lecture si rien ne joue). */
async function queueSavedPlaylist(member, textChannel, name) {
  const state = queues.get(member.guild.id);
  if (state?.radio) throw new Error("La radio 24/7 est active : un administrateur doit l'arrêter avant de lancer une playlist.");
  const tracks = loadPlaylist(member.guild.id, member.id, name);
  const ready = await connectMember(member, textChannel);
  const room = MAX_TRACKS_PER_GUILD - ready.queue.length - (ready.current ? 1 : 0);
  const added = tracks.slice(0, Math.max(0, room)).map((t) => ({ ...t, requesterId: member.id }));
  if (!added.length) throw new Error("La file d'attente est pleine.");
  ready.queue.push(...added);
  if (ready.player.state.status !== AudioPlayerStatus.Playing && ready.player.state.status !== AudioPlayerStatus.Paused && !ready.current) await advance(ready);
  else await updatePanel(ready);
  if (!ready.panelMessage && textChannel?.send) ready.panelMessage = await textChannel.send(buildPanel(ready)).catch(() => null);
  return added.length;
}

const PERSONAL_ACTIONS = new Set(["like", "playlists", "queue"]);
const NEW_PLAYLIST_MODAL = Object.freeze({
  title: "Nouvelle playlist",
  custom_id: "musicpl:new",
  components: [{ type: 1, components: [{ type: 4, custom_id: "name", label: "Nom de la playlist", style: 1, min_length: 1, max_length: 40, required: true, placeholder: "Ex. : Soirée, Chill, Sport…" }] }],
});

/** Menus éphémères « Playlists » et fenêtre « Nouvelle playlist ». */
async function handleMusicPlaylistInteraction(interaction) {
  const id = String(interaction.customId ?? "");
  if (!interaction.guild) {
    await interaction.reply({ content: "Cette action s'utilise sur un serveur.", ephemeral: true }).catch(() => {});
    return true;
  }
  const choice = interaction.isStringSelectMenu?.() ? String(interaction.values?.[0] ?? "") : "";
  if (id === "musicpl:add" && choice === "new") {
    await interaction.showModal(NEW_PLAYLIST_MODAL).catch(() => {});
    return true;
  }
  await interaction.deferReply({ ephemeral: true });
  try {
    const guildId = interaction.guild.id;
    const userId = interaction.user.id;
    const state = queues.get(guildId);
    let text;
    if (id === "musicpl:new") {
      if (!state?.current) throw new Error("Plus aucune musique en cours à ajouter.");
      const added = addToPlaylist(guildId, userId, interaction.fields.getTextInputValue("name"), state.current);
      text = `✨ Playlist **${plain(added.name, 40)}** : **${plain(state.current.title, 80)}** ${added.added ? "ajouté" : "y était déjà"} (${added.count} titre(s)).`;
    } else {
      const name = choice.startsWith("pl:") ? choice.slice(3) : "";
      if (!name) throw new Error("Choix inconnu.");
      if (id === "musicpl:add") {
        if (!state?.current) throw new Error("Plus aucune musique en cours à ajouter.");
        const added = addToPlaylist(guildId, userId, name, state.current);
        text = added.added ? `➕ **${plain(state.current.title, 80)}** ajouté à **${plain(added.name, 40)}** (${added.count} titre(s)).` : `Déjà dans **${plain(added.name, 40)}**.`;
      } else if (id === "musicpl:play") {
        enforceMusicCooldown(guildId, userId);
        const member = await interaction.guild.members.fetch(userId);
        const count = await queueSavedPlaylist(member, interaction.channel, name);
        text = `▶️ **${plain(name, 40)}** : ${count} titre(s) ajouté(s) à la file.`;
      } else throw new Error("Menu inconnu.");
    }
    await interaction.editReply({ content: text, allowedMentions: { parse: [] } });
  } catch (error) {
    await interaction.editReply({ content: `❌ ${error.message}`, allowedMentions: { parse: [] } }).catch(() => {});
  }
  return true;
}

/** ❤️ J'aime, 📂 Playlists, 📜 File : pour chacun, sans être dans le vocal, radio comprise. */
async function handlePersonalMusicAction(interaction, action) {
  await interaction.deferReply({ ephemeral: true });
  try {
    const state = queues.get(interaction.guildId);
    if (action === "like") {
      if (!state?.current) throw new Error("Aucune musique en cours.");
      const result = toggleLike(interaction.guildId, interaction.user.id, state.current);
      await interaction.editReply({
        content: result.liked
          ? `❤️ **${plain(state.current.title, 80)}** ajouté à tes **${LIKED_PLAYLIST}** (${result.count}). Relance-les avec 📂 Playlists.`
          : `💔 **${plain(state.current.title, 80)}** retiré de tes **${LIKED_PLAYLIST}** (${result.count} restant(s)).`,
        allowedMentions: { parse: [] },
      });
    } else if (action === "queue") {
      await interaction.editReply({ content: `📜 **File d'attente**\n${queueText(panelView(state))}`, allowedMentions: { parse: [] } });
    } else {
      await interaction.editReply(playlistMenus(listPlaylists(interaction.guildId, interaction.user.id), { canAdd: Boolean(state?.current), liked: LIKED_PLAYLIST }));
    }
  } catch (error) {
    await interaction.editReply({ content: `❌ ${error.message}`, allowedMentions: { parse: [] } }).catch(() => {});
  }
  return true;
}

export async function handleMusicInteraction(interaction) {
  const id = String(interaction.customId ?? "");
  if (id.startsWith("musicpl:") && (interaction.isStringSelectMenu?.() || interaction.isModalSubmit?.())) return handleMusicPlaylistInteraction(interaction);
  if (!interaction.isButton?.() || !id.startsWith("music:")) return false;
  const requested = id.split(":")[1];
  if (!interaction.guildId) {
    await interaction.reply({ content: "Ce bouton s'utilise sur un serveur.", ephemeral: true }).catch(() => {});
    return true;
  }
  if (PERSONAL_ACTIONS.has(requested)) return handlePersonalMusicAction(interaction, requested);
  await interaction.deferReply({ ephemeral: true });
  try {
    enforceMusicCooldown(interaction.guildId, interaction.user.id);
    const state = queues.get(interaction.guildId);
    if (!state) throw new Error("Aucune session musicale active.");
    if (state.radio) throw new Error("La radio 24/7 est active; ses contrôles sont réservés aux administrateurs avec `=radio stop`.");
    const member = await interaction.guild.members.fetch(interaction.user.id);
    ensureSameVoice({ member }, state);
    const action = interaction.customId.split(":")[1];
    if (action === "pause") {
      if (pauseAction(state.player.state.status, AudioPlayerStatus.Paused) === "resume") {
        state.player.unpause();
      } else if (!state.player.pause()) throw new Error("Aucune musique en cours.");
    } else if (action === "skip") {
      if (!state.current) throw new Error("Aucune musique en cours.");
      const vote = skipVote(state, member);
      if (!vote.skip) {
        await interaction.editReply(`🗳️ Vote pour passer : **${vote.votes}/${vote.needed}**.`);
        return true;
      }
      state.player.stop(true);
    } else if (["stop", "loop", "shuffle", "volup", "voldown"].includes(action) && !isDj(member)) {
      throw new Error("Ce bouton est réservé au rôle DJ (ou au staff).");
    } else if (action === "stop") {
      state.queue = [];
      state.current = null;
      state.player.stop(true);
      state.connection?.destroy();
      state.connection = null;
    } else if (action === "loop") {
      state.loop = { off: "track", track: "queue", queue: "auto" }[state.loop] ?? "off";
    } else if (action === "shuffle") {
      for (let i = state.queue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [state.queue[i], state.queue[j]] = [state.queue[j], state.queue[i]];
      }
    } else if (action === "volup" || action === "voldown") {
      await applyVolume(state, state.volume + (action === "volup" ? 0.1 : -0.1));
      await interaction.editReply(`🔊 Volume : **${Math.round(state.volume * 100)} %**.`);
      return true;
    } else throw new Error("Bouton inconnu.");
    await updatePanel(state);
    await interaction.editReply("✅ Commande exécutée.");
  } catch (error) {
    await interaction.editReply(`❌ ${error.message}`).catch(() => {});
  }
  return true;
}

/**
 * Without a DJ role everyone skips at once (historical behaviour). With a DJ role:
 * DJs, staff and the person who asked for the track skip at once; the others vote
 * (majority of the humans listening).
 */
/** Loop mode "auto": a similar track (never one of the last 25 played). */
async function autoplayNext(state, previous) {
  const query = autoplaySearch(previous);
  if (!query || !state.connection) return null;
  state.autoplayHistory = [...(state.autoplayHistory ?? []), previous.webpageUrl, String(previous.title ?? "").toLowerCase()].filter(Boolean).slice(-50);
  const track = await resolveMusicInput(query, { rawSearch: true, exclude: new Set(state.autoplayHistory), timeoutMs: 45_000 });
  return { ...track, requesterId: "autoplay" };
}

function skipVote(state, member) {
  const now = { skip: true, votes: 1, needed: 1 };
  if (!djRoleId(state.guildId) || isDj(member) || state.current?.requesterId === member?.id) return now;
  const channel = member?.guild?.members?.me?.voice?.channel ?? member?.voice?.channel;
  const listeners = [...(channel?.members?.values?.() ?? [])].filter((m) => !m.user?.bot).map((m) => m.id);
  if (listeners.length <= 2) return now;
  return voteSkip.vote(state.guildId, state.current?.url ?? "current", member.id, listeners);
}

export const MUSIC_EXTRA_COMMANDS = new Set(["effet", "playlist", "dj"]);

/** /effet, /playlist, /dj (slash only). */
export async function handleMusicExtrasInteraction(interaction) {
  if (!interaction.isChatInputCommand?.() || !MUSIC_EXTRA_COMMANDS.has(interaction.commandName)) return false;
  await interaction.deferReply({ ephemeral: true });
  try {
    const guild = interaction.guild;
    if (!guild) throw new Error("Cette commande s'utilise sur un serveur.");
    const member = await guild.members.fetch(interaction.user.id);
    const state = stateFor(guild.id);
    let text;
    if (interaction.commandName === "dj") {
      const staff = member.id === guild.ownerId || member.permissions.has(PermissionFlagsBits.ManageGuild) || member.permissions.has(PermissionFlagsBits.Administrator);
      if (!staff) throw new Error("Réservé au staff (Gérer le serveur).");
      const role = interaction.options.getRole("role");
      setDjRole(guild.id, role?.id ?? null);
      text = role ? `🎧 Rôle DJ : <@&${role.id}>. Les autres membres votent pour passer un titre et ne peuvent pas arrêter la musique.` : "🎧 Rôle DJ retiré : tout le monde contrôle la musique.";
    } else if (interaction.commandName === "effet") {
      if (state.radio) throw new Error("Pas d'effet pendant la radio 24/7.");
      if (!isDj(member)) throw new Error("Les effets sont réservés au rôle DJ (ou au staff).");
      const key = interaction.options.getString("type", true);
      if (!(key in AUDIO_FILTERS)) throw new Error("Effet inconnu.");
      state.filterKey = key;
      if (state.current && state.connection) {
        ensureSameVoice({ member }, state);
        await playTrack(state, state.current);
        text = `🎛️ Effet **${FILTER_LABELS[key]}** appliqué (le titre reprend au début).`;
      } else text = `🎛️ Effet **${FILTER_LABELS[key]}** activé pour les prochains titres.`;
    } else {
      const sub = interaction.options.getSubcommand();
      if (sub === "liste") {
        const lists = listPlaylists(guild.id, member.id);
        text = `🎶 **Tes playlists**\n${lists.map((l) => `• **${l.name}** — ${l.count} titre(s)`).join("\n") || "Aucune. Enregistre la file avec `/playlist sauver` ou un titre avec `/playlist ajouter`."}`;
      } else if (sub === "supprimer") {
        text = deletePlaylist(guild.id, member.id, interaction.options.getString("nom", true)) ? "🗑️ Playlist supprimée." : "❌ Playlist introuvable.";
      } else if (sub === "ajouter") {
        const added = addToPlaylist(guild.id, member.id, interaction.options.getString("nom"), state.current);
        text = added.added ? `⭐ **${state.current.title}** ajouté à **${added.name}** (${added.count} titre(s)).` : `Déjà dans **${added.name}**.`;
      } else if (sub === "retirer") {
        const removed = removeFromPlaylist(guild.id, member.id, interaction.options.getString("nom", true), interaction.options.getInteger("numero", true));
        text = `➖ **${removed.title}** retiré${removed.count ? ` (${removed.count} titre(s) restant(s))` : " : playlist vide, supprimée"}.`;
      } else if (sub === "voir") {
        const name = interaction.options.getString("nom", true);
        const tracks = loadPlaylist(guild.id, member.id, name);
        const lines = tracks.slice(0, 25).map((t, i) => `${i + 1}. ${String(t.title).slice(0, 60)}`);
        text = `🎶 **${name}** — ${tracks.length} titre(s)\n${lines.join("\n")}${tracks.length > 25 ? `\n… et ${tracks.length - 25} autre(s).` : ""}`;
      } else if (sub === "sauver") {
        const saved = savePlaylist(guild.id, member.id, interaction.options.getString("nom", true), [state.current, ...state.queue].filter(Boolean));
        text = `💾 Playlist **${saved.name}** enregistrée (${saved.count} titre(s)).`;
      } else {
        const count = await queueSavedPlaylist(member, interaction.channel, interaction.options.getString("nom", true));
        text = `▶️ Playlist chargée : **${count}** titre(s) ajouté(s).`;
      }
    }
    await interaction.editReply({ content: text, allowedMentions: { parse: [] } });
  } catch (error) {
    await interaction.editReply({ content: `❌ ${error.message}`, allowedMentions: { parse: [] } }).catch(() => {});
  }
  return true;
}

/** V2 — titre en cours (statut riche de FDPDLAVOC) : le premier serveur qui joue quelque chose. */
export function currentlyPlayingTitle() {
  for (const state of queues.values()) {
    const title = state?.current?.title ?? state?.current?.name ?? null;
    if (title) return String(title).slice(0, 80);
  }
  return null;
}
