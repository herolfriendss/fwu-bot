// /tournoi (ARCADE, décision OWNER du 05/12) : tournois à élimination directe de morpion
// ou de puissance 4. Inscriptions par bouton, tableau tiré au sort, matchs créés
// automatiquement ; le gagnant de chaque match passe au tour suivant. Match nul : on rejoue.
//
// Tout est en SQLite : un redémarrage ne perd ni le tableau ni les parties. Les messages
// Discord (nouveaux matchs, tableau) sont publiés par `announceTournaments`, appelé après
// chaque action et toutes les minutes.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits } from "discord.js";
import { randomInt } from "node:crypto";
import { db, transaction } from "../database.js";
import { cancelVersusGame, createTournamentGame, onVersusFinished, rememberMessage, versusGame, versusPayload } from "./versus.js";

db.exec(`
  CREATE TABLE IF NOT EXISTS tournaments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, channel_id TEXT NOT NULL, message_id TEXT,
    kind TEXT NOT NULL, size INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'open', creator_id TEXT NOT NULL,
    round INTEGER NOT NULL DEFAULT 0, champion_id TEXT, dirty INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tournaments_status ON tournaments(guild_id, status);
  CREATE TABLE IF NOT EXISTS tournament_players (
    tournament_id INTEGER NOT NULL, user_id TEXT NOT NULL, joined_at INTEGER NOT NULL,
    PRIMARY KEY (tournament_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS tournament_matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tournament_id INTEGER NOT NULL, round INTEGER NOT NULL, slot INTEGER NOT NULL,
    p1 TEXT, p2 TEXT, game_id INTEGER, winner_id TEXT, status TEXT NOT NULL DEFAULT 'playing',
    UNIQUE (tournament_id, round, slot)
  );
  CREATE INDEX IF NOT EXISTS tournament_matches_game ON tournament_matches(game_id);
`);

export const TOURNAMENT_SIZES = Object.freeze([4, 8, 16]);
export const TOURNAMENT_KINDS = Object.freeze({ morpion: "Morpion", puissance4: "Puissance 4" });
const ACTIVE = ["open", "running"];
const ephemeral = (content) => ({ content, flags: MessageFlags.Ephemeral });
const noPing = { parse: [] };

export const tournament = (id) => db.prepare("SELECT * FROM tournaments WHERE id=?").get(id) ?? null;
export const tournamentPlayers = (id) => db.prepare("SELECT user_id FROM tournament_players WHERE tournament_id=? ORDER BY joined_at, user_id").all(id).map((row) => row.user_id);
export const tournamentMatches = (id) => db.prepare("SELECT * FROM tournament_matches WHERE tournament_id=? ORDER BY round, slot").all(id);
const touch = (id, now) => db.prepare("UPDATE tournaments SET dirty=1, updated_at=? WHERE id=?").run(now, id);

/** Organiser : gérer le serveur, gérer les événements ou administrateur. */
export function canOrganize(member) {
  try {
    const permissions = member?.permissions;
    return Boolean(permissions?.has?.(PermissionFlagsBits.Administrator) || permissions?.has?.(PermissionFlagsBits.ManageGuild) || permissions?.has?.(PermissionFlagsBits.ManageEvents));
  } catch {
    return false;
  }
}

