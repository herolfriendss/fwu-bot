import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "fwu-music-")), "db.sqlite");
const x = await import("./music-extras.js");
const { ffmpegOpusArgs } = await import("./audio-source-policy.js");

test("audio effects become an ffmpeg -af chain, never user text", () => {
  assert.ok(!ffmpegOpusArgs().includes("-af"));
  const args = ffmpegOpusArgs(x.AUDIO_FILTERS.bassboost);
  assert.equal(args[args.indexOf("-af") + 1], "bass=g=12,dynaudnorm=f=200");
  assert.ok(args.indexOf("-af") < args.indexOf("-c:a"));
  assert.equal(x.AUDIO_FILTERS.aucun, null);
});

test("DJ role: everyone is DJ until a role is set", () => {
  const member = (roles = [], perms = []) => ({ id: "m", guild: { id: "g", ownerId: "o" }, roles: { cache: new Map(roles.map((r) => [r, {}])) }, permissions: { has: (f) => perms.includes(f) } });
  assert.equal(x.isDj(member()), true);
  x.setDjRole("g", "dj");
  assert.equal(x.isDj(member()), false);
  assert.equal(x.isDj(member(["dj"])), true);
  assert.equal(x.isDj(member([], [16n])), true, "Manage Channels");
  assert.ok(x.DJ_COMMANDS.has("=stop") && !x.DJ_COMMANDS.has("=play"));
});

test("vote skip needs a majority of the listeners", () => {
  const v = x.createVoteSkip();
  const listeners = ["a", "b", "c", "d"];
  assert.deepEqual(v.vote("g", "t", "a", listeners), { skip: false, votes: 1, needed: 3 });
  assert.equal(v.vote("g", "t", "a", listeners).votes, 1, "same voter counts once");
  v.vote("g", "t", "b", listeners);
  assert.equal(v.vote("g", "t", "c", listeners).skip, true);
});

test("playlists: save, list, load, delete, limits", () => {
  assert.throws(() => x.savePlaylist("g", "u", "vide", []), /Rien à enregistrer/);
  const saved = x.savePlaylist("g", "u", "  Soirée   chill ", [{ title: "A", url: "https://a", duration: 10, requesterId: "z" }, { title: "B", url: "https://b" }]);
  assert.deepEqual(saved, { name: "Soirée chill", count: 2 });
  assert.deepEqual(x.listPlaylists("g", "u"), [{ name: "Soirée chill", count: 2 }]);
  assert.deepEqual(x.loadPlaylist("g", "u", "Soirée chill")[0], { title: "A", url: "https://a", duration: 10 });
  x.savePlaylist("g", "u", "YouTube", [{
    title: "Fresh track",
    url: "https://rr1.googlevideo.com/audio?sig=temporary",
    webpageUrl: "https://www.youtube.com/watch?v=abc",
    allowedMediaHost: "rr1.googlevideo.com",
  }]);
  assert.deepEqual(x.loadPlaylist("g", "u", "YouTube")[0], {
    title: "Fresh track",
    url: "https://www.youtube.com/watch?v=abc",
    duration: 0,
    resolveOnPlay: true,
  });
  assert.equal(x.deletePlaylist("g", "u", "Soirée chill"), true);
  assert.throws(() => x.loadPlaylist("g", "u", "Soirée chill"), /introuvable/);
});

test("autoplay search seeds on the artist and skips excluded tracks", async () => {
  const { autoplaySearch, resolveMusicInput } = await import("./music-resolver.js");
  assert.equal(autoplaySearch({ artist: "Ninho - Topic", title: "Jefe (Clip officiel)" }), "ytsearch6:Ninho mix");
  assert.equal(autoplaySearch({ artist: "", title: "Some Song [Official Video] lyrics" }), "ytsearch6:Some Song similaire");
  assert.equal(autoplaySearch({}), null);
  const { EventEmitter } = await import("node:events");
  const fake = () => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => {};
    setImmediate(() => { c.stdout.emit("data", Buffer.from(JSON.stringify({ entries: [
      { title: "Old", webpage_url: "https://www.youtube.com/watch?v=a", url: "https://rr1.googlevideo.com/a" },
      { title: "New", webpage_url: "https://www.youtube.com/watch?v=b", url: "https://rr1.googlevideo.com/b" },
    ] }))); c.emit("close", 0); }); return c; };
  const track = await resolveMusicInput("ytsearch6:x mix", { rawSearch: true, exclude: new Set(["https://www.youtube.com/watch?v=a"]), spawn: fake });
  assert.equal(track.title, "New");
});

