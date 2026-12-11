// EVENT — équipes (décision 163 : E-2 D de la décision 159).
//
// L'organisateur choisit, événement par événement : sans équipes, équipes libres (un capitaine crée l'équipe et
// invite ; l'invité accepte) ou tirage au sort parmi les inscrits.
//  • taille maximale de 2 à 10 membres, fixée par événement ;
//  • un seul groupe par membre et par événement (contrainte UNIQUE en base, pas seulement un contrôle) ;
//  • invitations acceptées par le membre (boutons liés à l'invité), au plus 5 en attente par équipe, valables 24 h ;
//  • capitaine transférable ; s'il part, le plus ancien membre le devient ; une équipe vide est dissoute ;
//  • rien ne change une fois l'événement commencé ou annulé ;
//  • rejoindre une équipe inscrit à l'événement ; quitter l'événement fait quitter l'équipe.
import { randomInt } from "node:crypto";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits as P } from "discord.js";
import { db, transaction } from "../database.js";
import { leaveCommunityEvent, signUpCommunityEvent } from "../organization.js";

export const TEAM_COMMANDS = new Set(["equipe"]);
export const TEAM_RULES = Object.freeze({ minSize: 2, maxSize: 10, maxPendingInvites: 5, inviteTtlMs: 24 * 3_600_000, nameMin: 2, nameMax: 32 });
export const TEAM_MODES = Object.freeze(["aucune", "libres", "tirage"]);
const noMentions = { parse: [] };

function addColumnOnce(sql) {
  try { db.exec(sql); } catch (error) { if (!/duplicate column name/i.test(String(error?.message ?? ""))) throw error; }
}
addColumnOnce("ALTER TABLE events ADD COLUMN team_mode TEXT NOT NULL DEFAULT 'aucune'");
addColumnOnce("ALTER TABLE events ADD COLUMN team_size INTEGER");
db.exec(`
  CREATE TABLE IF NOT EXISTS event_teams (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, event_id INTEGER NOT NULL, name TEXT NOT NULL,
    captain_id TEXT NOT NULL, origin TEXT NOT NULL CHECK(origin IN ('libres','tirage')), created_at INTEGER NOT NULL, dissolved_at INTEGER
  );
  CREATE UNIQUE INDEX IF NOT EXISTS event_teams_name_idx ON event_teams(guild_id, event_id, lower(name)) WHERE dissolved_at IS NULL;
  CREATE TABLE IF NOT EXISTS event_team_members (
    guild_id TEXT NOT NULL, event_id INTEGER NOT NULL, user_id TEXT NOT NULL, team_id INTEGER NOT NULL, joined_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, event_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS event_team_members_team_idx ON event_team_members(team_id, joined_at);
  CREATE TABLE IF NOT EXISTS event_team_invites (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, team_id INTEGER NOT NULL, user_id TEXT NOT NULL,
    invited_by TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','refused','expired','cancelled')),
    created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, answered_at INTEGER
  );
  CREATE UNIQUE INDEX IF NOT EXISTS event_team_invites_pending_idx ON event_team_invites(team_id, user_id) WHERE status='pending';
`);

const eventRow = (guildId, eventId) => db.prepare("SELECT * FROM events WHERE guild_id=? AND id=?").get(String(guildId), Number(eventId)) ?? null;
export const teamById = (guildId, id) => db.prepare("SELECT * FROM event_teams WHERE guild_id=? AND id=?").get(String(guildId), Number(id)) ?? null;
export const teamMembers = (teamId) => db.prepare("SELECT user_id FROM event_team_members WHERE team_id=? ORDER BY joined_at, user_id").all(Number(teamId)).map((r) => r.user_id);
export const teamOf = (guildId, eventId, userId) => {
  const row = db.prepare("SELECT team_id FROM event_team_members WHERE guild_id=? AND event_id=? AND user_id=?").get(String(guildId), Number(eventId), String(userId));
  return row ? teamById(guildId, row.team_id) : null;
};
export const teamsOf = (guildId, eventId) => db.prepare("SELECT * FROM event_teams WHERE guild_id=? AND event_id=? AND dissolved_at IS NULL ORDER BY id").all(String(guildId), Number(eventId));

