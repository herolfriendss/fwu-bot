import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { normalizeMusicQuery, resolveMusicInput, searchMusic } from "./music-resolver.js";

function fakeSpawn(payload, code = 0) {
  return (_binary, args) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    process.nextTick(() => {
      child.stdout.end(JSON.stringify(payload));
      child.emit("close", code);
    });
    child.args = args;
    return child;
  };
}

test("music query accepts YouTube links and converts plain text to a YouTube search", () => {
  assert.equal(normalizeMusicQuery("https://youtu.be/abc123"), "https://youtu.be/abc123");
  assert.equal(normalizeMusicQuery("Daft Punk One More Time"), "ytsearch1:Daft Punk One More Time");
  assert.throws(() => normalizeMusicQuery("http://youtube.com/watch?v=x"), /Source non prise en charge/);
  assert.throws(() => normalizeMusicQuery("https://example.com/audio"), /Source non prise en charge/);
});

test("resolver extracts metadata and a trusted signed YouTube CDN URL", async () => {
  const track = await resolveMusicInput("https://youtube.com/watch?v=abc", {
    spawn: fakeSpawn({ title: "Track", uploader: "Artist", duration: 123, thumbnail: "https://i.ytimg.com/thumb.jpg", webpage_url: "https://www.youtube.com/watch?v=abc", http_headers: { "User-Agent": "FWU-test/1.0", Accept: "audio/*", Cookie: "secret" }, url: "https://rr.googlevideo.com/audio?sig=secret" }),
  });
  assert.equal(track.title, "Track");
  assert.equal(track.artist, "Artist");
  assert.equal(track.duration, 123);
  assert.equal(track.allowedMediaHost, "rr.googlevideo.com");
  assert.match(track.url, /sig=secret/);
  assert.equal(track.webpageUrl, "https://www.youtube.com/watch?v=abc");
  assert.deepEqual(track.httpHeaders, { "user-agent": "FWU-test/1.0", accept: "audio/*" });
});

test("yt-dlp ignores local configuration and plugins and does not inherit bot secrets", async () => {
  const captured = [];
  const env = {
    PATH: "/usr/bin:/bin",
    HOME: "/home/fwu",
    DISCORD_TOKEN: "discord-secret",
    BOT_SYNC_SECRET: "sync-secret",
    WEBHOOK_ENCRYPTION_KEY: "webhook-secret",
    SUPABASE_SERVICE_ROLE_KEY: "supabase-secret",
    HTTPS_PROXY: "http://127.0.0.1:3128",
    PYTHONPATH: "/tmp/untrusted",
  };
  const makeSpawn = (payload) => {
    const fake = fakeSpawn(payload);
    return (binary, args, options) => {
      captured.push({ binary, args, env: options.env });
      return fake(binary, args, options);
    };
  };

  await resolveMusicInput("https://youtube.com/watch?v=abc", {
    env,
    spawn: makeSpawn({ title: "Track", url: "https://rr.googlevideo.com/audio?sig=secret" }),
  });
  await searchMusic("Daft Punk", {
    env,
    spawn: makeSpawn({ entries: [{ id: "dQw4w9WgXcQ", title: "Track", duration: 123 }] }),
  });

  assert.equal(captured.length, 2);
  for (const call of captured) {
    assert.ok(call.args.includes("--ignore-config"));
    assert.ok(call.args.includes("--no-plugin-dirs"));
    assert.deepEqual(call.env, { PATH: "/usr/bin:/bin", HOME: "/home/fwu" });
    assert.equal(JSON.stringify(call.env).includes("secret"), false);
  }
});

test("resolver rejects an untrusted extractor media host", async () => {
  await assert.rejects(resolveMusicInput("https://youtube.com/watch?v=abc", {
    spawn: fakeSpawn({ title: "bad", url: "https://127.0.0.1/private" }),
  }), /source audio non autorisée/);
});

