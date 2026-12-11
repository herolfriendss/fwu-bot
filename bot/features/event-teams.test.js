import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "fwu-teams-")), "db.sqlite");
const { db } = await import("../database.js");
const org = await import("../organization.js");
const tm = await import("./event-teams.js");

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 14, 12);
let seq = 400;
let G = "";
let E = 0;
const HOST = "900000000000000411";
const U = (n) => `9000000000000005${String(n).padStart(2, "0")}`;
const member = (n) => ({ id: U(n), bot: false });
const reset = (mode = "libres", size = 3) => {
  seq += 1; G = `900000000000000${seq}`;
  E = org.createCommunityEvent(G, HOST, { title: "Tournoi", description: "", startsAt: T0 + 48 * HOUR, channelId: null }, T0 - HOUR);
  if (mode !== "aucune") tm.configureTeams({ guildId: G, eventId: E, mode, size, actorId: HOST, now: T0 });
};
const invite = (teamId, from, to, now = T0) => tm.inviteToTeam({ guildId: G, teamId, actorId: U(from), invitee: member(to), now }).invite;
const accept = (inv, who, now = T0) => tm.answerInvite({ guildId: G, inviteId: inv.id, actorId: U(who), accept: true, now });

test("réglage : organisateur ou staff, taille 2 à 10, pas de changement de mode une fois les équipes créées", () => {
  reset("aucune");
  assert.throws(() => tm.configureTeams({ guildId: G, eventId: E, mode: "libres", size: 3, actorId: U(1), now: T0 }), /organisateur ou le staff/);
  assert.equal(tm.configureTeams({ guildId: G, eventId: E, mode: "libres", size: 3, actorId: U(1), isStaff: true, now: T0 }).team_size, 3);
  assert.throws(() => tm.configureTeams({ guildId: G, eventId: E, mode: "libres", size: 1, actorId: HOST, now: T0 }), /2 à 10/);
  assert.throws(() => tm.configureTeams({ guildId: G, eventId: E, mode: "libres", size: 11, actorId: HOST, now: T0 }), /2 à 10/);
  const team = tm.createTeam({ guildId: G, eventId: E, name: "Les Bleus", captainId: U(1), now: T0 });
  accept(invite(team.id, 1, 2), 2);
  assert.throws(() => tm.configureTeams({ guildId: G, eventId: E, mode: "tirage", size: 3, actorId: HOST, now: T0 }), /taille plus grande/);
  assert.throws(() => tm.configureTeams({ guildId: G, eventId: E, mode: "libres", size: 2, actorId: HOST, now: T0 }), /taille plus grande/, "réduire la taille est refusé une fois des équipes formées");
  assert.equal(tm.configureTeams({ guildId: G, eventId: E, mode: "libres", size: 5, actorId: HOST, now: T0 }).team_size, 5);
});

