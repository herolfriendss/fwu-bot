import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough, Readable } from "node:stream";
import { parseHlsPlaylist, isHlsContentType, isHlsMediaHost } from "./audio-source-policy.js";
import { openAuthorizedAudioStream } from "./audio-source.js";
import { MUSIC_FORMAT } from "./music-resolver.js";
import { trackFailureCause } from "./music.js";

const BASE = "https://playback.media-streaming.soundcloud.cloud/x/playlist.m3u8?sig=1";

test("liste HLS : segments SoundCloud, init, liste maîtresse ; chiffré et hôtes étrangers refusés", () => {
  const plan = parseHlsPlaylist("#EXTM3U\n#EXT-X-MAP:URI=\"init.mp4\"\n#EXTINF:10,\nseg1.m4s\n#EXTINF:10,\nhttps://cf-hls-media.sndcdn.com/seg2.m4s\n#EXT-X-ENDLIST", BASE);
  assert.equal(plan.init.href, "https://playback.media-streaming.soundcloud.cloud/x/init.mp4");
  assert.deepEqual(plan.segments.map((u) => u.hostname), ["playback.media-streaming.soundcloud.cloud", "cf-hls-media.sndcdn.com"]);
  assert.equal(parseHlsPlaylist("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nlow.m3u8\n", BASE).variant.pathname, "/x/low.m3u8");
  assert.throws(() => parseHlsPlaylist("#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"k\"\nseg.ts", BASE), /audio_hls_encrypted/);
  assert.throws(() => parseHlsPlaylist("#EXTM3U\nhttps://evil.example/seg.ts", BASE), /audio_hls_host/);
  assert.throws(() => parseHlsPlaylist("#EXTM3U\nhttp://cf-hls-media.sndcdn.com/seg.ts", BASE), /audio_hls_host/);
  assert.throws(() => parseHlsPlaylist("#EXTM3U\nhttps://cf-hls-media.sndcdn.com:8443/seg.ts", BASE), /audio_hls_host/);
  assert.throws(() => parseHlsPlaylist("pas une liste", BASE), /audio_hls_invalid/);
  assert.throws(() => parseHlsPlaylist(`#EXTM3U\n${"s.ts\n".repeat(5)}`, BASE, { maxSegments: 3 }), /audio_hls_too_long/);
  assert.equal(isHlsContentType("application/vnd.apple.mpegurl; charset=utf-8"), true);
  assert.equal(isHlsMediaHost("cf-hls-media.sndcdn.com"), true);
  assert.equal(isHlsMediaHost("rr1.googlevideo.com"), false, "HLS limité à SoundCloud");
});

test("format musical : flux d'un seul tenant d'abord, HLS en dernier recours", () => {
  assert.equal(MUSIC_FORMAT.split("/")[0], "bestaudio[protocol=https]");
  assert.equal(MUSIC_FORMAT.split("/").at(-1), "best");
});

function fakeNetwork(routes, requested) {
  return (options, callback) => {
    const request = new EventEmitter();
    request.setTimeout = () => {};
    request.destroy = () => {};
    request.end = () => {
      const key = `${options.hostname}${options.path}`;
      requested.push(key);
      const route = routes[key];
      process.nextTick(() => {
        const incoming = Readable.from(route ? [Buffer.from(route.body)] : []);
        incoming.statusCode = route ? 200 : 404;
        incoming.headers = { "content-type": route?.type ?? "text/plain" };
        callback(incoming);
      });
    };
    return request;
  };
}

function fakeFfmpeg(received) {
  return () => {
    const child = new EventEmitter();
    child.exitCode = null;
    child.kill = () => { child.exitCode = 0; };
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stdin.on("data", (chunk) => { received.push(chunk.toString()); child.stdout.write("ogg"); });
    child.stdin.on("finish", () => received.push("<fin>"));
    return child;
  };
}

