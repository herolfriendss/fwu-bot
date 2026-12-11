// EVENT — résultats, classement saisonnier et récompenses (décision 164 : E-4 C et E-5 C de la décision 159).
//
// Résultats
//  • saisis par l'organisateur ou le staff une fois l'événement commencé (1er, 2e, 3e ; membres, ou équipes si
//    l'événement en a), ou calculés à partir d'un tournoi du bot (`/tournoi`) : champion 1er, finaliste 2e,
//    demi-finalistes 3es ex aequo ;
//  • contestables pendant 24 h par tout inscrit ; un résultat contesté attend la décision du staff (confirmer
//    ou annuler ; annulé, il peut être saisi de nouveau) ; sans contestation il est confirmé au bout de 24 h ;
//  • rien n'est versé ni attribué avant la confirmation.
// Classement saisonnier
//  • 10, 6 et 3 points par membre classé 1er, 2e, 3e ; rattaché à la saison en cours de `/saison` (ou « hors
//    saison » s'il n'y en a pas) : une nouvelle saison repart donc de zéro, l'historique est gardé.
// Récompenses (staff seulement, car l'argent vient de la caisse)
//  • au plus 10 000 PND par événement, prises **uniquement** dans la caisse du serveur : 50 % au 1er, 30 % au
//    2e, 20 % au 3e, partagés entre les membres d'une équipe ou les ex aequo ; arrondis vers le bas, le reste
//    ne sort pas de la caisse ; tout ou rien : si la caisse ne suffit pas, rien n'est versé et le paiement est
//    retenté plus tard ; jamais de PND créés, jamais de caisse négative, jamais de double paiement ;
//  • rôle de vainqueur facultatif, sans aucune permission, donné au 1er pour 7 jours via `role-grant-guard`
//    (attribution automatique : un rôle protégé est toujours refusé), puis retiré.
import { PermissionFlagsBits as P } from "discord.js";
import { db, transaction } from "../database.js";
import { changeTreasury } from "./fisc-config.js";
import { move } from "./fisc.js";
import { currentSeason } from "./clans.js";
import { teamById, teamMembers } from "./event-teams.js";
import { roleGrantRefusal } from "../role-grant-guard.js";

export const RESULT_RULES = Object.freeze({ contestMs: 24 * 3_600_000, points: [10, 6, 3], rewardMax: 10_000, shares: [50, 30, 20], winnerRoleMs: 7 * 24 * 3_600_000, reasonMax: 300 });
const fmt = (n) => `${Number(n).toLocaleString("fr-FR")} PND`;
const ts = (ms, style = "F") => `<t:${Math.floor(Number(ms) / 1000)}:${style}>`;

function addColumnOnce(sql) {
  try { db.exec(sql); } catch (error) { if (!/duplicate column name/i.test(String(error?.message ?? ""))) throw error; }
}
addColumnOnce("ALTER TABLE events ADD COLUMN reward_pnd INTEGER NOT NULL DEFAULT 0");
addColumnOnce("ALTER TABLE events ADD COLUMN winner_role_id TEXT");
db.exec(`
  CREATE TABLE IF NOT EXISTS event_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, event_id INTEGER NOT NULL, entered_by TEXT NOT NULL,
    source TEXT NOT NULL CHECK(source IN ('manual','tournament')), season_id INTEGER,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','contested','confirmed','voided')),
    contest_until INTEGER NOT NULL, contested_by TEXT, contest_reason TEXT, resolved_by TEXT,
    reward_total INTEGER NOT NULL DEFAULT 0, reward_status TEXT NOT NULL DEFAULT 'none' CHECK(reward_status IN ('none','due','paid')),
    winner_role_id TEXT, roles_granted INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, confirmed_at INTEGER, paid_at INTEGER
  );
  CREATE UNIQUE INDEX IF NOT EXISTS event_results_live_idx ON event_results(guild_id, event_id) WHERE status <> 'voided';
  CREATE TABLE IF NOT EXISTS event_result_places (
    result_id INTEGER NOT NULL, place INTEGER NOT NULL CHECK(place BETWEEN 1 AND 3), subject_type TEXT NOT NULL CHECK(subject_type IN ('user','team')),
    subject_id TEXT NOT NULL, PRIMARY KEY (result_id, subject_type, subject_id)
  );
  CREATE TABLE IF NOT EXISTS event_season_points (
    guild_id TEXT NOT NULL, season_id INTEGER, event_id INTEGER NOT NULL, user_id TEXT NOT NULL, place INTEGER NOT NULL,
    points INTEGER NOT NULL, awarded_at INTEGER NOT NULL, PRIMARY KEY (guild_id, event_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS event_reward_payments (
    result_id INTEGER NOT NULL, user_id TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount > 0), paid_at INTEGER NOT NULL,
    PRIMARY KEY (result_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS event_winner_roles (
    guild_id TEXT NOT NULL, user_id TEXT NOT NULL, role_id TEXT NOT NULL, result_id INTEGER NOT NULL,
    granted_at INTEGER, expires_at INTEGER NOT NULL, removed_at INTEGER, refused_reason TEXT,
    PRIMARY KEY (result_id, user_id)
  );
`);

