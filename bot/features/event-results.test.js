import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "fwu-results-")), "db.sqlite");
const { db } = await import("../database.js");
const org = await import("../organization.js");
const cfg = await import("./fisc-config.js");
const clans = await import("./clans.js");
await import("./tournament.js");
const tm = await import("./event-teams.js");
const rs = await import("./event-results.js");

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 14, 12);
const START = T0 + 2 * HOUR;
const AFTER = START + HOUR;
let seq = 600;
let G = "";
let E = 0;
const HOST = "900000000000000611";
const U = (n) => `9000000000000007${String(n).padStart(2, "0")}`;
const reset = ({ signups = 4 } = {}) => {
  seq += 1; G = `900000000000000${seq}`;
  E = org.createCommunityEvent(G, HOST, { title: "Tournoi", description: "", startsAt: START, channelId: null }, T0 - HOUR);
  for (let n = 1; n <= signups; n += 1) org.signUpCommunityEvent(G, E, U(n), T0);
};
const wallet = (id) => Number(db.prepare("SELECT balance FROM wallets WHERE guild_id=? AND user_id=?").get(G, id)?.balance ?? 0);
const podium = (a, b, c) => [{ place: 1, id: a }, { place: 2, id: b }, { place: 3, id: c }];
const record = (over = {}) => rs.recordResults({ guildId: G, eventId: E, actorId: HOST, places: podium(U(1), U(2), U(3)), now: AFTER, ...over });
const money = () => Number(db.prepare("SELECT COALESCE(SUM(balance+bank),0) AS n FROM wallets WHERE guild_id=?").get(G).n) + cfg.treasury(G);