export function createTournament({ guildId, channelId, kind, size, creatorId, now = Date.now() }) {
  if (!TOURNAMENT_KINDS[kind]) throw new Error("Jeu inconnu : morpion ou puissance 4.");
  if (!TOURNAMENT_SIZES.includes(Number(size))) throw new Error("Taille possible : 4, 8 ou 16 joueurs.");
  const existing = db.prepare("SELECT id FROM tournaments WHERE guild_id=? AND channel_id=? AND status IN ('open','running')").get(guildId, channelId);
  if (existing) throw new Error(`Un tournoi est déjà en cours dans ce salon (#${existing.id}). Termine-le ou annule-le d'abord.`);
  const info = db.prepare("INSERT INTO tournaments(guild_id,channel_id,kind,size,creator_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
    .run(guildId, channelId, kind, Number(size), creatorId, now, now);
  return tournament(Number(info.lastInsertRowid));
}

export function rememberTournamentMessage(id, messageId) {
  db.prepare("UPDATE tournaments SET message_id=?, dirty=0 WHERE id=?").run(messageId, id);
}

export function joinTournament(id, userId, now = Date.now()) {
  return transaction(() => {
    const t = tournament(id);
    if (!t || t.status !== "open") throw new Error("Les inscriptions sont fermées.");
    const players = tournamentPlayers(id);
    if (players.includes(userId)) throw new Error("Tu es déjà inscrit.");
    if (players.length >= t.size) throw new Error("Le tournoi est complet.");
    db.prepare("INSERT INTO tournament_players(tournament_id,user_id,joined_at) VALUES(?,?,?)").run(id, userId, now);
    touch(id, now);
    return tournament(id);
  });
}

export function leaveTournament(id, userId, now = Date.now()) {
  const t = tournament(id);
  if (!t || t.status !== "open") throw new Error("Le tournoi a commencé : on ne peut plus se retirer.");
  const removed = db.prepare("DELETE FROM tournament_players WHERE tournament_id=? AND user_id=?").run(id, userId);
  if (!Number(removed.changes)) throw new Error("Tu n'es pas inscrit.");
  touch(id, now);
  return tournament(id);
}

/** Pur : tableau du premier tour. Les exemptions sont réparties pour qu'aucun match n'oppose deux absents. */
export function firstRoundPairs(players) {
  let bracket = 2;
  while (bracket < players.length) bracket *= 2;
  const half = bracket / 2;
  const pairs = [];
  for (let k = 0; k < half; k += 1) pairs.push([players[k] ?? null, players[half + k] ?? null]);
  return pairs;
}

function shuffle(list, pick) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = pick(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function openMatch(t, round, slot, p1, p2, now) {
  if (!p1 || !p2) {
    const winner = p1 ?? p2;
    db.prepare("INSERT INTO tournament_matches(tournament_id,round,slot,p1,p2,winner_id,status) VALUES(?,?,?,?,?,?,'done')").run(t.id, round, slot, p1, p2, winner);
    return;
  }
  const game = createTournamentGame({ guildId: t.guild_id, kind: t.kind, p1, p2, channelId: t.channel_id, now });
  db.prepare("INSERT INTO tournament_matches(tournament_id,round,slot,p1,p2,game_id,status) VALUES(?,?,?,?,?,?,'playing')").run(t.id, round, slot, p1, p2, game.id);
}

/** Passe au tour suivant quand tous les matchs du tour sont joués ; désigne le champion à la fin. */
function advance(id, now) {
  const t = tournament(id);
  if (!t || t.status !== "running") return;
  const matches = db.prepare("SELECT * FROM tournament_matches WHERE tournament_id=? AND round=? ORDER BY slot").all(id, t.round);
  if (!matches.length || matches.some((match) => match.status !== "done")) return;
  const winners = matches.map((match) => match.winner_id);
  if (winners.length === 1) {
    db.prepare("UPDATE tournaments SET status='done', champion_id=?, dirty=1, updated_at=? WHERE id=?").run(winners[0], now, id);
    return;
  }
  const round = t.round + 1;
  db.prepare("UPDATE tournaments SET round=?, dirty=1, updated_at=? WHERE id=?").run(round, now, id);
  for (let slot = 0; slot < winners.length / 2; slot += 1) openMatch({ ...t, round }, round, slot, winners[slot * 2], winners[slot * 2 + 1], now);
  advance(id, now);
}

export function startTournament(id, actor, { pick = (n) => randomInt(n), now = Date.now() } = {}) {
  return transaction(() => {
    const t = tournament(id);
    if (!t || t.status !== "open") throw new Error("Ce tournoi n'est plus ouvert.");
    if (actor.id !== t.creator_id && !actor.organizer) throw new Error("Seul l'organisateur ou un membre qui gère le serveur peut lancer le tournoi.");
    const players = shuffle(tournamentPlayers(id), pick);
    if (players.length < 2) throw new Error("Il faut au moins 2 inscrits pour lancer le tournoi.");
    db.prepare("UPDATE tournaments SET status='running', round=1, dirty=1, updated_at=? WHERE id=?").run(now, id);
    firstRoundPairs(players).forEach(([p1, p2], slot) => openMatch({ ...t, round: 1 }, 1, slot, p1, p2, now));
    advance(id, now);
    return tournament(id);
  });
}

export function cancelTournament(id, actor, now = Date.now()) {
  return transaction(() => {
    const t = tournament(id);
    if (!t || !ACTIVE.includes(t.status)) throw new Error("Ce tournoi est déjà terminé.");
    if (actor.id !== t.creator_id && !actor.organizer) throw new Error("Seul l'organisateur ou un membre qui gère le serveur peut annuler le tournoi.");
    for (const match of db.prepare("SELECT game_id FROM tournament_matches WHERE tournament_id=? AND status='playing' AND game_id IS NOT NULL").all(id)) cancelVersusGame(match.game_id);
    db.prepare("UPDATE tournament_matches SET status='cancelled' WHERE tournament_id=? AND status='playing'").run(id);
    db.prepare("UPDATE tournaments SET status='cancelled', dirty=1, updated_at=? WHERE id=?").run(now, id);
    return tournament(id);
  });
}

/** Appelé à la fin de chaque partie (dans sa transaction). Nul : on rejoue le match. */
export function handleTournamentGameFinished(game, now = Date.now()) {
  const match = db.prepare("SELECT * FROM tournament_matches WHERE game_id=? AND status='playing'").get(game.id);
  if (!match) return false;
  const t = tournament(match.tournament_id);
  if (!t || t.status !== "running") return false;
  if (!game.winner_id) {
    const rematch = createTournamentGame({ guildId: t.guild_id, kind: t.kind, p1: match.p2, p2: match.p1, channelId: t.channel_id, now });
    db.prepare("UPDATE tournament_matches SET game_id=? WHERE id=?").run(rematch.id, match.id);
    touch(t.id, now);
    return true;
  }
  db.prepare("UPDATE tournament_matches SET winner_id=?, status='done' WHERE id=?").run(game.winner_id, match.id);
  touch(t.id, now);
  advance(t.id, now);
  return true;
}
onVersusFinished(handleTournamentGameFinished);

// ─── Affichage ───────────────────────────────────────────────────────────────

const ROUND_NAMES = { 1: "Finale", 2: "Demi-finales", 4: "Quarts de finale", 8: "Huitièmes de finale" };

export function tournamentPayload(t) {
  const players = tournamentPlayers(t.id);
  const matches = tournamentMatches(t.id);
  const label = TOURNAMENT_KINDS[t.kind] ?? t.kind;
  const status = {
    open: `📝 Inscriptions ouvertes : **${players.length}/${t.size}**. Clique sur « S'inscrire ».`,
    running: `⚔️ Tour ${t.round} en cours : les matchs sont postés dans ce salon.`,
    done: `🏆 Champion : <@${t.champion_id}> !`,
    cancelled: "🛑 Tournoi annulé.",
  }[t.status] ?? "";
  const fields = [];
  if (t.status === "open" && players.length) fields.push({ name: "Inscrits", value: players.map((id) => `<@${id}>`).join(" ").slice(0, 1024) });
  const rounds = [...new Set(matches.map((match) => match.round))];
  for (const round of rounds) {
    const list = matches.filter((match) => match.round === round);
    const lines = list.map((match) => {
      if (!match.p1 || !match.p2) return `• <@${match.p1 ?? match.p2}> qualifié d'office`;
      const versus = `<@${match.p1}> contre <@${match.p2}>`;
      if (match.status === "done") return `• ${versus} → 🏆 <@${match.winner_id}>`;
      if (match.status === "cancelled") return `• ${versus} → annulé`;
      return `• ${versus} → en cours`;
    });
    fields.push({ name: ROUND_NAMES[list.length] ?? `Tour ${round}`, value: lines.join("\n").slice(0, 1024) });
  }
  const embed = {
    title: `🏆 Tournoi de ${label} #${t.id}`,
    color: t.status === "done" ? 0xf59e0b : t.status === "cancelled" ? 0x6b7280 : 0x8b5cf6,
    description: `${status}\nOrganisé par <@${t.creator_id}> · élimination directe · ${t.size} places · match nul : on rejoue.`,
    fields: fields.slice(0, 25),
  };
  const components = t.status === "open" ? [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`tour:join:${t.id}`).setLabel("S'inscrire").setStyle(ButtonStyle.Success).setDisabled(players.length >= t.size),
    new ButtonBuilder().setCustomId(`tour:leave:${t.id}`).setLabel("Se retirer").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`tour:start:${t.id}`).setLabel("Lancer").setStyle(ButtonStyle.Primary).setDisabled(players.length < 2),
  )] : [];
  return { embeds: [embed], components, allowedMentions: noPing };
}