test("lecture HLS SoundCloud : init puis segments dans l'ordre vers FFmpeg, hôtes vérifiés", async () => {
  const host = "playback.media-streaming.soundcloud.cloud";
  const routes = {
    [`${host}/x/playlist.m3u8?sig=1`]: { type: "application/vnd.apple.mpegurl", body: "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nmedia.m3u8" },
    [`${host}/x/media.m3u8`]: { type: "application/vnd.apple.mpegurl", body: "#EXTM3U\n#EXT-X-MAP:URI=\"init.mp4\"\n#EXTINF:5,\na.m4s\n#EXTINF:5,\nhttps://cf-hls-media.sndcdn.com/b.m4s\n#EXT-X-ENDLIST" },
    [`${host}/x/init.mp4`]: { body: "INIT" },
    [`${host}/x/a.m4s`]: { body: "AAA" },
    ["cf-hls-media.sndcdn.com/b.m4s"]: { body: "BBB" },
  };
  const requested = [];
  const received = [];
  const stream = await openAuthorizedAudioStream(BASE, [host], {
    request: fakeNetwork(routes, requested),
    spawn: fakeFfmpeg(received),
    dnsLookup: async () => [{ address: "93.184.216.34", family: 4 }],
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(received, ["INIT", "AAA", "BBB", "<fin>"]);
  assert.equal(requested.length, 5);
  stream.stop();
});

test("lecture HLS : un segment hors SoundCloud n'est jamais appelé", async () => {
  const host = "playback.media-streaming.soundcloud.cloud";
  const requested = [];
  await assert.rejects(openAuthorizedAudioStream(BASE, [host], {
    request: fakeNetwork({ [`${host}/x/playlist.m3u8?sig=1`]: { type: "application/x-mpegurl", body: "#EXTM3U\nhttps://169.254.169.254/latest" } }, requested),
    spawn: fakeFfmpeg([]),
    dnsLookup: async () => [{ address: "93.184.216.34", family: 4 }],
  }), /audio_hls_host/);
  assert.deepEqual(requested, [`${host}/x/playlist.m3u8?sig=1`]);
});

test("message de lecture : code interne traduit en français", () => {
  assert.equal(trackFailureCause(new Error("audio_source_content_type")), "la source n'envoie pas un format audio lisible");
  assert.equal(trackFailureCause(new Error("audio_hls_encrypted")), "ce morceau est protégé (flux chiffré)");
});

test("volume par FFmpeg (décision 126) : plus de bibliothèque Opus, reprise à la position", async () => {
  const { ffmpegOpusArgs } = await import("./audio-source-policy.js");
  const { resumePosition } = await import("./music.js");
  const args = ffmpegOpusArgs("bass=g=8", { volume: 0.5, seekSeconds: 42.7 });
  assert.equal(args[args.indexOf("-af") + 1], "bass=g=8,volume=0.50");
  assert.equal(args[args.indexOf("-ss") + 1], "42");
  assert.ok(args.indexOf("-ss") > args.indexOf("-i"), "recherche après l'entrée (flux par tuyau)");
  assert.ok(!ffmpegOpusArgs(null, { volume: 1 }).includes("-af"), "100 % : aucun filtre");
  assert.ok(!ffmpegOpusArgs(null, { volume: 7 }).includes("-af"), "valeur hors bornes ignorée");
  assert.ok(!ffmpegOpusArgs(null, { seekSeconds: 0.5 }).includes("-ss"));
  assert.equal(resumePosition(65.9, 200), 65);
  assert.equal(resumePosition(199, 200), 0, "trop près de la fin : reprise au début");
  assert.equal(resumePosition(NaN), 0);
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("./music.js", import.meta.url), "utf8");
  assert.match(source, /inlineVolume: false/);
  assert.doesNotMatch(source, /volume\?\.setVolume/);
});

test("message de lecture : ni chemin du serveur ni pile d'appels", () => {
  const leaked = new Error("Error: Cannot find module '@discordjs/opus' Require stack: - /home/opc/fwu-bots/x/node_modules/prism-media/src/util/loader.js");
  assert.equal(trackFailureCause(leaked), "un composant audio manque sur le serveur du bot (préviens le staff)");
  assert.doesNotMatch(trackFailureCause(new Error("échec dans /home/opc/fwu-bots/fichier.js")), /home\/opc/);
});