test("search results: only valid YouTube ids, at most 5, clean titles", async () => {
  const { parseSearchResults } = await import("./music-resolver.js");
  const json = { entries: [
    { id: "dQw4w9WgXcQ", title: "Never\nGonna", channel: "Rick", duration: 213 },
    { id: "bad id", title: "x" },
    ...Array.from({ length: 6 }, (_, i) => ({ id: `abcdefghij${i}`, title: `T${i}` })),
  ] };
  const results = parseSearchResults(json);
  assert.equal(results.length, 5);
  assert.deepEqual(results[0], { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", title: "Never Gonna", channel: "Rick", duration: 213 });
  assert.equal(parseSearchResults(null).length, 0);
});

test("yt-dlp reçoit le moteur JavaScript Node du bot (déchiffrement YouTube)", async () => {
  const { ytDlpJsRuntimeArgs } = await import("./music-resolver.js");
  assert.deepEqual(ytDlpJsRuntimeArgs({}, "/usr/bin/node"), ["--js-runtimes", "node:/usr/bin/node"]);
  assert.deepEqual(ytDlpJsRuntimeArgs({ PND_YTDLP_JS_RUNTIME: "off" }, "/usr/bin/node"), []);
  assert.deepEqual(ytDlpJsRuntimeArgs({ PND_YTDLP_JS_RUNTIME: "deno" }, "/usr/bin/node"), ["--js-runtimes", "deno"]);
  assert.deepEqual(ytDlpJsRuntimeArgs({ PND_YTDLP_JS_RUNTIME: "node;rm -rf" }, "/usr/bin/node"), []);
  const calls = [];
  const spawnFn = (binary, args) => { calls.push(args); return fakeSpawn({ title: "T", url: "https://rr.googlevideo.com/a" })(binary, args); };
  await resolveMusicInput("https://youtube.com/watch?v=abc", { spawn: spawnFn, env: {}, nodePath: "/opt/node24/bin/node" });
  assert.ok(calls[0].includes("--js-runtimes"));
  assert.equal(calls[0][calls[0].indexOf("--js-runtimes") + 1], "node:/opt/node24/bin/node");
  assert.equal(calls[0].at(-2), "--");
});

function failingSpawn(stderrText, calls) {
  return (_binary, args) => {
    calls.push(args);
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    const old = args.includes("--js-runtimes");
    process.nextTick(() => {
      if (old) { child.stderr.end(stderrText); child.stdout.end(); child.emit("close", 2); }
      else { child.stdout.end(JSON.stringify({ title: "T", url: "https://rr.googlevideo.com/a" })); child.emit("close", 0); }
    });
    return child;
  };
}

test("un ancien yt-dlp sans --js-runtimes est relancé une fois sans l'option", async () => {
  const calls = [];
  const track = await resolveMusicInput("https://youtube.com/watch?v=abc", { spawn: failingSpawn("yt-dlp: error: no such option: --js-runtimes", calls), env: {} });
  assert.equal(track.title, "T");
  assert.equal(calls.length, 2);
  assert.ok(!calls[1].includes("--js-runtimes"));
});

test("les échecs yt-dlp donnent une cause compréhensible, sans sortie brute", async () => {
  const { classifyYtDlpFailure, ytDlpFailureMessage } = await import("./music-resolver.js");
  assert.equal(classifyYtDlpFailure("ERROR: [youtube] x: Sign in to confirm you’re not a bot"), "bot_check");
  assert.equal(classifyYtDlpFailure("ERROR: [youtube] x: Requested format is not available"), "outdated");
  assert.equal(classifyYtDlpFailure("WARNING: No supported JavaScript runtime could be found"), "outdated");
  assert.equal(classifyYtDlpFailure("ERROR: Private video"), "unavailable");
  assert.equal(classifyYtDlpFailure("HTTP Error 429: Too Many Requests"), "blocked");
  assert.equal(classifyYtDlpFailure("boom"), "unknown");
  assert.match(ytDlpFailureMessage("Requested format is not available"), /mis à jour/);
  const calls = [];
  await assert.rejects(
    resolveMusicInput("https://youtube.com/watch?v=abc", { spawn: failingSpawn("ERROR: Sign in to confirm you're not a bot. cookies secret=abc", calls), env: {} }),
    (error) => /anti-robot/.test(error.message) && !/secret/.test(error.message) && calls.length === 1,
  );
});

function botCheckThenSoundCloud(calls, { soundCloudOk = true } = {}) {
  return (_binary, args) => {
    calls.push(args);
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    const target = args.at(-1);
    process.nextTick(() => {
      if (target.startsWith("scsearch1:") && soundCloudOk) {
        child.stdout.end(JSON.stringify({ entries: [{ title: "Heartbeat", url: "https://cf-media.sndcdn.com/a.mp3", extractor_key: "Soundcloud" }] }));
        child.emit("close", 0);
      } else {
        child.stderr.end("ERROR: [youtube] x: Sign in to confirm you're not a bot.");
        child.stdout.end();
        child.emit("close", 1);
      }
    });
    return child;
  };
}

test("YouTube bloque le serveur : le même titre est cherché sur SoundCloud (décision 115)", async () => {
  const calls = [];
  const track = await resolveMusicInput("Childish Gambino Heartbeat", { spawn: botCheckThenSoundCloud(calls), env: {} });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].at(-1), "scsearch1:Childish Gambino Heartbeat");
  assert.equal(track.source, "SoundCloud (YouTube indisponible)");
  assert.equal(new URL(track.url).hostname, "cf-media.sndcdn.com");
  // Lien YouTube d'une playlist : on cherche le titre connu.
  const linkCalls = [];
  await resolveMusicInput("https://www.youtube.com/watch?v=abcdefghijk", { spawn: botCheckThenSoundCloud(linkCalls), env: {}, fallbackTitle: "J. Cole – No Role Modelz" });
  assert.equal(linkCalls[1].at(-1), "scsearch1:J. Cole – No Role Modelz");
  // SoundCloud échoue aussi : l'erreur d'origine (anti-robot) est gardée.
  await assert.rejects(resolveMusicInput("x y", { spawn: botCheckThenSoundCloud([], { soundCloudOk: false }), env: {} }), /anti-robot/);
  // Lien sans titre connu et oEmbed indisponible : pas de repli possible.
  const noTitle = [];
  await assert.rejects(resolveMusicInput("https://www.youtube.com/watch?v=abcdefghijk", { spawn: botCheckThenSoundCloud(noTitle), env: {}, fetch: async () => ({ ok: false }) }), /anti-robot/);
  assert.equal(noTitle.length, 1);
  // Lien collé directement (06/12) : titre public par oEmbed, puis SoundCloud.
  const oembedCalls = [];
  const fetched = [];
  const viaOEmbed = await resolveMusicInput("https://youtu.be/abcdefghijk", {
    spawn: botCheckThenSoundCloud(oembedCalls), env: {},
    fetch: async (url) => { fetched.push(url); return { ok: true, json: async () => ({ title: "Grünt #66", author_name: "Jolagreen23 - Topic" }) }; },
  });
  assert.match(fetched[0], /^https:\/\/www\.youtube\.com\/oembed\?format=json&url=https%3A%2F%2Fyoutu\.be%2Fabcdefghijk/);
  assert.equal(oembedCalls[1].at(-1), "scsearch1:Jolagreen23 Grünt #66");
  assert.equal(viaOEmbed.source, "SoundCloud (YouTube indisponible)");
});

