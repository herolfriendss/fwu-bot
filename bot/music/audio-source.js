import { lookup } from "node:dns/promises";
import https from "node:https";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  ffmpegOpusArgs,
  isHlsContentType,
  isHlsMediaHost,
  isPlayableAudioContentType,
  parseHlsPlaylist,
  isPublicIpv4,
  validateAudioUrl,
  sanitizeAudioRequestHeaders,
  sanitizeMediaProcessEnv,
} from "./audio-source-policy.js";

export async function resolvePublicAudioIpv4(host, dnsLookup = lookup) {
  const records = await dnsLookup(host, { all: true, verbatim: true });
  const ipv4 = records.filter((record) => record.family === 4);
  if (!ipv4.length || ipv4.some((record) => !isPublicIpv4(record.address))) {
    throw new Error(
      "La source audio ne résout pas exclusivement vers une adresse IPv4 publique autorisée.",
    );
  }
  return ipv4[0].address;
}

const HLS_PLAYLIST_MAX_BYTES = 1_000_000;
const HLS_SEGMENT_MAX_BYTES = 20_000_000;

/**
 * GET https épinglé sur une IPv4 publique (même règle que le flux principal). Utilisé pour les
 * listes et segments HLS SoundCloud : l'hôte est vérifié par `isHlsMediaHost` avant tout appel.
 */
async function authorizedHlsGet(url, options) {
  if (url.protocol !== "https:" || !isHlsMediaHost(url.hostname)) throw new Error("audio_hls_host");
  const ipv4 = await resolvePublicAudioIpv4(url.hostname, options.dnsLookup ?? lookup);
  const requestFactory = options.request ?? https.request;
  const timeoutMs = options.timeoutMs ?? 15_000;
  return new Promise((resolve, reject) => {
    const request = requestFactory({
      protocol: "https:", hostname: url.hostname, port: 443, path: `${url.pathname}${url.search}`, method: "GET",
      headers: { accept: "*/*", ...sanitizeAudioRequestHeaders(options.headers) }, timeout: timeoutMs,
      lookup: (_hostname, lookupOptions, callback) => {
        if (lookupOptions?.all) callback(null, [{ address: ipv4, family: 4 }]);
        else callback(null, ipv4, 4);
      },
    }, (incoming) => {
      if (incoming.statusCode !== 200) { incoming.resume(); reject(new Error("audio_source_http_status")); return; }
      resolve(incoming);
    });
    request.once("error", reject);
    request.setTimeout?.(timeoutMs, () => request.destroy(new Error("audio_source_timeout")));
    request.end();
  });
}