/** L'événement accepte-t-il encore des changements d'équipes ? Lève une erreur sinon. */
function openEvent(guildId, eventId, now) {
  const event = eventRow(guildId, eventId);
  if (!event) throw new Error("Événement introuvable sur ce serveur.");
  if (event.cancelled_at != null) throw new Error("Cet événement est annulé.");
  if (Number(event.starts_at) <= now) throw new Error("Cet événement a commencé : les équipes sont figées.");
  return event;
}

/** Réglage par l'organisateur ou le staff, tant qu'aucune équipe n'existe (sauf passage à une taille plus grande). */
export function configureTeams({ guildId, eventId, mode, size, actorId, isStaff = false, now = Date.now() }) {
  if (!TEAM_MODES.includes(mode)) throw new Error("Mode d'équipes inconnu.");
  const teamSize = mode === "aucune" ? null : Number(size ?? 0);
  if (mode !== "aucune" && (!Number.isInteger(teamSize) || teamSize < TEAM_RULES.minSize || teamSize > TEAM_RULES.maxSize)) throw new Error(`Taille d'équipe : de ${TEAM_RULES.minSize} à ${TEAM_RULES.maxSize}.`);
  return transaction(() => {
    const event = openEvent(guildId, eventId, now);
    if (event.host_id !== String(actorId) && !isStaff) throw new Error("Seul l'organisateur ou le staff règle les équipes.");
    const existing = teamsOf(guildId, eventId);
    // Une fois des équipes formées, on peut seulement agrandir : réduire exclurait des membres ou des invités.
    if (existing.length && (mode !== event.team_mode || (teamSize ?? 0) < Number(event.team_size))) throw new Error("Des équipes existent déjà : seule une taille plus grande peut être choisie.");
    db.prepare("UPDATE events SET team_mode=?, team_size=? WHERE guild_id=? AND id=?").run(mode, teamSize, String(guildId), Number(eventId));
    return eventRow(guildId, eventId);
  });
}

function addMember(guildId, eventId, teamId, userId, now) {
  signUpCommunityEvent(String(guildId), Number(eventId), String(userId), now); // lève si commencé ou annulé
  db.prepare("INSERT INTO event_team_members(guild_id,event_id,user_id,team_id,joined_at) VALUES(?,?,?,?,?)").run(String(guildId), Number(eventId), String(userId), Number(teamId), now);
}

/** Équipes libres : le créateur devient capitaine. */
export function createTeam({ guildId, eventId, name, captainId, now = Date.now() }) {
  const clean = String(name ?? "").replace(/@/g, "＠").replace(/\s+/g, " ").trim();
  if (clean.length < TEAM_RULES.nameMin || clean.length > TEAM_RULES.nameMax) throw new Error(`Nom d'équipe : ${TEAM_RULES.nameMin} à ${TEAM_RULES.nameMax} caractères.`);
  return transaction(() => {
    const event = openEvent(guildId, eventId, now);
    if (event.team_mode !== "libres") throw new Error(event.team_mode === "tirage" ? "Les équipes de cet événement sont tirées au sort par l'organisateur." : "Cet événement se joue sans équipes.");
    if (teamOf(guildId, eventId, captainId)) throw new Error("Tu fais déjà partie d'une équipe pour cet événement.");
    if (db.prepare("SELECT 1 FROM event_teams WHERE guild_id=? AND event_id=? AND lower(name)=lower(?) AND dissolved_at IS NULL").get(String(guildId), Number(eventId), clean)) throw new Error("Ce nom d'équipe est déjà pris pour cet événement.");
    const info = db.prepare("INSERT INTO event_teams(guild_id,event_id,name,captain_id,origin,created_at) VALUES(?,?,?,?,'libres',?)").run(String(guildId), Number(eventId), clean, String(captainId), now);
    addMember(guildId, eventId, info.lastInsertRowid, captainId, now);
    return teamById(guildId, info.lastInsertRowid);
  });
}

