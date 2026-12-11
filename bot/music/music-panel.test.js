// Lecteur v2 : panneau, barre de progression, menus de playlists (décision 180).
import test from "node:test";
import assert from "node:assert/strict";
import { buildMusicPanel, formatDuration, playlistMenus, progressBar, queueText } from "./music-panel.js";

const ids = (payload) => payload.components.flatMap((row) => row.components.map((c) => c.custom_id));
const track = { title: "One *More* Time", artist: "Daft Punk", duration: 320, webpageUrl: "https://www.youtube.com/watch?v=abcdefghijk", requesterId: "123", source: "Youtube", thumbnail: "https://i.ytimg.com/x.jpg" };

test("durées et barre de progression", () => {
  assert.equal(formatDuration(0), "—");
  assert.equal(formatDuration(83), "1:23");
  assert.equal(formatDuration(3725), "1:02:05");
  assert.equal(progressBar(0, 0), "🔴 En direct");
  assert.equal(progressBar(0, 100, 10), "`0:00` ▱▱▱▱▱▱▱▱▱▱ `1:40`");
  assert.equal(progressBar(50, 100, 10), "`0:50` ▰▰▰▰▰▱▱▱▱▱ `1:40`");
  assert.equal(progressBar(999, 100, 10), "`1:40` ▰▰▰▰▰▰▰▰▰▰ `1:40`", "jamais au-delà de la fin");
});

test("panneau musique : titre cliquable sans mise en forme, à suivre, ❤️ et volume", () => {
  const queue = Array.from({ length: 5 }, (_, i) => ({ title: `Suivant ${i + 1}`, duration: 60 }));
  const payload = buildMusicPanel({ track, queue, volume: 0.5, loop: "queue", paused: false, elapsed: 160 });
  const embed = payload.embeds[0].toJSON();
  assert.equal(embed.title, "🎵 En cours de lecture");
  assert.match(embed.description, /\[One More Time\]\(https:\/\/www\.youtube\.com\/watch\?v=abcdefghijk\)/);
  assert.match(embed.description, /▰/);
  assert.match(embed.description, /<@123>/);
  assert.match(embed.fields[0].value, /Suivant 1[\s\S]*Suivant 3[\s\S]*et 2 autre/);
  assert.equal(embed.fields.find((f) => f.name === "🔁 Répétition").value, "File");
  assert.match(embed.footer.text, /5 titre\(s\) en file · 5:00/);
  assert.deepEqual(ids(payload), ["music:pause", "music:skip", "music:stop", "music:loop", "music:shuffle", "music:like", "music:playlists", "music:queue", "music:voldown", "music:volup"]);
  assert.deepEqual(payload.allowedMentions, { parse: [] });
  assert.ok(!JSON.stringify(payload).includes("FWU"));
});

test("panneau vide : ❤️ et lecture grisés ; en pause : bouton ▶️", () => {
  const empty = buildMusicPanel({});
  const buttons = empty.components.flatMap((r) => r.components);
  assert.ok(buttons.find((b) => b.custom_id === "music:like").disabled);
  assert.ok(buttons.find((b) => b.custom_id === "music:pause").disabled);
  const paused = buildMusicPanel({ track, paused: true });
  assert.equal(paused.embeds[0].toJSON().title, "⏸️ En pause");
  assert.equal(paused.components[0].components[0].emoji.name, "▶️");
});

test("panneau radio : seulement ❤️, playlists et file (les commandes radio restent au staff)", () => {
  const payload = buildMusicPanel({ track: { ...track, requesterId: "radio", duration: 0 }, radio: true });
  assert.deepEqual(ids(payload), ["music:like", "music:playlists", "music:queue"]);
  const embed = payload.embeds[0].toJSON();
  assert.equal(embed.title, "📻 Radio 24/7");
  assert.match(embed.description, /En direct/);
  assert.match(embed.description, /Demandé par Radio/);
});

test("file : 15 titres au plus, titres nettoyés", () => {
  const text = queueText({ track, queue: Array.from({ length: 20 }, (_, i) => ({ title: `T\`${i}`, duration: 61 })) });
  assert.match(text, /^▶️ \*\*One More Time\*\*/);
  assert.match(text, /`15\.` T14 · 1:01/);
  assert.doesNotMatch(text, /`16\./);
  assert.match(text, /et 5 autre/);
  assert.equal(queueText({}), "La file d'attente est vide.");
});

test("menus playlists : Titres likés en tête pour lancer, absents de « ajouter », option nouvelle playlist", () => {
  const menus = playlistMenus([{ name: "Sport", count: 3 }, { name: "Titres likés", count: 7 }, { name: "Chill", count: 2 }]);
  const [add, play] = menus.components.map((row) => row.components[0]);
  assert.equal(add.custom_id, "musicpl:add");
  assert.deepEqual(add.options.map((o) => o.value), ["pl:Chill", "pl:Sport", "new"]);
  assert.equal(play.custom_id, "musicpl:play");
  assert.deepEqual(play.options.map((o) => o.value), ["pl:Titres likés", "pl:Chill", "pl:Sport"]);
  assert.match(play.options[0].label, /^❤️ /);
  const none = playlistMenus([], { canAdd: false });
  assert.equal(none.components.length, 0);
  assert.match(none.content, /❤️/);
});