async function readLimited(incoming, maxBytes) {
  let size = 0;
  const chunks = [];
  for await (const chunk of incoming) {
    size += chunk.length;
    if (size > maxBytes) { incoming.destroy(); throw new Error("audio_hls_too_large"); }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Liste HLS → { init, segments } (une liste maîtresse est suivie une seule fois). */
async function loadHlsPlan(firstResponse, url, options) {
  let plan = parseHlsPlaylist(await readLimited(firstResponse, HLS_PLAYLIST_MAX_BYTES), url);
  if (plan.variant) {
    const variantResponse = await authorizedHlsGet(plan.variant, options);
    plan = parseHlsPlaylist(await readLimited(variantResponse, HLS_PLAYLIST_MAX_BYTES), plan.variant);
    if (plan.variant) throw new Error("audio_hls_invalid");
  }
  return plan;
}

/** Envoie init + segments, dans l'ordre, dans l'entrée de FFmpeg (contre-pression respectée). */
async function pumpHls(plan, stdin, options, isStopped) {
  for (const part of [plan.init, ...plan.segments].filter(Boolean)) {
    if (isStopped()) return;
    const incoming = await authorizedHlsGet(part, options);
    let size = 0;
    for await (const chunk of incoming) {
      if (isStopped()) { incoming.destroy(); return; }
      size += chunk.length;
      if (size > HLS_SEGMENT_MAX_BYTES) { incoming.destroy(); throw new Error("audio_hls_too_large"); }
      if (!stdin.write(chunk)) await once(stdin, "drain");
    }
  }
  if (!isStopped()) stdin.end();
}

export async function openAuthorizedAudioStream(sourceUrl, allowedHosts, options = {}) {
  const url = validateAudioUrl(sourceUrl, allowedHosts);
  const ipv4 = await resolvePublicAudioIpv4(url.hostname, options.dnsLookup ?? lookup);
  const requestFactory = options.request ?? https.request;
  const spawnProcess = options.spawn ?? spawn;
  const ffmpegPath = options.ffmpegPath ?? options.env?.PND_FFMPEG_PATH ?? process.env.PND_FFMPEG_PATH ?? "ffmpeg";
  const mediaEnv = sanitizeMediaProcessEnv(options.env ?? process.env);
  const timeoutMs = options.timeoutMs ?? 15_000;
  const requestHeaders = sanitizeAudioRequestHeaders(options.headers);

  return new Promise((resolve, reject) => {
    let settled = false;
    let request;
    let response;
    let transcoder;
    let killTimer;
    let hlsStopped = false;

    const stop = () => {
      hlsStopped = true;
      response?.destroy();
      request?.destroy();
      transcoder?.stdin?.destroy();
      if (transcoder && transcoder.exitCode === null) {
        transcoder.kill("SIGTERM");
        killTimer = setTimeout(() => {
          if (transcoder?.exitCode === null) transcoder.kill("SIGKILL");
        }, 1_500);
        killTimer.unref?.();
      }
    };
    const fail = (error) => {
      if (settled) {
        transcoder?.stdout?.destroy(new Error("audio_stream_failed"));
        return;
      }
      settled = true;
      stop();
      reject(error instanceof Error ? error : new Error("audio_source_failed"));
    };

    request = requestFactory(
      {
        protocol: "https:",
        hostname: url.hostname,
        port: 443,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers: { accept: "audio/*, application/octet-stream", ...requestHeaders },
        timeout: timeoutMs,
        lookup: (_hostname, lookupOptions, callback) => {
          if (lookupOptions?.all) callback(null, [{ address: ipv4, family: 4 }]);
          else callback(null, ipv4, 4);
        },
      },
      (incoming) => {
        response = incoming;
        if (incoming.statusCode !== 200) {
          incoming.resume();
          fail(new Error("audio_source_http_status"));
          return;
        }
        // SoundCloud sert souvent un flux HLS (liste .m3u8 + segments) : lu segment par segment,
        // chaque adresse étant vérifiée (SoundCloud, https, IPv4 publique) avant d'être appelée.
        const hls = isHlsContentType(incoming.headers["content-type"]) && isHlsMediaHost(url.hostname);
        if (!hls && !isPlayableAudioContentType(incoming.headers["content-type"])) {
          incoming.resume();
          fail(new Error("audio_source_content_type"));
          return;
        }

        transcoder = spawnProcess(ffmpegPath, ffmpegOpusArgs(options.audioFilter ?? null, { volume: options.volume ?? null, seekSeconds: options.seekSeconds ?? 0 }), {
          stdio: ["pipe", "pipe", "ignore"],
          windowsHide: true,
          env: mediaEnv,
        });
        transcoder.once("error", (error) => {
          fail(error?.code === "ENOENT"
            ? new Error("FFmpeg n'est pas installé ou PND_FFMPEG_PATH est incorrect sur le serveur du bot.")
            : new Error("Impossible de démarrer FFmpeg pour convertir le flux audio."));
        });
        transcoder.once("close", (code) => {
          if (killTimer) clearTimeout(killTimer);
          if (code !== 0) fail(new Error("FFmpeg n'a pas pu convertir ce flux audio. Vérifie sa version et la présence de l'encodeur libopus."));
        });
        transcoder.stdout.once("error", fail);
        transcoder.stdout.once("readable", () => {
          if (settled) return;
          settled = true;
          resolve({ stream: transcoder.stdout, stop });
        });
        transcoder.stdin.once("error", fail);
        if (hls) {
          loadHlsPlan(incoming, url, { ...options, headers: requestHeaders })
            .then((plan) => pumpHls(plan, transcoder.stdin, { ...options, headers: requestHeaders }, () => hlsStopped))
            .catch((error) => fail(error instanceof Error ? error : new Error("audio_hls_failed")));
          return;
        }
        incoming.once("error", fail);
        incoming.pipe(transcoder.stdin);
      },
    );

    request.once("error", fail);
    request.setTimeout?.(timeoutMs, () => request.destroy(new Error("audio_source_timeout")));
    request.end();
  });
}