export function inviteToTeam({ guildId, teamId, actorId, invitee, now = Date.now() }) {
  if (!invitee || invitee.bot) throw new Error("On n'invite pas un bot.");
  return transaction(() => {
    const team = teamById(guildId, teamId);
    if (!team || team.dissolved_at) throw new Error("Équipe introuvable.");
    if (team.captain_id !== String(actorId)) throw new Error("Seul le capitaine invite.");
    const event = openEvent(guildId, team.event_id, now);
    if (invitee.id === String(actorId)) throw new Error("Tu es déjà dans l'équipe.");
    if (teamOf(guildId, team.event_id, invitee.id)) throw new Error("Ce membre fait déjà partie d'une équipe pour cet événement.");
    db.prepare("UPDATE event_team_invites SET status='expired' WHERE team_id=? AND status='pending' AND expires_at<=?").run(team.id, now);
    const pending = Number(db.prepare("SELECT COUNT(*) AS n FROM event_team_invites WHERE team_id=? AND status='pending'").get(team.id).n);
    if (pending >= TEAM_RULES.maxPendingInvites) throw new Error(`Déjà ${TEAM_RULES.maxPendingInvites} invitations en attente pour cette équipe.`);
    if (teamMembers(team.id).length + pending >= Number(event.team_size)) throw new Error(`L'équipe est complète (${event.team_size} membres au plus, invitations en attente comprises).`);
    const existing = db.prepare("SELECT 1 FROM event_team_invites WHERE team_id=? AND user_id=? AND status='pending'").get(team.id, invitee.id);
    if (existing) throw new Error("Ce membre a déjà une invitation en attente.");
    const info = db.prepare("INSERT INTO event_team_invites(guild_id,team_id,user_id,invited_by,created_at,expires_at) VALUES(?,?,?,?,?,?)").run(String(guildId), team.id, invitee.id, String(actorId), now, now + TEAM_RULES.inviteTtlMs);
    return { invite: db.prepare("SELECT * FROM event_team_invites WHERE id=?").get(info.lastInsertRowid), team, event };
  });
}

/** Réponse de l'invité ; tout est revérifié dans la transaction (taille, une équipe par membre). */
export function answerInvite({ guildId, inviteId, actorId, accept, now = Date.now() }) {
  return transaction(() => {
    const invite = db.prepare("SELECT * FROM event_team_invites WHERE guild_id=? AND id=?").get(String(guildId), Number(inviteId));
    if (!invite) throw new Error("Invitation introuvable.");
    if (invite.user_id !== String(actorId)) throw new Error("Cette invitation ne t'est pas adressée.");
    if (invite.status !== "pending") throw new Error("Cette invitation n'est plus valable.");
    if (Number(invite.expires_at) <= now) {
      db.prepare("UPDATE event_team_invites SET status='expired', answered_at=? WHERE id=?").run(now, invite.id);
      throw new Error("Cette invitation a expiré.");
    }
    const team = teamById(guildId, invite.team_id);
    if (!team || team.dissolved_at) throw new Error("Cette équipe n'existe plus.");
    if (!accept) {
      db.prepare("UPDATE event_team_invites SET status='refused', answered_at=? WHERE id=? AND status='pending'").run(now, invite.id);
      return { team, accepted: false };
    }
    const event = openEvent(guildId, team.event_id, now);
    if (teamOf(guildId, team.event_id, actorId)) throw new Error("Tu fais déjà partie d'une équipe pour cet événement.");
    if (teamMembers(team.id).length >= Number(event.team_size)) throw new Error("L'équipe est déjà complète.");
    const changed = db.prepare("UPDATE event_team_invites SET status='accepted', answered_at=? WHERE id=? AND status='pending'").run(now, invite.id);
    if (!Number(changed.changes)) throw new Error("Cette invitation n'est plus valable.");
    addMember(guildId, team.event_id, team.id, actorId, now);
    return { team, accepted: true };
  });
}