const eventRow = (guildId, eventId) => db.prepare("SELECT * FROM events WHERE guild_id=? AND id=?").get(String(guildId), Number(eventId)) ?? null;
export const liveResult = (guildId, eventId) => db.prepare("SELECT * FROM event_results WHERE guild_id=? AND event_id=? AND status<>'voided'").get(String(guildId), Number(eventId)) ?? null;
export const resultPlaces = (resultId) => db.prepare("SELECT place, subject_type, subject_id FROM event_result_places WHERE result_id=? ORDER BY place, subject_id").all(Number(resultId)).map((r) => ({ ...r }));

/** Membres classés : { userId, place } (une équipe donne tous ses membres). */
export function rankedMembers(resultId) {
  const out = [];
  const seen = new Set();
  for (const p of resultPlaces(resultId)) {
    const ids = p.subject_type === "team" ? teamMembers(Number(p.subject_id)) : [p.subject_id];
    for (const userId of ids) if (!seen.has(userId)) { seen.add(userId); out.push({ userId, place: p.place, subject: `${p.subject_type}:${p.subject_id}` }); }
  }
  return out;
}

/** Pur : part de chaque membre. `ranked` : [{ userId, place, subject }]. Somme ≤ total. */
export function rewardShares(total, ranked) {
  const out = new Map();
  for (const place of [1, 2, 3]) {
    const atPlace = ranked.filter((r) => r.place === place);
    if (!atPlace.length) continue;
    const pot = Math.floor((total * RESULT_RULES.shares[place - 1]) / 100);
    const subjects = [...new Set(atPlace.map((r) => r.subject))];
    const perSubject = Math.floor(pot / subjects.length);
    for (const subject of subjects) {
      const members = atPlace.filter((r) => r.subject === subject);
      const each = Math.floor(perSubject / members.length);
      if (each > 0) for (const m of members) out.set(m.userId, (out.get(m.userId) ?? 0) + each);
    }
  }
  return out;
}

/** Récompense et rôle de vainqueur (staff). Modifiable tant que le résultat n'est pas confirmé. */
export function setReward({ guildId, eventId, amount, roleId = null }) {
  if (!Number.isInteger(amount) || amount < 0 || amount > RESULT_RULES.rewardMax) throw new Error(`Récompense : de 0 à ${fmt(RESULT_RULES.rewardMax)} par événement.`);
  return transaction(() => {
    const event = eventRow(guildId, eventId);
    if (!event) throw new Error("Événement introuvable sur ce serveur.");
    if (event.cancelled_at != null) throw new Error("Cet événement est annulé.");
    const result = liveResult(guildId, eventId);
    if (result?.status === "confirmed") throw new Error("Les résultats sont confirmés : la récompense ne change plus.");
    db.prepare("UPDATE events SET reward_pnd=?, winner_role_id=? WHERE guild_id=? AND id=?").run(amount, roleId, String(guildId), Number(eventId));
    return eventRow(guildId, eventId);
  });
}

/** Pur : contrôle d'un rôle de vainqueur (aucune permission, pas géré par une intégration, pas @everyone). */
export function winnerRoleProblem(role, guildId) {
  if (!role) return "Rôle introuvable.";
  if (role.id === guildId || role.managed) return "Ce rôle ne peut pas être donné.";
  if (BigInt(role.permissions?.bitfield ?? 0n) !== 0n) return "Le rôle de vainqueur ne doit avoir aucune permission.";
  return null;
}