/** Publie les nouveaux matchs et met le tableau à jour. Sûr à appeler souvent. */
export async function announceTournaments(client) {
  const pending = db.prepare(`SELECT m.game_id, t.channel_id FROM tournament_matches m JOIN tournaments t ON t.id=m.tournament_id
    JOIN versus_games g ON g.id=m.game_id WHERE m.status='playing' AND g.message_id IS NULL AND g.status='active'`).all();
  for (const row of pending) {
    const channel = await client.channels.fetch(row.channel_id).catch(() => null);
    if (!channel?.isTextBased?.()) continue;
    const game = versusGame(row.game_id);
    const payload = versusPayload(game, "🏆 Match de tournoi : le perdant est éliminé.");
    const sent = await channel.send({ ...payload, allowedMentions: { users: [game.p1, game.p2] } }).catch(() => null);
    if (sent?.id) rememberMessage(game.id, channel.id, sent.id);
  }
  for (const t of db.prepare("SELECT * FROM tournaments WHERE dirty=1").all()) {
    db.prepare("UPDATE tournaments SET dirty=0 WHERE id=?").run(t.id);
    const channel = await client.channels.fetch(t.channel_id).catch(() => null);
    if (!channel?.isTextBased?.()) continue;
    const message = t.message_id ? await channel.messages.fetch(t.message_id).catch(() => null) : null;
    if (message) await message.edit(tournamentPayload(t)).catch(() => {});
    if (t.status === "done" && t.champion_id) {
      await channel.send({ content: `🎉 <@${t.champion_id}> remporte le tournoi de ${TOURNAMENT_KINDS[t.kind] ?? t.kind} #${t.id} !`, allowedMentions: { users: [t.champion_id] } }).catch(() => {});
    }
  }
}

