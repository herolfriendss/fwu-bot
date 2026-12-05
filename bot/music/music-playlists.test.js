import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { classifyMusicLink, parsePlaylistEntries, parseSpotifyEmbed, resolveMusicCollection, resolveSpotify } from "./music-resolver.js";
import { validateAudioUrl } from "./audio-source-policy.js";

function fakeSpawn(payload, seen = []) {
  return (_binary, args) => {
    seen.push(args);
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    queueMicrotask(() => { child.stdout.end(JSON.stringify(payload)); child.emit("close", 0); });
    return child;
  };
}

const spotifyHtml = (entity) => `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity } } } } })}</script></html>`;

test("liens : playlists YouTube et Spotify reconnues, le reste passe en titre simple", () => {
  assert.deepEqual(classifyMusicLink("https://www.youtube.com/playlist?list=PL1234567890abc"), { type: "youtube-playlist", url: "https://www.youtube.com/playlist?list=PL1234567890abc" });
  assert.equal(classifyMusicLink("https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890abc").type, "youtube-playlist");
  assert.equal(classifyMusicLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), null, "une vidéo seule");
  assert.equal(classifyMusicLink("https://youtu.be/dQw4w9WgXcQ"), null);
  assert.equal(classifyMusicLink("daft punk"), null);
  assert.deepEqual(classifyMusicLink("https://open.spotify.com/intl-fr/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc"), { type: "spotify-playlist", kind: "playlist", id: "37i9dQZF1DXcBWIGoYBM5M" });
  assert.equal(classifyMusicLink("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC").type, "spotify-track");
  assert.equal(classifyMusicLink("https://open.spotify.com/album/1ATL5GLyefJaxhQzSPVrLX").kind, "album");
  assert.throws(() => classifyMusicLink("https://open.spotify.com/artist/1ATL5GLyefJaxhQzSPVrLX"), /playlist, un album ou un titre/);
  assert.equal(classifyMusicLink("https://user:pw@www.youtube.com/playlist?list=PL1234567890abc"), null);
});

test("playlist YouTube : 100 titres au plus, vidéos privées ignorées, flux résolu à la lecture", async () => {
  const entries = [{ id: "dQw4w9WgXcQ", title: "Un", duration: 200 }, { id: "aaaaaaaaaaa", title: "[Private video]" }, { id: "bad" }, ...Array.from({ length: 120 }, (_, i) => ({ id: `x${String(i).padStart(10, "0")}`, title: `T${i}` }))];
  const parsed = parsePlaylistEntries({ entries });
  assert.equal(parsed.length, 100);
  assert.deepEqual(parsed[0], { title: "Un", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", duration: 200, resolveOnPlay: true });
  const seen = [];
  const result = await resolveMusicCollection("https://www.youtube.com/playlist?list=PL1234567890abc", { spawn: fakeSpawn({ title: "Ma playlist", entries: entries.slice(0, 1) }, seen) });
  assert.equal(result.name, "Ma playlist");
  assert.equal(result.tracks.length, 1);
  assert.ok(seen[0].includes("--flat-playlist") && seen[0].includes("--ignore-config"));
  assert.equal(seen[0].at(-1), "https://www.youtube.com/playlist?list=PL1234567890abc");
});

test("Spotify : titres et artistes lus sur la page publique, joués depuis YouTube", async () => {
  const html = spotifyHtml({ type: "playlist", name: "Top FR", trackList: [{ title: "Titre A", subtitle: "Artiste A", duration: 180000 }, { title: "", subtitle: "x" }, { title: "Titre B", subtitle: "Artiste B, Feat" }] });
  const parsed = parseSpotifyEmbed(html);
  assert.equal(parsed.name, "Top FR");
  assert.deepEqual(parsed.tracks.map((t) => t.query), ["Artiste A Titre A", "Artiste B, Feat Titre B"]);
  assert.equal(parsed.tracks[0].duration, 180);
  const single = parseSpotifyEmbed(spotifyHtml({ type: "track", name: "Solo", artists: [{ name: "Moi" }], duration: 1000 }));
  assert.deepEqual(single.tracks.map((t) => t.title), ["Moi – Solo"]);
  assert.deepEqual(parseSpotifyEmbed("<html>rien</html>").tracks, []);
  let requested = null;
  const result = await resolveSpotify({ kind: "playlist", id: "37i9dQZF1DXcBWIGoYBM5M" }, { fetch: async (url, init) => { requested = { url, init }; return { ok: true, text: async () => html }; } });
  assert.equal(requested.url, "https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M");
  assert.equal(requested.init.redirect, "error");
  assert.deepEqual(result.tracks[0], { title: "Artiste A – Titre A", artist: "Artiste A", url: "Artiste A Titre A", duration: 180, resolveOnPlay: true, source: "Spotify → YouTube" });
  await assert.rejects(resolveSpotify({ kind: "playlist", id: "37i9dQZF1DXcBWIGoYBM5M" }, { fetch: async () => ({ ok: false }) }), /Spotify ne répond pas/);
  await assert.rejects(resolveSpotify({ kind: "playlist", id: "37i9dQZF1DXcBWIGoYBM5M" }, { fetch: async () => ({ ok: true, text: async () => "<html></html>" }) }), /Impossible de lire les titres/);
});

test("radio : un lien YouTube/Spotify explique d'utiliser /music play, sans demander d'autoriser un hôte", () => {
  for (const url of ["https://youtu.be/dQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://open.spotify.com/track/x"]) {
    assert.throws(() => validateAudioUrl(url, []), /utilise `\/music play`/, url);
  }
  assert.throws(() => validateAudioUrl("https://audio.example.org/stream", []), /host-add/);
});