test("saisie : après le début, organisateur ou staff, une seule fois, places distinctes, inscrits seulement", () => {
  reset();
  assert.throws(() => record({ now: T0 }), /une fois l'événement commencé/);
  assert.throws(() => record({ actorId: U(1) }), /organisateur ou le staff/);
  assert.throws(() => record({ places: [{ place: 2, id: U(1) }] }), /premier/);
  assert.throws(() => record({ places: podium(U(1), U(1), U(3)) }), /deux places/);
  assert.throws(() => record({ places: podium(U(1), U(9), null) }), /pas inscrit/);
  const r = record({ actorId: U(4), isStaff: true });
  assert.equal(r.status, "pending");
  assert.equal(r.contest_until, AFTER + 24 * HOUR);
  assert.throws(() => record(), /existent déjà/);
  assert.throws(() => db.prepare("INSERT INTO event_results(guild_id,event_id,entered_by,source,contest_until,created_at) VALUES(?,?,?,?,?,?)").run(G, E, HOST, "manual", 0, 0), /UNIQUE/, "un seul résultat vivant, garanti par la base");
});

test("contestation : inscrits seulement, 24 h ; contesté, rien n'est confirmé avant la décision du staff", () => {
  reset();
  record();
  assert.throws(() => rs.contestResult({ guildId: G, eventId: E, actorId: U(9), reason: "Je proteste", now: AFTER }), /inscrits/);
  assert.throws(() => rs.contestResult({ guildId: G, eventId: E, actorId: U(4), reason: "non", now: AFTER }), /Motif/);
  assert.throws(() => rs.contestResult({ guildId: G, eventId: E, actorId: U(4), reason: "Trop tard pour ça", now: AFTER + 25 * HOUR }), /plus être contesté/);
  assert.equal(rs.contestResult({ guildId: G, eventId: E, actorId: U(4), reason: "Le 3e a triché", now: AFTER + HOUR }).status, "contested");
  rs.confirmDueResults(AFTER + 48 * HOUR);
  assert.equal(rs.liveResult(G, E).status, "contested", "la confirmation automatique ignore un résultat contesté");
  const { confirmed } = rs.resolveContest({ guildId: G, eventId: E, actorId: HOST, confirm: false, now: AFTER + 49 * HOUR });
  assert.equal(confirmed, false);
  assert.equal(rs.liveResult(G, E), null);
  assert.equal(record({ places: podium(U(1), U(2), U(4)), now: AFTER + 50 * HOUR }).status, "pending", "nouvelle saisie possible après annulation");
});

test("classement saisonnier : 10 / 6 / 3 points à la confirmation, rattachés à la saison en cours, nouvelle saison à zéro", () => {
  reset();
  clans.startSeason({ guildId: G, name: "Hiver", now: T0 - HOUR });
  record();
  assert.deepEqual(rs.seasonStandings(G, clans.currentSeason(G).id), [], "rien avant la confirmation");
  const done = rs.confirmDueResults(AFTER + 24 * HOUR);
  assert.ok(done.some((r) => r.guild_id === G && r.status === "confirmed"));
  const season = clans.currentSeason(G);
  assert.deepEqual(rs.seasonStandings(G, season.id).map((r) => [r.userId, r.points]), [[U(1), 10], [U(2), 6], [U(3), 3]]);
  rs.confirmDueResults(AFTER + 30 * HOUR);
  assert.equal(rs.seasonStandings(G, season.id)[0].points, 10, "pas de points en double");
  clans.closeSeason({ guildId: G, now: AFTER + 31 * HOUR });
  clans.startSeason({ guildId: G, name: "Printemps", now: AFTER + 31 * HOUR });
  assert.deepEqual(rs.seasonStandings(G, clans.currentSeason(G).id), [], "nouvelle saison : repart de zéro");
  assert.equal(rs.seasonStandings(G, season.id).length, 3, "l'historique de la saison passée reste");
});

test("récompenses : 50 / 30 / 20 depuis la caisse seulement, plafond 10 000, aucun PND créé", () => {
  assert.throws(() => rs.setReward({ guildId: G, eventId: E, amount: 10_001 }), /10.000/);
  reset();
  rs.setReward({ guildId: G, eventId: E, amount: 1000 });
  cfg.changeTreasury(G, 5000);
  const before = money();
  record();
  rs.confirmDueResults(AFTER + 24 * HOUR);
  assert.deepEqual([wallet(U(1)), wallet(U(2)), wallet(U(3))], [500, 300, 200]);
  assert.equal(cfg.treasury(G), 4000);
  assert.equal(money(), before, "la caisse paie, rien n'est créé");
  assert.equal(rs.liveResult(G, E).reward_status, "paid");
  assert.equal(rs.tryPayReward(rs.liveResult(G, E).id, AFTER + 25 * HOUR), 0, "jamais payé deux fois");
  assert.throws(() => rs.setReward({ guildId: G, eventId: E, amount: 2000 }), /confirmés/);
});

test("caisse insuffisante : rien n'est versé, résultat confirmé, paiement retenté puis fait une seule fois", () => {
  reset();
  rs.setReward({ guildId: G, eventId: E, amount: 1000 });
  cfg.changeTreasury(G, 999);
  record();
  rs.confirmDueResults(AFTER + 24 * HOUR);
  const r = rs.liveResult(G, E);
  assert.equal(r.status, "confirmed");
  assert.equal(r.reward_status, "due");
  assert.equal(wallet(U(1)), 0);
  assert.equal(cfg.treasury(G), 999, "tout ou rien, caisse jamais négative");
  cfg.changeTreasury(G, 1);
  rs.confirmDueResults(AFTER + 25 * HOUR);
  rs.confirmDueResults(AFTER + 26 * HOUR);
  assert.equal(wallet(U(1)), 500);
  assert.equal(cfg.treasury(G), 0);
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM event_reward_payments WHERE result_id=?").get(r.id).n), 3);
});

test("équipes : podium d'équipes, points pour chaque membre, part partagée entre coéquipiers", () => {
  reset({ signups: 0 });
  tm.configureTeams({ guildId: G, eventId: E, mode: "libres", size: 2, actorId: HOST, now: T0 });
  const a = tm.createTeam({ guildId: G, eventId: E, name: "Alpha", captainId: U(1), now: T0 });
  const inv = tm.inviteToTeam({ guildId: G, teamId: a.id, actorId: U(1), invitee: { id: U(2), bot: false }, now: T0 }).invite;
  tm.answerInvite({ guildId: G, inviteId: inv.id, actorId: U(2), accept: true, now: T0 });
  const b = tm.createTeam({ guildId: G, eventId: E, name: "Bravo", captainId: U(3), now: T0 });
  rs.setReward({ guildId: G, eventId: E, amount: 1001 });
  cfg.changeTreasury(G, 2000);
  assert.throws(() => record({ places: [{ place: 1, id: 999 }] }), /ne participe pas/);
  record({ places: [{ place: 1, id: a.id }, { place: 2, id: b.id }] });
  rs.confirmDueResults(AFTER + 24 * HOUR);
  assert.deepEqual([wallet(U(1)), wallet(U(2)), wallet(U(3))], [250, 250, 300], "50 % de 1001 = 500, partagés à 250 ; arrondis vers le bas");
  assert.equal(cfg.treasury(G), 2000 - 800, "les restes d'arrondi et la 3e place absente restent dans la caisse");
  assert.deepEqual(rs.seasonStandings(G, null).map((r) => [r.userId, r.points]).sort(), [[U(1), 10], [U(2), 10], [U(3), 6]].sort());
});

test("tournoi du bot : champion, finaliste et demi-finalistes ex aequo", () => {
  reset({ signups: 0 });
  const t = Number(db.prepare("INSERT INTO tournaments(guild_id,channel_id,kind,size,status,creator_id,round,champion_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(G, "1", "morpion", 4, "done", HOST, 2, U(1), T0, T0).lastInsertRowid);
  const match = db.prepare("INSERT INTO tournament_matches(tournament_id,round,slot,p1,p2,winner_id,status) VALUES(?,?,?,?,?,?,'done')");
  match.run(t, 1, 0, U(1), U(3), U(1));
  match.run(t, 1, 1, U(2), U(4), U(2));
  match.run(t, 2, 0, U(1), U(2), U(1));
  assert.deepEqual(rs.tournamentPlaces(G, t), [{ place: 1, id: U(1) }, { place: 2, id: U(2) }, { place: 3, id: U(3) }, { place: 3, id: U(4) }]);
  const r = rs.recordResults({ guildId: G, eventId: E, actorId: HOST, places: rs.tournamentPlaces(G, t), source: "tournament", now: AFTER });
  assert.equal(r.source, "tournament");
  const shares = rs.rewardShares(1000, rs.rankedMembers(r.id));
  assert.deepEqual([shares.get(U(3)), shares.get(U(4))], [100, 100], "le pot de la 3e place est partagé entre ex aequo");
});

test("rôle de vainqueur : sans permission, via role-grant-guard, retiré au bout de 7 jours", async () => {
  assert.match(rs.winnerRoleProblem({ id: "5", permissions: { bitfield: 8n } }, "1"), /aucune permission/);
  assert.match(rs.winnerRoleProblem({ id: "1", permissions: { bitfield: 0n } }, "1"), /ne peut pas/);
  assert.equal(rs.winnerRoleProblem({ id: "5", permissions: { bitfield: 0n } }, "1"), null);

  reset();
  const ROLE = "900000000000000699";
  rs.setReward({ guildId: G, eventId: E, amount: 0, roleId: ROLE });
  record();
  rs.confirmDueResults(AFTER + 24 * HOUR);
  const added = [];
  const removed = [];
  const role = { id: ROLE, managed: false, permissions: { bitfield: 0n } };
  const makeClient = () => ({ guilds: { cache: new Map([[G, {
    id: G, roles: { cache: new Map([[ROLE, role]]) },
    members: { fetch: async (id) => ({ roles: { add: async (r) => { added.push([id, r.id]); }, remove: async (r) => { removed.push([id, r]); } } }) },
  }]]) } });
  let client = makeClient();
  const seen = [];
  const guard = async (_g, r, opts) => { seen.push(opts); return null; };
  await rs.syncWinnerRoles(client, { now: AFTER + 24 * HOUR, grantRefusal: guard, isAllowedGuild: (id) => id === G });
  assert.deepEqual(added, [[U(1), ROLE]], "seul le 1er reçoit le rôle");
  assert.equal(seen[0].automatic, true, "attribution automatique : jamais un rôle protégé");
  await rs.syncWinnerRoles(client, { now: AFTER + 24 * HOUR + 1, grantRefusal: guard, isAllowedGuild: (id) => id === G });
  assert.equal(added.length, 1, "pas deux fois");
  await rs.syncWinnerRoles(client, { now: AFTER + 24 * HOUR + 7 * 24 * HOUR, grantRefusal: guard, isAllowedGuild: (id) => id === G });
  assert.deepEqual(removed, [[U(1), ROLE]]);

  reset();
  rs.setReward({ guildId: G, eventId: E, amount: 0, roleId: ROLE });
  record();
  rs.confirmDueResults(AFTER + 24 * HOUR);
  client = makeClient();
  await rs.syncWinnerRoles(client, { now: AFTER + 24 * HOUR, grantRefusal: async () => "Rôle protégé.", isAllowedGuild: (id) => id === G });
  assert.equal(added.length, 1, "un rôle refusé par la garde n'est jamais donné");
  assert.equal(db.prepare("SELECT refused_reason FROM event_winner_roles WHERE guild_id=?").get(G).refused_reason, "Rôle protégé.");
});

test("commande : récompense réservée à Gérer le serveur, classement public de la saison", async () => {
  reset();
  const replies = [];
  const { handleEventInteraction } = await import("./events.js");
  const command = (sub, who, options = {}, perms = []) => ({
    commandName: "event", guild: { id: G, ownerId: "1" }, guildId: G, user: { id: who }, isChatInputCommand: () => true, isButton: () => false,
    memberPermissions: { has: (p) => perms.includes(p) },
    options: { getSubcommand: () => sub, getInteger: (n) => options[n] ?? null, getString: (n) => options[n] ?? null, getUser: (n) => options[n] ?? null, getRole: (n) => options[n] ?? null },
    reply: async (p) => { replies.push(p); },
  });
  const { PermissionFlagsBits: P } = await import("discord.js");
  await handleEventInteraction(command("recompense", HOST, { id: E, montant: 500 }, [P.ManageEvents]), { now: AFTER });
  assert.match(replies.at(-1).content, /Gérer le serveur/, "Gérer les événements ne suffit pas pour toucher à la caisse");
  await handleEventInteraction(command("recompense", HOST, { id: E, montant: 500, role: { id: "5", permissions: { bitfield: 8n } } }, [P.ManageGuild]), { now: AFTER });
  assert.match(replies.at(-1).content, /aucune permission/);
  await handleEventInteraction(command("resultats", HOST, { id: E, premier: { id: U(1) }, deuxieme: { id: U(2) } }), { now: AFTER });
  assert.equal(replies.at(-1).ephemeral, false);
  assert.deepEqual(replies.at(-1).allowedMentions, { parse: [] });
  await handleEventInteraction(command("contester", U(3), { id: E, motif: "Le podium est faux" }), { now: AFTER });
  await handleEventInteraction(command("trancher", U(3), { id: E, decision: "confirmer" }), { now: AFTER });
  assert.match(replies.at(-1).content, /Seul le staff/);
  await handleEventInteraction(command("trancher", HOST, { id: E, decision: "confirmer" }, [P.ManageEvents]), { now: AFTER });
  assert.match(replies.at(-1).content, /confirmés/);
  await handleEventInteraction(command("classement", U(4)), { now: AFTER });
  assert.match(replies.at(-1).content, /10 pts/);
});

// ——— Audit de finalisation (10/12, §9) ———

test("retrait du rôle impossible sur Discord : signalé et retenté ; rôle supprimé ou erreur réseau distingués", async () => {
  reset();
  const ROLE = "900000000000000698";
  rs.setReward({ guildId: G, eventId: E, amount: 0, roleId: ROLE });
  record();
  rs.confirmDueResults(AFTER + 24 * HOUR);
  const role = { id: ROLE, managed: false, permissions: { bitfield: 0n } };
  let removeFails = true;
  let roleState = "present"; // present | deleted | network
  const roles = { cache: new Map([[ROLE, role]]), fetch: async () => { if (roleState === "network") throw new Error("réseau"); return null; } };
  const client = { guilds: { cache: new Map([[G, {
    id: G, roles,
    members: { fetch: async () => ({ roles: { add: async () => {}, remove: async () => { if (removeFails) throw new Error("Missing Permissions"); } } }) },
  }]]) } };
  const opts = (now, events) => ({ now, grantRefusal: async () => null, isAllowedGuild: (id) => id === G, record: (code) => events.push(code) });
  await rs.syncWinnerRoles(client, opts(AFTER + 24 * HOUR, []));
  const removedAt = () => db.prepare("SELECT removed_at FROM event_winner_roles WHERE guild_id=?").get(G).removed_at;
  const expiry = AFTER + 24 * HOUR + 7 * 24 * HOUR;

  const events = [];
  await rs.syncWinnerRoles(client, opts(expiry, events));
  assert.equal(removedAt(), null, "retrait refusé : la ligne reste à retirer");
  assert.deepEqual(events, ["event_error"], "l'échec est signalé (code fixe)");

  roles.cache.delete(ROLE);
  roleState = "network";
  await rs.syncWinnerRoles(client, opts(expiry + 1, events));
  assert.equal(removedAt(), null, "une erreur réseau n'est pas une suppression");

  roleState = "deleted";
  await rs.syncWinnerRoles(client, opts(expiry + 2, events));
  assert.equal(removedAt(), expiry + 2, "rôle supprimé du serveur : plus rien à retirer");
});

test("double paiement de récompense : un second passage ne verse rien", () => {
  reset();
  cfg.changeTreasury(G, 1000);
  rs.setReward({ guildId: G, eventId: E, amount: 1000 });
  record();
  rs.confirmDueResults(AFTER + 24 * HOUR);
  const result = rs.liveResult(G, E);
  const after = [wallet(U(1)), wallet(U(2)), wallet(U(3)), cfg.treasury(G)];
  rs.tryPayReward(result.id, AFTER + 25 * HOUR);
  rs.confirmDueResults(AFTER + 26 * HOUR);
  assert.deepEqual([wallet(U(1)), wallet(U(2)), wallet(U(3)), cfg.treasury(G)], after);
  assert.deepEqual(after, [500, 300, 200, 0]);
});

test("palmarès de saison : catégorie EVENT distincte (points et vainqueurs, équipe nommée), autres tableaux inchangés", () => {
  reset({ signups: 0 });
  clans.startSeason({ guildId: G, name: "Hiver", now: T0 - 2 * HOUR });
  tm.configureTeams({ guildId: G, eventId: E, mode: "libres", size: 2, actorId: HOST, now: T0 });
  const a = tm.createTeam({ guildId: G, eventId: E, name: "Alpha", captainId: U(1), now: T0 });
  const b = tm.createTeam({ guildId: G, eventId: E, name: "Bravo", captainId: U(3), now: T0 });
  record({ places: [{ place: 1, id: a.id }, { place: 2, id: b.id }] });
  const solo = org.createCommunityEvent(G, HOST, { title: "Quiz", description: "", startsAt: START, channelId: null }, T0 - HOUR);
  org.signUpCommunityEvent(G, solo, U(5), T0);
  rs.recordResults({ guildId: G, eventId: solo, actorId: HOST, places: [{ place: 1, id: U(5) }], now: AFTER });
  rs.confirmDueResults(AFTER + 24 * HOUR);
  const { boards, eventWinners } = clans.closeSeason({ guildId: G, now: AFTER + 25 * HOUR });
  assert.deepEqual(boards.evenements.map((r) => [r.subjectId, r.score]), [[U(1), 10], [U(5), 10], [U(3), 6]]);
  assert.deepEqual(eventWinners.map((w) => w.label), ["Tournoi : équipe Alpha", `Quiz : <@${U(5)}>`]);
  assert.deepEqual(boards.casino, [], "aucun point EVENT dans les statistiques économiques");
  assert.deepEqual(boards.clans, []);
  const fame = clans.hallOfFame(G).map((r) => r.board);
  assert.ok(fame.includes("evenements") && fame.includes("evenements_vainqueurs"));
  assert.deepEqual(clans.hallOfFame(G, { board: "membres" }).filter((r) => r.board !== "membres"), []);
});