test("équipes libres : capitaine inscrit, nom unique, un seul groupe par membre et par événement", () => {
  reset();
  const team = tm.createTeam({ guildId: G, eventId: E, name: "  Les   Bleus ", captainId: U(1), now: T0 });
  assert.equal(team.name, "Les Bleus");
  assert.equal(org.listCommunityEventSignups(G, E).length, 1, "le capitaine est inscrit");
  assert.throws(() => tm.createTeam({ guildId: G, eventId: E, name: "les bleus", captainId: U(2), now: T0 }), /déjà pris/);
  assert.throws(() => tm.createTeam({ guildId: G, eventId: E, name: "Autre", captainId: U(1), now: T0 }), /déjà partie d'une équipe/);
  const other = tm.createTeam({ guildId: G, eventId: E, name: "Les Rouges", captainId: U(2), now: T0 });
  assert.throws(() => invite(other.id, 2, 1), /déjà partie d'une équipe/);
  assert.throws(() => db.prepare("INSERT INTO event_team_members(guild_id,event_id,user_id,team_id,joined_at) VALUES(?,?,?,?,?)").run(G, E, U(1), other.id, T0), /UNIQUE|PRIMARY/, "garanti par la base");
  assert.throws(() => tm.createTeam({ guildId: G, eventId: E, name: "@everyone".slice(0, 1), captainId: U(3), now: T0 }), /Nom d'équipe/);
});

test("invitations : seul le capitaine invite, l'invité accepte lui-même, taille et anti-spam respectés", () => {
  reset("libres", 3);
  const team = tm.createTeam({ guildId: G, eventId: E, name: "Alpha", captainId: U(1), now: T0 });
  assert.throws(() => invite(team.id, 2, 3), /Seul le capitaine/);
  assert.throws(() => tm.inviteToTeam({ guildId: G, teamId: team.id, actorId: U(1), invitee: { id: U(9), bot: true }, now: T0 }), /bot/);
  const i2 = invite(team.id, 1, 2);
  assert.throws(() => invite(team.id, 1, 2), /déjà une invitation/);
  const i3 = invite(team.id, 1, 3);
  assert.throws(() => invite(team.id, 1, 4), /complète/, "1 membre + 2 invitations = 3");
  assert.throws(() => tm.answerInvite({ guildId: G, inviteId: i2.id, actorId: U(3), accept: true, now: T0 }), /ne t'est pas adressée/);
  assert.equal(accept(i2, 2).accepted, true);
  assert.throws(() => accept(i2, 2), /plus valable/, "pas de double acceptation");
  assert.equal(tm.answerInvite({ guildId: G, inviteId: i3.id, actorId: U(3), accept: false, now: T0 }).accepted, false);
  assert.deepEqual(tm.teamMembers(team.id), [U(1), U(2)]);
  assert.equal(org.listCommunityEventSignups(G, E).length, 2, "rejoindre une équipe inscrit à l'événement");

  reset("libres", 10);
  const big = tm.createTeam({ guildId: G, eventId: E, name: "Grande", captainId: U(1), now: T0 });
  for (let n = 2; n <= 6; n += 1) invite(big.id, 1, n);
  assert.throws(() => invite(big.id, 1, 7), /5 invitations en attente/);
});

test("invitation expirée après 24 h ; acceptations concurrentes : jamais plus que la taille ni deux équipes", () => {
  reset("libres", 2);
  const a = tm.createTeam({ guildId: G, eventId: E, name: "AA", captainId: U(1), now: T0 });
  const late = invite(a.id, 1, 2);
  assert.throws(() => accept(late, 2, T0 + 25 * HOUR), /expiré/);
  const b = tm.createTeam({ guildId: G, eventId: E, name: "BB", captainId: U(3), now: T0 });
  const ia = invite(a.id, 1, 4, T0 + 25 * HOUR);
  const ib = invite(b.id, 3, 4, T0 + 25 * HOUR);
  accept(ia, 4, T0 + 25 * HOUR);
  assert.throws(() => accept(ib, 4, T0 + 25 * HOUR), /déjà partie d'une équipe/, "un seul groupe même avec deux invitations");
  assert.equal(tm.teamOf(G, E, U(4)).id, a.id);
  // L'équipe A est complète (2) : une invitation acceptée trop tard est refusée.
  db.prepare("INSERT INTO event_team_invites(guild_id,team_id,user_id,invited_by,created_at,expires_at) VALUES(?,?,?,?,?,?)").run(G, a.id, U(5), U(1), T0 + 25 * HOUR, T0 + 48 * HOUR);
  const forced = db.prepare("SELECT id FROM event_team_invites WHERE user_id=? AND team_id=?").get(U(5), a.id);
  assert.throws(() => tm.answerInvite({ guildId: G, inviteId: forced.id, actorId: U(5), accept: true, now: T0 + 25 * HOUR }), /complète/);
});

test("capitaine transférable ; départ du capitaine et dissolution de l'équipe vide ; quitter l'événement fait quitter l'équipe", () => {
  reset("libres", 4);
  const team = tm.createTeam({ guildId: G, eventId: E, name: "Gamma", captainId: U(1), now: T0 });
  accept(invite(team.id, 1, 2), 2, T0 + 1);
  accept(invite(team.id, 1, 3), 3, T0 + 2);
  assert.throws(() => tm.transferCaptain({ guildId: G, teamId: team.id, actorId: U(2), newCaptainId: U(3), now: T0 }), /Seul le capitaine/);
  assert.throws(() => tm.transferCaptain({ guildId: G, teamId: team.id, actorId: U(1), newCaptainId: U(9), now: T0 }), /faire partie/);
  assert.equal(tm.transferCaptain({ guildId: G, teamId: team.id, actorId: U(1), newCaptainId: U(3), now: T0 }).captain_id, U(3));
  const left = tm.leaveTeam({ guildId: G, eventId: E, userId: U(3), now: T0 + 3 });
  assert.equal(left.captainId, U(1), "le plus ancien membre devient capitaine");
  tm.leaveEventAndTeam(G, E, U(2), T0 + 4);
  assert.equal(tm.teamOf(G, E, U(2)), null);
  assert.ok(!org.listCommunityEventSignups(G, E).some((s) => s.userId === U(2)));
  const last = tm.leaveTeam({ guildId: G, eventId: E, userId: U(1), now: T0 + 5 });
  assert.equal(last.dissolved, true);
  assert.equal(tm.teamsOf(G, E).length, 0);
  assert.ok(tm.createTeam({ guildId: G, eventId: E, name: "Gamma", captainId: U(5), now: T0 + 6 }), "le nom d'une équipe dissoute est libre");
});

test("équipes figées quand l'événement a commencé ou est annulé", () => {
  reset("libres", 3);
  const team = tm.createTeam({ guildId: G, eventId: E, name: "Delta", captainId: U(1), now: T0 });
  assert.throws(() => invite(team.id, 1, 2, T0 + 48 * HOUR), /commencé/);
  assert.throws(() => tm.leaveTeam({ guildId: G, eventId: E, userId: U(1), now: T0 + 49 * HOUR }), /commencé/);
  org.cancelCommunityEvent(G, E, HOST, { now: T0 });
  assert.throws(() => tm.createTeam({ guildId: G, eventId: E, name: "Epsilon", captainId: U(2), now: T0 }), /annulé/);
});

test("tirage au sort : équilibré, chaque inscrit dans une seule équipe, nouveau tirage qui remplace l'ancien", () => {
  const teams = tm.splitIntoTeams(["a", "b", "c", "d", "e", "f", "g"], 3, () => 0);
  assert.deepEqual(teams.map((t) => t.length), [3, 2, 2]);
  assert.deepEqual(teams.flat().sort(), ["a", "b", "c", "d", "e", "f", "g"]);

  reset("tirage", 3);
  assert.throws(() => tm.createTeam({ guildId: G, eventId: E, name: "Libre", captainId: U(1), now: T0 }), /tirées au sort/);
  for (let n = 1; n <= 7; n += 1) org.signUpCommunityEvent(G, E, U(n), T0 - HOUR + n);
  assert.throws(() => tm.drawTeams({ guildId: G, eventId: E, actorId: U(1), now: T0 }), /organisateur ou le staff/);
  const first = tm.drawTeams({ guildId: G, eventId: E, actorId: HOST, now: T0 });
  assert.deepEqual(first.map((t) => t.members.length).sort(), [2, 2, 3]);
  const drawnIds = first.flatMap((t) => t.members).sort();
  assert.deepEqual(drawnIds, Array.from({ length: 7 }, (_, i) => U(i + 1)).sort());
  const second = tm.drawTeams({ guildId: G, eventId: E, actorId: HOST, now: T0 + 1 });
  assert.equal(tm.teamsOf(G, E).length, second.length, "l'ancien tirage est dissous");
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM event_team_members WHERE guild_id=? AND event_id=?").get(G, E).n), 7);
});

test("commande et boutons : réponses privées, invitation publique qui ne mentionne que l'invité", async () => {
  reset("libres", 3);
  const replies = [];
  const command = (sub, who, options = {}) => ({
    commandName: "equipe", guild: { id: G, ownerId: "1" }, guildId: G, user: { id: who }, isChatInputCommand: () => true, isButton: () => false,
    memberPermissions: { has: () => false },
    options: { getSubcommand: () => sub, getInteger: (n) => options[n] ?? null, getString: (n) => options[n] ?? null, getUser: (n) => options[n] ?? null },
    reply: async (p) => { replies.push(p); },
  });
  await tm.handleTeamInteraction(command("creer", U(1), { evenement: E, nom: "Zeta" }), { now: T0 });
  assert.equal(replies.at(-1).ephemeral, true);
  const team = tm.teamOf(G, E, U(1));
  await tm.handleTeamInteraction(command("inviter", U(1), { equipe: team.id, membre: member(2) }), { now: T0 });
  assert.equal(replies.at(-1).ephemeral, false);
  assert.deepEqual(replies.at(-1).allowedMentions, { parse: [], users: [U(2)] });
  const inviteId = Number(replies.at(-1).components[0].components[0].data.custom_id.split(":")[2]);
  const press = (who) => tm.handleTeamInteraction({ customId: `equipe:accept:${inviteId}`, guildId: G, user: { id: who }, isButton: () => true, reply: async (p) => replies.push(p) }, { now: T0 });
  await press(U(3));
  assert.match(replies.at(-1).content, /ne t'est pas adressée/);
  await press(U(2));
  assert.match(replies.at(-1).content, /rejoint \*\*Zeta\*\*/);
  await tm.handleTeamInteraction(command("liste", U(5), { evenement: E }), { now: T0 });
  assert.match(replies.at(-1).content, /Zeta.*\(2\/3\)/);
});

// ——— Audit de finalisation (10/12, §9) ———

test("équipes incomplètes : tirage avec un reste réparti sans laisser personne de côté, équipe libre d'un seul membre conservée", () => {
  reset("tirage", 4);
  for (let n = 1; n <= 5; n += 1) org.signUpCommunityEvent(G, E, U(n), T0);
  const groups = tm.drawTeams({ guildId: G, eventId: E, actorId: HOST, now: T0, roll: () => 0 });
  assert.deepEqual(groups.map((g) => g.members.length).sort(), [2, 3], "5 inscrits, taille 4 : 2 équipes équilibrées");
  assert.equal(new Set(groups.flatMap((g) => g.members)).size, 5, "chaque inscrit une fois");

  reset("libres", 3);
  org.signUpCommunityEvent(G, E, U(1), T0);
  const team = tm.createTeam({ guildId: G, eventId: E, name: "Solo", captainId: U(1), now: T0 });
  assert.deepEqual(tm.teamMembers(team.id), [U(1)], "une équipe incomplète reste valable");
});