test("oEmbed : seulement pour un lien YouTube https, jamais une autre adresse", async () => {
  const { youTubeOEmbedTitle } = await import("./music-resolver.js");
  let called = 0;
  const fetchImpl = async () => { called += 1; return { ok: true, json: async () => ({ title: "T" }) }; };
  assert.equal(await youTubeOEmbedTitle("https://evil.example/watch?v=x", { fetchImpl }), null);
  assert.equal(await youTubeOEmbedTitle("http://www.youtube.com/watch?v=x", { fetchImpl }), null);
  assert.equal(called, 0);
  assert.equal(await youTubeOEmbedTitle("https://www.youtube.com/watch?v=x", { fetchImpl: async () => { throw new Error("réseau"); } }), null);
  assert.equal(await youTubeOEmbedTitle("https://music.youtube.com/watch?v=x", { fetchImpl }), "T");
});

test("choix d'une recherche : le titre choisi sert au repli SoundCloud", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("./music.js", import.meta.url), "utf8");
  assert.match(source, /musicFallbackTitle: String\(result\.title/);
  // Mission 06 : le titre choisi (bouton) ou le premier résultat évident d'une recherche sert au repli.
  assert.match(source, /const fallbackTitle = message\.musicFallbackTitle \?\? chosen\?\.title \?\? null;/);
  assert.match(source, /resolveMusicInput\(chosen\?\.url \?\? input, fallbackTitle \? \{ fallbackTitle \} : \{\}\)/);
});

test("cookies YouTube facultatifs : seulement un chemin absolu existant", async () => {
  const { ytDlpCookieArgs, soundCloudFallbackText } = await import("./music-resolver.js");
  assert.deepEqual(ytDlpCookieArgs({}, () => true), []);
  assert.deepEqual(ytDlpCookieArgs({ PND_YTDLP_COOKIES: "/home/opc/fwu-data/youtube-cookies.txt" }, () => true), ["--cookies", "/home/opc/fwu-data/youtube-cookies.txt"]);
  assert.deepEqual(ytDlpCookieArgs({ PND_YTDLP_COOKIES: "/home/opc/absent.txt" }, () => false), []);
  assert.deepEqual(ytDlpCookieArgs({ PND_YTDLP_COOKIES: "cookies.txt; rm -rf /" }, () => true), []);
  assert.equal(soundCloudFallbackText("ytsearch1:abc"), "abc");
  assert.equal(soundCloudFallbackText("https://youtu.be/x", null), null);
});

