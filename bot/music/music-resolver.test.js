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