function removeMember(guildId, eventId, userId, now) {
  const team = teamOf(guildId, eventId, userId);
  if (!team) return null;
  db.prepare("DELETE FROM event_team_members WHERE guild_id=? AND event_id=? AND user_id=?").run(String(guildId), Number(eventId), String(userId));
  const rest = teamMembers(team.id);
  if (!rest.length) {
    db.prepare("UPDATE event_teams SET dissolved_at=? WHERE id=?").run(now, team.id);
    db.prepare("UPDATE event_team_invites SET status='cancelled', answered_at=? WHERE team_id=? AND status='pending'").run(now, team.id);
    return { team, dissolved: true, captainId: null };
  }
  if (team.captain_id === String(userId)) db.prepare("UPDATE event_teams SET captain_id=? WHERE id=?").run(rest[0], team.id);
  return { team, dissolved: false, captainId: team.captain_id === String(userId) ? rest[0] : team.captain_id };
}

/** Quitter son équipe (on reste inscrit à l'événement). */
export function leaveTeam({ guildId, eventId, userId, now = Date.now() }) {
  return transaction(() => {
    openEvent(guildId, eventId, now);
    const result = removeMember(guildId, eventId, userId, now);
    if (!result) throw new Error("Tu ne fais partie d'aucune équipe pour cet événement.");
    return result;
  });
}

/** Appelé quand un membre quitte l'événement : il quitte aussi son équipe. */
export function leaveEventAndTeam(guildId, eventId, userId, now = Date.now()) {
  return transaction(() => {
    const event = eventRow(guildId, eventId);
    if (event && event.cancelled_at == null && Number(event.starts_at) > now) removeMember(guildId, eventId, userId, now);
    return leaveCommunityEvent(String(guildId), Number(eventId), String(userId));
  });
}

export function transferCaptain({ guildId, teamId, actorId, newCaptainId, now = Date.now() }) {
  return transaction(() => {
    const team = teamById(guildId, teamId);
    if (!team || team.dissolved_at) throw new Error("Équipe introuvable.");
    if (team.captain_id !== String(actorId)) throw new Error("Seul le capitaine peut passer la main.");
    openEvent(guildId, team.event_id, now);
    if (!teamMembers(team.id).includes(String(newCaptainId))) throw new Error("Le nouveau capitaine doit faire partie de l'équipe.");
    db.prepare("UPDATE event_teams SET captain_id=? WHERE id=?").run(String(newCaptainId), team.id);
    return teamById(guildId, team.id);
  });
}