test("yt-dlp : chemin réglé, sinon l'exécutable tenu à jour par /maj, sinon le PATH", async () => {
  const { ytDlpBinary } = await import("./music-resolver.js");
  assert.equal(ytDlpBinary({ PND_YTDLP_PATH: "/opt/yt" }, () => true), "/opt/yt");
  assert.equal(ytDlpBinary({ HOME: "/home/opc" }, (p) => p === "/home/opc/.local/bin/yt-dlp"), "/home/opc/.local/bin/yt-dlp");
  assert.equal(ytDlpBinary({ HOME: "/home/opc" }, () => false), "yt-dlp");
});

function routedSpawn(routes, calls = []) {
  return (_binary, args) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    calls.push(args);
    const target = args[args.length - 1];
    const route = routes.find(([prefix]) => target.startsWith(prefix))?.[1] ?? { code: 1, stderr: "ERROR: nothing" };
    process.nextTick(() => {
      if (route.stderr) child.stderr.write(route.stderr);
      child.stdout.end(route.json ? JSON.stringify(route.json) : "");
      child.emit("close", route.code ?? 0);
    });
    return child;
  };
}

test("recherche : YouTube bloqué → mêmes mots sur SoundCloud, seuls les liens publics sont gardés", async () => {
  const calls = [];
  const results = await searchMusic("Daft Punk One More Time", { spawn: routedSpawn([
    ["ytsearch5:", { code: 1, stderr: "ERROR: Sign in to confirm you're not a bot" }],
    ["scsearch5:", { json: { entries: [
      { title: "One More Time", uploader: "daftpunk", duration: 320.4, url: "https://api.soundcloud.com/tracks/123", webpage_url: "https://soundcloud.com/daftpunk/one-more-time" },
      { title: "API only", url: "https://api.soundcloud.com/tracks/456" },
      { title: "Piège", webpage_url: "https://evil.example/daftpunk/x" },
    ] } }],
  ], calls) });
  assert.deepEqual(results, [{ url: "https://soundcloud.com/daftpunk/one-more-time", title: "One More Time", channel: "daftpunk", duration: 320, source: "SoundCloud" }]);
  assert.equal(calls.length, 2);
});

test("recherche : YouTube et SoundCloud en échec → l'erreur reste claire ; yt-dlp absent → pas de second essai", async () => {
  await assert.rejects(searchMusic("titre", { spawn: routedSpawn([]) }), /Recherche impossible/);
  const calls = [];
  const missing = (_b, args) => { calls.push(args); const c = new EventEmitter(); c.stdout = new PassThrough(); c.stderr = new PassThrough(); c.kill = () => {}; process.nextTick(() => c.emit("error", Object.assign(new Error("x"), { code: "ENOENT" }))); return c; };
  await assert.rejects(searchMusic("titre", { spawn: missing }), /n'est pas installé/);
  assert.equal(calls.length, 1);
});

test("cookies YouTube (décision 115) : aussi pour la recherche et la lecture des playlists", async () => {
  const { resolveYoutubePlaylist } = await import("./music-resolver.js");
  const env = { PND_YTDLP_COOKIES: "/home/opc/fwu-data/youtube-cookies.txt", PATH: "/usr/bin" };
  const calls = [];
  const spawn = routedSpawn([
    ["ytsearch5:", { json: { entries: [{ id: "dQw4w9WgXcQ", title: "T" }] } }],
    ["https://www.youtube.com/playlist", { json: { title: "L", entries: [{ id: "dQw4w9WgXcQ", title: "T" }] } }],
  ], calls);
  await searchMusic("titre", { env, spawn, fileExists: () => true });
  await resolveYoutubePlaylist("https://www.youtube.com/playlist?list=PL0123456789", { env, spawn, fileExists: () => true });
  for (const args of calls) {
    assert.equal(args[args.indexOf("--cookies") + 1], "/home/opc/fwu-data/youtube-cookies.txt");
    assert.ok(args.indexOf("--cookies") < args.indexOf("--"), "option avant la cible");
  }
  assert.equal(calls.length, 2);
});