test("favoris : ajouter le titre en cours, doublon ignoré, retirer par numéro, isolé par serveur et membre", () => {
  assert.throws(() => x.addToPlaylist("g", "fav", null, null), /Aucune musique en cours/);
  const first = x.addToPlaylist("g", "fav", null, { title: "A", url: "https://rr1.googlevideo.com/a?sig=1", webpageUrl: "https://www.youtube.com/watch?v=aaa" });
  assert.deepEqual(first, { name: "favoris", count: 1, added: true });
  assert.equal(x.addToPlaylist("g", "fav", "", { title: "A bis", url: "https://x", webpageUrl: "https://www.youtube.com/watch?v=aaa" }).added, false, "même page = doublon");
  assert.equal(x.addToPlaylist("g", "fav", "favoris", { title: "B", url: "https://b" }).count, 2);
  assert.equal(x.loadPlaylist("g", "fav", "favoris")[0].url, "https://www.youtube.com/watch?v=aaa", "lien de page gardé, pas le flux signé");
  assert.throws(() => x.loadPlaylist("h", "fav", "favoris"), /introuvable/, "autre serveur");
  assert.throws(() => x.loadPlaylist("g", "autre", "favoris"), /introuvable/, "autre membre");
  assert.throws(() => x.removeFromPlaylist("g", "fav", "favoris", 3), /entre 1 et 2/);
  assert.deepEqual(x.removeFromPlaylist("g", "fav", "favoris", 1), { title: "A", count: 1 });
  assert.deepEqual(x.removeFromPlaylist("g", "fav", "favoris", 1), { title: "B", count: 0 });
  assert.throws(() => x.loadPlaylist("g", "fav", "favoris"), /introuvable/, "playlist vidée = supprimée");
});

test("favoris : 100 titres au plus par playlist", () => {
  for (let i = 0; i < 100; i += 1) x.addToPlaylist("g", "full", "max", { title: `T${i}`, url: `https://t/${i}` });
  assert.throws(() => x.addToPlaylist("g", "full", "max", { title: "trop", url: "https://t/x" }), /pleine/);
});

test("❤️ Titres likés : le bouton ajoute puis retire, le plus récent en tête, isolé par serveur et membre", () => {
  assert.equal(x.LIKED_PLAYLIST, "Titres likés");
  assert.throws(() => x.toggleLike("g", "liker", null), /Aucune musique/);
  const a = { title: "A", url: "https://rr1.googlevideo.com/a?sig=1", webpageUrl: "https://www.youtube.com/watch?v=aaaaaaaaaaa" };
  const b = { title: "B", url: "https://rr1.googlevideo.com/b?sig=2", webpageUrl: "https://www.youtube.com/watch?v=bbbbbbbbbbb" };
  assert.deepEqual(x.toggleLike("g", "liker", a), { liked: true, count: 1 });
  assert.deepEqual(x.toggleLike("g", "liker", b), { liked: true, count: 2 });
  assert.equal(x.isLiked("g", "liker", a), true);
  assert.equal(x.isLiked("h", "liker", a), false, "autre serveur");
  assert.equal(x.isLiked("g", "autre", a), false, "autre membre");
  const saved = x.loadPlaylist("g", "liker", "Titres likés");
  assert.deepEqual(saved.map((t) => t.title), ["B", "A"], "dernier like en premier");
  assert.equal(saved[0].url, "https://www.youtube.com/watch?v=bbbbbbbbbbb", "lien de page, jamais le flux signé");
  assert.ok(saved.every((t) => t.resolveOnPlay));
  assert.deepEqual(x.toggleLike("g", "liker", { ...a, url: "https://autre-flux" }), { liked: false, count: 1 }, "même page = même titre");
  assert.deepEqual(x.toggleLike("g", "liker", b), { liked: false, count: 0 });
  assert.throws(() => x.loadPlaylist("g", "liker", "Titres likés"), /introuvable/, "liste vide supprimée");
});