/** Places à partir d'un tournoi terminé du bot. */
export function tournamentPlaces(guildId, tournamentId) {
  const t = db.prepare("SELECT * FROM tournaments WHERE guild_id=? AND id=?").get(String(guildId), Number(tournamentId));
  if (!t) throw new Error("Tournoi introuvable sur ce serveur.");
  if (t.status !== "done" || !t.champion_id) throw new Error("Ce tournoi n'est pas terminé.");
  const matches = db.prepare("SELECT * FROM tournament_matches WHERE tournament_id=? AND status='done' ORDER BY round DESC, slot").all(t.id);
  const lastRound = Math.max(...matches.map((m) => Number(m.round)));
  const loser = (m) => (m.winner_id === m.p1 ? m.p2 : m.p1);
  const final = matches.find((m) => Number(m.round) === lastRound);
  const semis = matches.filter((m) => Number(m.round) === lastRound - 1);
  const places = [{ place: 1, id: t.champion_id }];
  if (final && loser(final)) places.push({ place: 2, id: loser(final) });
  for (const semi of semis) if (loser(semi)) places.push({ place: 3, id: loser(semi) });
  return places;
}

/**
 * Saisie des résultats. `places` : [{ place, id }] (id de membre, ou d'équipe si l'événement a des équipes).
 * Un seul résultat vivant par événement (index unique) : une double saisie est refusée.
 */