// ─── Interactions ────────────────────────────────────────────────────────────

function actorOf(interaction) {
  return { id: interaction.user.id, organizer: canOrganize(interaction.member) };
}

async function command(interaction) {
  const sub = interaction.options.getSubcommand();
  if (sub === "creer") {
    if (!canOrganize(interaction.member)) return interaction.reply(ephemeral("⛔ Réservé aux membres qui gèrent le serveur ou les événements."));
    const t = createTournament({
      guildId: interaction.guildId, channelId: interaction.channelId, creatorId: interaction.user.id,
      kind: interaction.options.getString("jeu", true), size: interaction.options.getInteger("taille") ?? 8,
    });
    const reply = await interaction.reply({ ...tournamentPayload(t), withResponse: true });
    const message = reply?.resource?.message ?? await interaction.fetchReply().catch(() => null);
    if (message?.id) rememberTournamentMessage(t.id, message.id);
    return;
  }
  const current = db.prepare("SELECT * FROM tournaments WHERE guild_id=? AND channel_id=? ORDER BY id DESC LIMIT 1").get(interaction.guildId, interaction.channelId);
  if (!current) return interaction.reply(ephemeral("Aucun tournoi dans ce salon. Lance-en un avec `/tournoi creer`."));
  if (sub === "etat") return interaction.reply({ ...tournamentPayload(current), components: [], flags: MessageFlags.Ephemeral });
  if (sub === "annuler") {
    const t = cancelTournament(current.id, actorOf(interaction));
    await interaction.reply(ephemeral(`🛑 Tournoi #${t.id} annulé : les parties en cours sont arrêtées, sans gagnant.`));
    await announceTournaments(interaction.client).catch(() => {});
    return;
  }
  return interaction.reply(ephemeral("Sous-commande inconnue."));
}

async function button(interaction) {
  const [, action, rawId] = interaction.customId.split(":");
  const id = Number(rawId);
  const existing = tournament(id);
  if (!existing || existing.guild_id !== interaction.guildId) return interaction.reply(ephemeral("Tournoi introuvable."));
  let t;
  if (action === "join") {
    if (interaction.user.bot) return interaction.reply(ephemeral("Les bots ne jouent pas."));
    t = joinTournament(id, interaction.user.id);
  } else if (action === "leave") t = leaveTournament(id, interaction.user.id);
  else if (action === "start") t = startTournament(id, actorOf(interaction));
  else return interaction.reply(ephemeral("Action inconnue."));
  db.prepare("UPDATE tournaments SET dirty=0 WHERE id=?").run(id);
  await interaction.update(tournamentPayload(tournament(id) ?? t));
  if (action === "start") await announceTournaments(interaction.client).catch(() => {});
}

export async function handleTournamentInteraction(interaction) {
  const isCommand = interaction.isChatInputCommand?.() && interaction.commandName === "tournoi";
  const isButton = interaction.isButton?.() && /^tour:(join|leave|start):\d+$/.test(interaction.customId ?? "");
  if (!isCommand && !isButton) return false;
  if (!interaction.guildId) { await interaction.reply(ephemeral("Les tournois se jouent sur un serveur.")).catch(() => {}); return true; }
  try {
    if (isCommand) await command(interaction);
    else await button(interaction);
  } catch (error) {
    const content = `❌ ${error instanceof Error ? error.message : "Action impossible."}`;
    if (interaction.replied || interaction.deferred) await interaction.followUp(ephemeral(content)).catch(() => {});
    else await interaction.reply(ephemeral(content)).catch(() => {});
  }
  return true;
}
