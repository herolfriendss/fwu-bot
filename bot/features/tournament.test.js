import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "pnd-tournament-")), "economy.sqlite");
const { playMove, forfeit, versusGame, versusPayload } = await import("./versus.js");
const t = await import("./tournament.js");

const G = "100000000000000777";
const C = "100000000000000778";
let n = 0;
const member = () => `3000000000000${String(++n).padStart(5, "0")}`;
const noShuffle = { pick: (k) => k - 1 };
const organizer = (id) => ({ id, organizer: true });
// Morpion : le joueur 1 gagne en jouant 0, 1, 2 pendant que le joueur 2 joue 3, 4.
const winAsP1 = (game) => {
  let moves = 0;
  for (const [player, pos] of [[game.p1, 0], [game.p2, 3], [game.p1, 1], [game.p2, 4], [game.p1, 2]]) playMove(game.id, player, pos, moves++);
};
const playingGames = (id) => t.tournamentMatches(id).filter((m) => m.status === "playing").map((m) => versusGame(m.game_id));

test("premier tour : exemptions réparties, jamais deux absents face à face", () => {
  assert.deepEqual(t.firstRoundPairs(["a", "b"]), [["a", "b"]]);
  assert.deepEqual(t.firstRoundPairs(["a", "b", "c"]), [["a", "c"], ["b", null]]);
  const five = t.firstRoundPairs(["a", "b", "c", "d", "e"]);
  assert.equal(five.length, 4);
  assert.ok(five.every(([p1, p2]) => p1 || p2));
});

test("tournoi complet : inscriptions, tours, nul rejoué, champion", () => {
  const creator = member();
  const players = [member(), member(), member(), member()];
  const tour = t.createTournament({ guildId: G, channelId: C, kind: "morpion", size: 4, creatorId: creator });
  assert.throws(() => t.createTournament({ guildId: G, channelId: C, kind: "morpion", size: 4, creatorId: creator }), /déjà en cours/);
  assert.throws(() => t.startTournament(tour.id, organizer(creator), noShuffle), /au moins 2/);
  for (const p of players) t.joinTournament(tour.id, p);
  assert.throws(() => t.joinTournament(tour.id, players[0]), /déjà inscrit/);
  assert.throws(() => t.joinTournament(tour.id, member()), /complet/);
  assert.throws(() => t.startTournament(tour.id, { id: players[0], organizer: false }), /organisateur/);
  t.startTournament(tour.id, organizer(creator), noShuffle);
  assert.throws(() => t.joinTournament(tour.id, member()), /fermées/);
  let games = playingGames(tour.id);
  assert.equal(games.length, 2, "deux demi-finales");
  assert.ok(games.every((g) => g.status === "active" && g.bet === 0));

  // Demi-finale 1 : match nul, rejoué avec les rôles inversés.
  const first = games[0];
  let moves = 0;
  for (const [player, pos] of [[first.p1, 0], [first.p2, 1], [first.p1, 2], [first.p2, 4], [first.p1, 3], [first.p2, 5], [first.p1, 7], [first.p2, 6], [first.p1, 8]]) playMove(first.id, player, pos, moves++);
  assert.equal(versusGame(first.id).winner_id, null);
  const rematch = playingGames(tour.id).find((g) => g.p1 === first.p2);
  assert.ok(rematch && rematch.id !== first.id, "match nul : nouvelle partie");
  winAsP1(rematch);
  // Demi-finale 2 : abandon.
  forfeit(games[1].id, games[1].p1);
  games = playingGames(tour.id);
  assert.equal(games.length, 1, "finale créée");
  assert.equal(t.tournament(tour.id).round, 2);
  winAsP1(games[0]);
  const done = t.tournament(tour.id);
  assert.equal(done.status, "done");
  assert.equal(done.champion_id, games[0].p1);
  const embed = t.tournamentPayload(done).embeds[0];
  assert.match(embed.description, /Champion/);
  assert.ok(embed.fields.some((f) => f.name === "Finale"));
});

test("3 inscrits : un qualifié d'office, la finale se joue ensuite", () => {
  const creator = member();
  const tour = t.createTournament({ guildId: G, channelId: "100000000000000779", kind: "puissance4", size: 4, creatorId: creator });
  for (let i = 0; i < 3; i += 1) t.joinTournament(tour.id, member());
  t.startTournament(tour.id, organizer(creator), noShuffle);
  const matches = t.tournamentMatches(tour.id);
  assert.equal(matches.filter((m) => m.status === "done").length, 1, "exemption validée");
  const [semi] = playingGames(tour.id);
  forfeit(semi.id, semi.p2);
  const [final] = playingGames(tour.id);
  assert.equal(final.kind, "puissance4");
  assert.equal(t.tournament(tour.id).round, 2);
});

test("annulation : parties arrêtées sans gagnant, seulement par l'organisateur", () => {
  const creator = member();
  const tour = t.createTournament({ guildId: G, channelId: "100000000000000780", kind: "morpion", size: 8, creatorId: creator });
  for (let i = 0; i < 4; i += 1) t.joinTournament(tour.id, member());
  t.startTournament(tour.id, organizer(creator), noShuffle);
  const [game] = playingGames(tour.id);
  assert.throws(() => t.cancelTournament(tour.id, { id: member(), organizer: false }), /organisateur/);
  t.cancelTournament(tour.id, { id: creator, organizer: false });
  assert.equal(t.tournament(tour.id).status, "cancelled");
  assert.equal(versusGame(game.id).status, "cancelled");
  assert.match(versusPayload(versusGame(game.id)).content, /tournoi a été annulé/);
  assert.equal(versusGame(game.id).winner_id, null);
});

test("organisateur : gérer le serveur, les événements ou administrateur", () => {
  const perms = (flags) => ({ permissions: { has: (flag) => flags.includes(flag) } });
  assert.equal(t.canOrganize(perms([1n << 5n])), true);
  assert.equal(t.canOrganize(perms([1n << 33n])), true);
  assert.equal(t.canOrganize(perms([])), false);
  assert.equal(t.canOrganize(null), false);
});