/** Pur : répartit `ids` en équipes équilibrées d'au plus `size` membres (écart d'au plus 1). */
export function splitIntoTeams(ids, size, roll = (n) => randomInt(n)) {
  const pool = [...ids];
  for (let i = pool.length - 1; i > 0; i -= 1) { const j = roll(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const count = Math.ceil(pool.length / size);
  const teams = Array.from({ length: count }, () => []);
  pool.forEach((id, index) => teams[index % count].push(id));
  return teams;
}

/** Tirage au sort parmi les inscrits (organisateur ou staff). Un nouveau tirage remplace le précédent. */
export function drawTeams({ guildId, eventId, actorId, isStaff = false, now = Date.now(), roll }) {
  return transaction(() => {
    const event = openEvent(guildId, eventId, now);
    if (event.host_id !== String(actorId) && !isStaff) throw new Error("Seul l'organisateur ou le staff tire les équipes au sort.");
    if (event.team_mode !== "tirage") throw new Error("Cet événement n'est pas en mode tirage au sort.");
    const ids = db.prepare("SELECT user_id FROM event_signups WHERE guild_id=? AND event_id=? ORDER BY signed_up_at, user_id").all(String(guildId), Number(eventId)).map((r) => r.user_id);
    if (ids.length < TEAM_RULES.minSize) throw new Error(`Il faut au moins ${TEAM_RULES.minSize} inscrits.`);
    for (const team of teamsOf(guildId, eventId)) db.prepare("UPDATE event_teams SET dissolved_at=? WHERE id=?").run(now, team.id);
    db.prepare("DELETE FROM event_team_members WHERE guild_id=? AND event_id=?").run(String(guildId), Number(eventId));
    const groups = splitIntoTeams(ids, Number(event.team_size), roll);
    return groups.map((members, index) => {
      const info = db.prepare("INSERT INTO event_teams(guild_id,event_id,name,captain_id,origin,created_at) VALUES(?,?,?,?,'tirage',?)").run(String(guildId), Number(eventId), `Équipe ${index + 1}`, members[0], now);
      for (const userId of members) db.prepare("INSERT INTO event_team_members(guild_id,event_id,user_id,team_id,joined_at) VALUES(?,?,?,?,?)").run(String(guildId), Number(eventId), userId, info.lastInsertRowid, now);
      return { team: teamById(guildId, info.lastInsertRowid), members };
    });
  });
}

// ------------------------------------------------------------------ Discord
const isEventStaff = (interaction) => Boolean(interaction.guild?.ownerId === interaction.user.id
  || interaction.memberPermissions?.has?.(P.ManageGuild) || interaction.memberPermissions?.has?.(P.ManageEvents));

export const inviteButtons = (inviteId) => [new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`equipe:accept:${inviteId}`).setLabel("Rejoindre l'équipe").setStyle(ButtonStyle.Success),
  new ButtonBuilder().setCustomId(`equipe:refuse:${inviteId}`).setLabel("Refuser").setStyle(ButtonStyle.Secondary),
)];

