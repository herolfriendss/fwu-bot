// Mission 06 : /play <titre> ne lance plus tout seul un résultat ambigu.
import assert from "node:assert/strict";
import test from "node:test";
import { isClearMusicMatch, musicPlayPickEnabled } from "./music-resolver.js";
import { musicPicksPayload } from "./music.js";

const r = (title, channel = "") => ({ url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", title, channel, duration: 200 });

test("un seul résultat : lancé directement", () => {
  assert.equal(isClearMusicMatch("n'importe quoi", [r("Titre")]), true);
});

test("aucun résultat : pas de choix évident", () => {
  assert.equal(isClearMusicMatch("jul", []), false);
});

test("un seul mot (artiste) : toujours ambigu", () => {
  assert.equal(isClearMusicMatch("jul", [r("JUL - Bande organisée"), r("JUL - Tchikita")]), false);
});

test("artiste + titre trouvés en tête, pas dans le deuxième : évident", () => {
  assert.equal(isClearMusicMatch("Daft Punk Get Lucky", [r("Get Lucky (Official Audio)", "Daft Punk"), r("One More Time", "Daft Punk")]), true);
});

test("deux résultats qui correspondent tous les deux (versions) : ambigu", () => {
  assert.equal(isClearMusicMatch("Get Lucky Daft Punk", [r("Daft Punk - Get Lucky (Radio Edit)"), r("Daft Punk - Get Lucky (Live)")]), false);
});

test("premier résultat incomplet : ambigu ; accents et ponctuation ignorés", () => {
  assert.equal(isClearMusicMatch("stromae alors on danse", [r("Papaoutai", "Stromae"), r("Alors on danse", "Stromae")]), false);
  assert.equal(isClearMusicMatch("Céline Dion, Pour que tu m'aimes encore", [r("Pour que tu m'aimes encore", "celine dion"), r("My Heart Will Go On", "Céline Dion")]), true);
});

test("interrupteur PND_MUSIC_PLAY_PICK", () => {
  assert.equal(musicPlayPickEnabled({}), true);
  assert.equal(musicPlayPickEnabled({ PND_MUSIC_PLAY_PICK: "off" }), false);
});

test("message de choix : numéros, sans mentions ni markdown injecté", () => {
  const payload = musicPicksPayload("**jul**", [r("A*b", "c_d"), r("E", "")], "tok12345");
  assert.match(payload.content, /Résultats pour « jul »/);
  assert.match(payload.content, /\*\*1\.\*\* Ab · cd \(3:20\)/);
  assert.deepEqual(payload.components[0].components.map((b) => b.custom_id), ["musicpick:tok12345:0", "musicpick:tok12345:1"]);
  assert.deepEqual(payload.allowedMentions, { parse: [] });
});