export function recordResults({ guildId, eventId, actorId, isStaff = false, places, source = "manual", now = Date.now() }) {
  return transaction(() => {
    const event = eventRow(guildId, eventId);
    if (!event) throw new Error("Événement introuvable sur ce serveur.");
    if (event.cancelled_at != null) throw new Error("Cet événement est annulé.");
    if (Number(event.starts_at) > now) throw new Error("Les résultats se saisissent une fois l'événement commencé.");
    if (event.host_id !== String(actorId) && !isStaff) throw new Error("Seul l'organisateur ou le staff saisit les résultats.");
    if (liveResult(guildId, eventId)) throw new Error("Des résultats existent déjà pour cet événement.");
    const teams = event.team_mode && event.team_mode !== "aucune" && source === "manual";
    const clean = places.filter((p) => p.id != null && p.id !== "");
    if (!clean.some((p) => p.place === 1)) throw new Error("Indique au moins le premier.");
    const ids = clean.map((p) => String(p.id));
    if (new Set(ids).size !== ids.length) throw new Error("Un même participant ne peut pas occuper deux places.");
    for (const p of clean) {
      if (teams) {
        const team = teamById(guildId, p.id);
        if (!team || Number(team.event_id) !== Number(eventId) || team.dissolved_at) throw new Error(`L'équipe #${p.id} ne participe pas à cet événement.`);
      } else if (source === "manual") {
        const signed = db.prepare("SELECT 1 FROM event_signups WHERE guild_id=? AND event_id=? AND user_id=?").get(String(guildId), Number(eventId), String(p.id));
        if (!signed) throw new Error(`<@${p.id}> n'est pas inscrit(e) à cet événement.`);
      }
    }
    const info = db.prepare(`INSERT INTO event_results(guild_id,event_id,entered_by,source,season_id,contest_until,reward_total,winner_role_id,created_at)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(String(guildId), Number(eventId), String(actorId), source, currentSeason(String(guildId))?.id ?? null,
      now + RESULT_RULES.contestMs, Number(event.reward_pnd ?? 0), event.winner_role_id ?? null, now);
    const insert = db.prepare("INSERT INTO event_result_places(result_id,place,subject_type,subject_id) VALUES(?,?,?,?)");
    for (const p of clean) insert.run(info.lastInsertRowid, p.place, teams ? "team" : "user", String(p.id));
    return db.prepare("SELECT * FROM event_results WHERE id=?").get(info.lastInsertRowid);
  });
}

/** Contestation par un inscrit, pendant 24 h. */
export function contestResult({ guildId, eventId, actorId, reason, now = Date.now() }) {
  const text = String(reason ?? "").replace(/@/g, "＠").trim();
  if (text.length < 5 || text.length > RESULT_RULES.reasonMax) throw new Error(`Motif : 5 à ${RESULT_RULES.reasonMax} caractères.`);
  return transaction(() => {
    const result = liveResult(guildId, eventId);
    if (!result) throw new Error("Aucun résultat à contester pour cet événement.");
    const signed = db.prepare("SELECT 1 FROM event_signups WHERE guild_id=? AND event_id=? AND user_id=?").get(String(guildId), Number(eventId), String(actorId));
    if (!signed) throw new Error("Seuls les inscrits peuvent contester.");
    if (result.status !== "pending" || Number(result.contest_until) <= now) throw new Error("Ce résultat ne peut plus être contesté.");
    db.prepare("UPDATE event_results SET status='contested', contested_by=?, contest_reason=? WHERE id=? AND status='pending'").run(String(actorId), text, result.id);
    return db.prepare("SELECT * FROM event_results WHERE id=?").get(result.id);
  });
}

/** Le staff tranche une contestation : confirmer (tout est versé) ou annuler (nouvelle saisie possible). */
export function resolveContest({ guildId, eventId, actorId, confirm, now = Date.now() }) {
  return transaction(() => {
    const result = liveResult(guildId, eventId);
    if (!result || result.status !== "contested") throw new Error("Aucune contestation en cours pour cet événement.");
    if (!confirm) {
      db.prepare("UPDATE event_results SET status='voided', resolved_by=? WHERE id=? AND status='contested'").run(String(actorId), result.id);
      return { result: { ...result, status: "voided" }, confirmed: false };
    }
    return { result: confirmResult(result, now, String(actorId)), confirmed: true };
  });
}

/** Confirme un résultat (dans une transaction) : points de saison, puis paiement tout-ou-rien. */
function confirmResult(result, now, resolvedBy = null) {
  const changed = db.prepare("UPDATE event_results SET status='confirmed', confirmed_at=?, resolved_by=COALESCE(?,resolved_by), reward_status=CASE WHEN reward_total>0 THEN 'due' ELSE 'none' END WHERE id=? AND status IN ('pending','contested')")
    .run(now, resolvedBy, result.id);
  if (!Number(changed.changes)) throw new Error("Ce résultat vient d'être traité.");
  const ranked = rankedMembers(result.id);
  const award = db.prepare("INSERT OR IGNORE INTO event_season_points(guild_id,season_id,event_id,user_id,place,points,awarded_at) VALUES(?,?,?,?,?,?,?)");
  for (const r of ranked) award.run(result.guild_id, result.season_id, result.event_id, r.userId, r.place, RESULT_RULES.points[r.place - 1], now);
  if (result.winner_role_id) {
    const role = db.prepare("INSERT OR IGNORE INTO event_winner_roles(guild_id,user_id,role_id,result_id,expires_at) VALUES(?,?,?,?,?)");
    for (const r of ranked.filter((x) => x.place === 1)) role.run(result.guild_id, r.userId, result.winner_role_id, result.id, now + RESULT_RULES.winnerRoleMs);
  }
  // Caisse insuffisante : seul le paiement est annulé (point de sauvegarde) ; la confirmation reste, le paiement est retenté.
  try { tryPayReward(result.id, now); } catch (error) { if (error?.code !== "treasury_insufficient") throw error; }
  return db.prepare("SELECT * FROM event_results WHERE id=?").get(result.id);
}

/** Paiement depuis la caisse, tout ou rien, une seule fois (garde sur reward_status). Retourne le total versé. */
export function tryPayReward(resultId, now = Date.now()) {
  return transaction(() => {
    const result = db.prepare("SELECT * FROM event_results WHERE id=?").get(Number(resultId));
    if (!result || result.status !== "confirmed" || result.reward_status !== "due") return 0;
    const shares = rewardShares(Math.min(Number(result.reward_total), RESULT_RULES.rewardMax), rankedMembers(result.id));
    const total = [...shares.values()].reduce((a, b) => a + b, 0);
    const claimed = db.prepare("UPDATE event_results SET reward_status='paid', paid_at=? WHERE id=? AND reward_status='due'").run(now, result.id);
    if (!Number(claimed.changes)) return 0;
    if (total > 0) {
      try { changeTreasury(result.guild_id, -total); } catch {
        // Caisse insuffisante : on n'a rien versé ; la transaction est annulée et le paiement reste dû.
        throw Object.assign(new Error("treasury_insufficient"), { code: "treasury_insufficient" });
      }
      const record = db.prepare("INSERT INTO event_reward_payments(result_id,user_id,amount,paid_at) VALUES(?,?,?,?)");
      for (const [userId, amount] of shares) { move(result.guild_id, userId, amount, "event_reward"); record.run(result.id, userId, amount, now); }
    }
    return total;
  });
}

/** Tâche périodique : confirme les résultats non contestés au bout de 24 h et retente les paiements dus. */
export function confirmDueResults(now = Date.now(), { isAllowedGuild = () => true } = {}) {
  const done = [];
  for (const row of db.prepare("SELECT * FROM event_results WHERE status='pending' AND contest_until<=?").all(now)) {
    if (!isAllowedGuild(row.guild_id)) continue;
    done.push(transaction(() => confirmResult(row, now)));
  }
  for (const row of db.prepare("SELECT id, guild_id FROM event_results WHERE status='confirmed' AND reward_status='due'").all()) {
    if (!isAllowedGuild(row.guild_id)) continue;
    try { tryPayReward(row.id, now); } catch (error) { if (error?.code !== "treasury_insufficient") throw error; }
  }
  return done;
}

/** Rôles de vainqueur : attribution (via role-grant-guard, automatique) et retrait au bout de 7 jours. */
export async function syncWinnerRoles(client, { now = Date.now(), isAllowedGuild = () => true, record = () => {}, grantRefusal = roleGrantRefusal } = {}) {
  for (const row of db.prepare("SELECT * FROM event_winner_roles WHERE granted_at IS NULL AND refused_reason IS NULL AND expires_at>?").all(now)) {
    if (!isAllowedGuild(row.guild_id)) continue;
    const guild = client.guilds.cache.get(row.guild_id);
    if (!guild) continue;
    const role = guild.roles.cache.get(row.role_id) ?? await guild.roles.fetch(row.role_id).catch(() => null);
    const refusal = winnerRoleProblem(role, guild.id) ?? await grantRefusal(guild, role, { automatic: true, targetId: row.user_id });
    if (refusal) { db.prepare("UPDATE event_winner_roles SET refused_reason=? WHERE result_id=? AND user_id=?").run(refusal.slice(0, 200), row.result_id, row.user_id); continue; }
    const member = await guild.members.fetch(row.user_id).catch(() => null);
    if (!member) continue;
    const ok = await member.roles.add(role, "Vainqueur d'un événement (7 jours)").then(() => true, () => false);
    if (ok) db.prepare("UPDATE event_winner_roles SET granted_at=? WHERE result_id=? AND user_id=?").run(now, row.result_id, row.user_id);
    else record("event_error");
  }
  for (const row of db.prepare("SELECT * FROM event_winner_roles WHERE granted_at IS NOT NULL AND removed_at IS NULL AND expires_at<=?").all(now)) {
    if (!isAllowedGuild(row.guild_id)) continue;
    const guild = client.guilds.cache.get(row.guild_id);
    if (!guild) continue;
    // Rôle supprimé du serveur ou membre parti : plus rien à retirer.
    // Une erreur réseau n'est pas une suppression : on réessaiera au prochain passage.
    const role = guild.roles.cache.get(row.role_id) ?? await guild.roles.fetch(row.role_id).catch(() => undefined);
    if (role === undefined) { record("event_error"); continue; }
    const member = role ? await guild.members.fetch(row.user_id).catch(() => null) : null;
    const ok = member ?await member.roles.remove(row.role_id, "Fin du rôle de vainqueur (7 jours)").then(() => true, () => false) : true;
    if (ok) db.prepare("UPDATE event_winner_roles SET removed_at=? WHERE result_id=? AND user_id=?").run(now, row.result_id, row.user_id);
    else record("event_error"); // retrait refusé par Discord : signalé, retenté au prochain passage
  }
}

export async function runEventResults(client, options = {}) {
  confirmDueResults(options.now ?? Date.now(), options);
  await syncWinnerRoles(client, options);
}

/** Classement de la saison en cours (ou hors saison), par points puis nombre de victoires. */
export function seasonStandings(guildId, seasonId, limit = 10) {
  return db.prepare(`SELECT user_id, SUM(points) AS points, SUM(place=1) AS wins FROM event_season_points
    WHERE guild_id=? AND season_id IS ? GROUP BY user_id ORDER BY points DESC, wins DESC, user_id LIMIT ?`).all(String(guildId), seasonId ?? null, limit).map((r) => ({ userId: r.user_id, points: Number(r.points), wins: Number(r.wins) }));
}

// ------------------------------------------------------------------ Discord (sous-commandes de /event)
export const RESULT_SUBCOMMANDS = new Set(["resultats", "contester", "trancher", "classement", "recompense"]);
const isEventStaff = (interaction) => Boolean(interaction.guild?.ownerId === interaction.user.id
  || interaction.memberPermissions?.has?.(P.ManageGuild) || interaction.memberPermissions?.has?.(P.ManageEvents));
const isTreasuryStaff = (interaction) => Boolean(interaction.guild?.ownerId === interaction.user.id || interaction.memberPermissions?.has?.(P.ManageGuild));

function placesText(guildId, resultId) {
  const medal = ["🥇", "🥈", "🥉"];
  return resultPlaces(resultId).map((p) => `${medal[p.place - 1]} ${p.subject_type === "team" ? `équipe **${teamById(guildId, p.subject_id)?.name ?? `#${p.subject_id}`}**` : `<@${p.subject_id}>`}`).join("\n");
}

export async function handleResultSubcommand(interaction, sub, { now = Date.now() } = {}) {
  const gid = interaction.guild.id;
  const uid = interaction.user.id;
  if (sub === "classement") {
    const season = currentSeason(gid);
    const rows = seasonStandings(gid, season?.id ?? null);
    const title = season ? `Saison ${season.number}${season.name ? ` « ${season.name} »` : ""}` : "Hors saison";
    return rows.length ? `🏆 **Classement des événements — ${title}**\n${rows.map((r, i) => `${i + 1}. <@${r.userId}> · ${r.points} pts${r.wins ? ` · ${r.wins} victoire(s)` : ""}`).join("\n")}` : `🏆 ${title} : aucun résultat confirmé pour l'instant.`;
  }
  const eventId = interaction.options.getInteger("id", true);
  if (sub === "recompense") {
    if (!isTreasuryStaff(interaction)) throw new Error("Les récompenses sortent de la caisse : permission Gérer le serveur requise.");
    const role = interaction.options.getRole("role");
    if (role) { const problem = winnerRoleProblem(role, gid); if (problem) throw new Error(problem); }
    const event = setReward({ guildId: gid, eventId, amount: interaction.options.getInteger("montant", true), roleId: role?.id ?? null });
    return `✅ Récompense de l'événement \`#${event.id}\` : **${fmt(event.reward_pnd)}** depuis la caisse (50 / 30 / 20 %)${event.winner_role_id ? `, et le rôle <@&${event.winner_role_id}> au vainqueur pendant 7 jours` : ""}. Versée après confirmation des résultats, seulement si la caisse le permet.`;
  }
  if (sub === "resultats") {
    const tournament = interaction.options.getInteger("tournoi");
    const event = eventRow(gid, eventId);
    const teamMode = event && event.team_mode && event.team_mode !== "aucune";
    const places = tournament
      ? tournamentPlaces(gid, tournament)
      : [1, 2, 3].map((place) => ({ place, id: teamMode ? interaction.options.getInteger(["equipe1", "equipe2", "equipe3"][place - 1]) : interaction.options.getUser(["premier", "deuxieme", "troisieme"][place - 1])?.id }));
    const result = recordResults({ guildId: gid, eventId, actorId: uid, isStaff: isEventStaff(interaction), places, source: tournament ? "tournament" : "manual", now });
    return { public: true, content: `🏁 **Résultats de l'événement \`#${eventId}\`**\n${placesText(gid, result.id)}\nContestables par les inscrits jusqu'au ${ts(result.contest_until)} (\`/event contester\`).${result.reward_total ? ` Récompense prévue : ${fmt(result.reward_total)}.` : ""}` };
  }
  if (sub === "contester") {
    contestResult({ guildId: gid, eventId, actorId: uid, reason: interaction.options.getString("motif", true), now });
    return "⚖️ Contestation enregistrée : le staff va trancher (`/event trancher`). Rien n'est versé d'ici là.";
  }
  if (sub === "trancher") {
    if (!isEventStaff(interaction)) throw new Error("Seul le staff tranche une contestation.");
    const { confirmed, result } = resolveContest({ guildId: gid, eventId, actorId: uid, confirm: interaction.options.getString("decision", true) === "confirmer", now });
    if (!confirmed) return `🗑️ Résultats de l'événement \`#${eventId}\` annulés : ils peuvent être saisis de nouveau.`;
    return `✅ Résultats confirmés.${result.reward_status === "paid" ? ` Récompenses versées depuis la caisse.` : result.reward_status === "due" ? " La caisse ne suffit pas pour l'instant : le paiement sera retenté." : ""}`;
  }
  return null;
}
