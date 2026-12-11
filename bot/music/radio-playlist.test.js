// Radio PND 24/7 sur playlist (demande OWNER du 05/12).
import test from "node:test";
import assert from "node:assert/strict";
import { RADIO_FAILURE_PAUSE, radioQueueFromPlaylist } from "./music.js";
import { buildPlan } from "../v4-commands.js";

const tracks = ["a", "b", "c", "d"].map((id) => ({ title: id, url: `https://www.youtube.com/watch?v=${id.repeat(11)}`, resolveOnPlay: true }));

test("la file radio garde l'ordre de la playlist et marque chaque titre « radio »", () => {
  const queue = radioQueueFromPlaylist(tracks);
  assert.deepEqual(queue.map((t) => t.title), ["a", "b", "c", "d"]);
  assert.ok(queue.every((t) => t.requesterId === "radio" && t.resolveOnPlay));
  assert.equal(tracks[0].requesterId, undefined, "la playlist source n'est pas modifiée");
  assert.deepEqual(radioQueueFromPlaylist(null), []);
});

test("le mélange change l'ordre sans perdre ni doubler de titre", () => {
  const queue = radioQueueFromPlaylist(tracks, { shuffle: true, random: () => 0 });
  assert.deepEqual(queue.map((t) => t.title), ["b", "c", "d", "a"]);
  assert.deepEqual(queue.map((t) => t.title).sort(), ["a", "b", "c", "d"]);
});

test("après plusieurs échecs d'affilée la radio fait une pause au lieu de boucler", () => {
  assert.ok(RADIO_FAILURE_PAUSE.consecutive >= 3);
  assert.ok(RADIO_FAILURE_PAUSE.delayMs >= 30_000);
});

test("/radio playlist devient =radio playlist avec le salon, le lien et le mélange", () => {
  const channel = { id: "123456789012345678" };
  const interaction = {
    commandName: "radio",
    options: {
      getSubcommand: () => "playlist",
      getSubcommandGroup: () => null,
      getChannel: () => channel,
      getString: () => "https://www.youtube.com/playlist?list=PLabcdefghij  texte en trop",
      getBoolean: () => true,
    },
  };
  const plan = buildPlan(interaction);
  assert.equal(plan.handler, "radio");
  assert.equal(plan.content, "=radio playlist <#123456789012345678> https://www.youtube.com/playlist?list=PLabcdefghij melange");
  assert.equal(plan.ephemeral, true);
});

test("un titre illisible affiche sa cause, jamais l'URL signée du flux", async () => {
  const { trackFailureCause } = await import("./music.js");
  assert.equal(trackFailureCause(new Error("Le moteur musical doit être mis à jour sur le serveur (yt-dlp).")), "Le moteur musical doit être mis à jour sur le serveur (yt-dlp)");
  assert.equal(trackFailureCause(new Error("ffmpeg a échoué sur https://rr1.googlevideo.com/x?sig=SECRET")), "ffmpeg a échoué sur");
  assert.equal(trackFailureCause(null), "");
  assert.ok(trackFailureCause(new Error("x".repeat(500))).length <= 160);
});

test("radio : si la playlist ne peut pas être relue, la dernière liste connue est rejouée", async () => {
  const { loadRadioPlaylist } = await import("./music.js");
  const cache = new Map();
  const config = { playlistUrl: "https://www.youtube.com/playlist?list=PL0123456789", shuffle: false };
  const first = await loadRadioPlaylist(config, { cache, load: async () => ({ tracks }) });
  assert.equal(first.fromCache, false);
  assert.equal(first.tracks.length, 4);
  const blocked = await loadRadioPlaylist(config, { cache, load: async () => { throw new Error("YouTube bloque"); } });
  assert.equal(blocked.fromCache, true);
  assert.deepEqual(blocked.tracks.map((t) => t.title), ["a", "b", "c", "d"]);
  assert.ok(blocked.tracks.every((t) => t.requesterId === "radio"));
  await assert.rejects(loadRadioPlaylist({ playlistUrl: "https://autre" }, { cache, load: async () => { throw new Error("YouTube bloque"); } }), /YouTube bloque/, "sans liste connue, l'erreur remonte");
  await assert.rejects(loadRadioPlaylist({ playlistUrl: "https://vide" }, { cache, load: async () => ({ tracks: [] }) }), /vide ou privée/);
});