function teamsText(guildId, eventId) {
  const event = eventRow(guildId, eventId);
  if (!event) throw new Error("Événement introuvable sur ce serveur.");
  const teams = teamsOf(guildId, eventId);
  const mode = { aucune: "sans équipes", libres: `équipes libres de ${event.team_size} au plus`, tirage: `équipes tirées au sort de ${event.team_size} au plus` }[event.team_mode] ?? "sans équipes";
  if (!teams.length) return `👥 **${event.title}** (\`#${event.id}\`) : ${mode}. Aucune équipe pour l'instant.`;
  return `👥 **${event.title}** (\`#${event.id}\`) : ${mode}\n${teams.map((t) => {
    const members = teamMembers(t.id);
    return `**${t.name}** \`#${t.id}\` (${members.length}/${event.team_size}) : ${members.map((id) => `<@${id}>${id === t.captain_id ? " (capitaine)" : ""}`).join(", ")}`;
  }).join("\n")}`;
}

export async function handleTeamCommand(interaction, { now = Date.now(), roll } = {}) {
  const sub = interaction.options.getSubcommand();
  const gid = interaction.guild.id;
  const uid = interaction.user.id;
  if (sub === "regler") {
    const event = configureTeams({ guildId: gid, eventId: interaction.options.getInteger("evenement", true), mode: interaction.options.getString("mode", true), size: interaction.options.getInteger("taille"), actorId: uid, isStaff: isEventStaff(interaction), now });
    return event.team_mode === "aucune" ? `✅ Événement \`#${event.id}\` : sans équipes.` : `✅ Événement \`#${event.id}\` : ${event.team_mode === "libres" ? "équipes libres" : "tirage au sort"}, ${event.team_size} membres au plus.`;
  }
  if (sub === "creer") {
    const team = createTeam({ guildId: gid, eventId: interaction.options.getInteger("evenement", true), name: interaction.options.getString("nom", true), captainId: uid, now });
    return `✅ Équipe **${team.name}** (\`#${team.id}\`) créée, tu en es le capitaine. Invite avec \`/equipe inviter\`.`;
  }
  if (sub === "inviter") {
    const invitee = interaction.options.getUser("membre", true);
    const { invite, team, event } = inviteToTeam({ guildId: gid, teamId: interaction.options.getInteger("equipe", true), actorId: uid, invitee, now });
    return { public: true, mentions: [invitee.id], content: `👥 <@${invitee.id}>, <@${uid}> t'invite dans l'équipe **${team.name}** pour **${event.title}**. Invitation valable 24 h.`, components: inviteButtons(invite.id) };
  }
  if (sub === "quitter") {
    const result = leaveTeam({ guildId: gid, eventId: interaction.options.getInteger("evenement", true), userId: uid, now });
    return result.dissolved ? `Tu as quitté **${result.team.name}**, qui est dissoute (plus aucun membre).` : `Tu as quitté **${result.team.name}**.${result.captainId !== result.team.captain_id ? ` <@${result.captainId}> devient capitaine.` : ""}`;
  }
  if (sub === "capitaine") {
    const team = transferCaptain({ guildId: gid, teamId: interaction.options.getInteger("equipe", true), actorId: uid, newCaptainId: interaction.options.getUser("membre", true).id, now });
    return `✅ <@${team.captain_id}> est le nouveau capitaine de **${team.name}**.`;
  }
  if (sub === "tirer") {
    const eventId = interaction.options.getInteger("evenement", true);
    drawTeams({ guildId: gid, eventId, actorId: uid, isStaff: isEventStaff(interaction), now, roll });
    return { public: true, content: `🎲 Tirage au sort fait.\n${teamsText(gid, eventId)}` };
  }
  if (sub === "liste") return teamsText(gid, interaction.options.getInteger("evenement", true));
  return "Action inconnue.";
}

async function handleTeamButton(interaction, now) {
  const match = /^equipe:(accept|refuse):(\d+)$/.exec(String(interaction.customId ?? ""));
  if (!interaction.isButton?.() || !match) return false;
  let content;
  try {
    const { team, accepted } = answerInvite({ guildId: interaction.guildId, inviteId: Number(match[2]), actorId: interaction.user.id, accept: match[1] === "accept", now: now ?? Date.now() });
    content = accepted ? `✅ Tu as rejoint **${team.name}** (et tu es inscrit(e) à l'événement).` : `Invitation dans **${team.name}** refusée.`;
  } catch (error) {
    content = `❌ ${error instanceof Error ? error.message : "Action impossible."}`;
  }
  await interaction.reply({ content, ephemeral: true, allowedMentions: noMentions });
  return true;
}

export async function handleTeamInteraction(interaction, options = {}) {
  if (await handleTeamButton(interaction, options.now)) return true;
  if (!interaction.isChatInputCommand?.() || !TEAM_COMMANDS.has(interaction.commandName)) return false;
  if (!interaction.guild) { await interaction.reply({ content: "Cette commande s'utilise sur un serveur.", ephemeral: true }); return true; }
  try {
    const result = await handleTeamCommand(interaction, options);
    const payload = typeof result === "string" ? { content: result } : { ...result };
    const isPublic = Boolean(payload.public);
    const users = payload.mentions ?? [];
    delete payload.public; delete payload.mentions;
    await interaction.reply({ ...payload, ephemeral: !isPublic, allowedMentions: { parse: [], users } });
  } catch (error) {
    const content = `❌ ${error instanceof Error ? error.message : "Action impossible."}`;
    if (interaction.replied || interaction.deferred) await interaction.followUp({ content, ephemeral: true }).catch(() => {});
    else await interaction.reply({ content, ephemeral: true }).catch(() => {});
  }
  return true;
}
