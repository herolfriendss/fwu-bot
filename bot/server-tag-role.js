// Tag du serveur (décision OWNER du 05/12) : un membre qui affiche le tag de CE serveur
// (Discord : « tag de serveur », user.primaryGuild) reçoit automatiquement le rôle choisi
// avec `/tagserveur role` ; s'il retire le tag, le rôle lui est retiré.
// Le rôle passe par la garde des rôles (pas de rôle à permissions sensibles, ni SYS+, ni palier,
// rien pour un membre BLR).
import { PermissionFlagsBits as P } from "discord.js";
import { db } from "./database.js";
import { parsePndOwnerId } from "./pnd-owner-policy.js";
import { roleGrantRefusal } from "./role-grant-guard.js";
import { sendCentralLog, systemLogEmbed } from "./logs.js";

export function getServerTagRole(guildId) {
  return db.prepare("SELECT role_id FROM server_tag_roles WHERE guild_id=?").get(guildId)?.role_id ?? null;
}

/** Pur : le membre affiche-t-il le tag de ce serveur ? */
export function wearsServerTag(user, guildId) {
  const primary = user?.primaryGuild ?? null;
  return Boolean(primary && primary.identityGuildId === guildId && primary.identityEnabled !== false && primary.tag);
}

function canConfigure(member, guild, env = process.env) {
  const owner = parsePndOwnerId(env.PND_OWNER_DISCORD_ID);
  return Boolean(member && ((owner && member.id === owner) || member.id === guild.ownerId || member.permissions?.has?.(P.Administrator)));
}

/**
 * Met le rôle en accord avec le tag pour un membre. Retourne "added" | "removed" | null.
 * Silencieux en cas de refus (garde, hiérarchie) : le balayage suivant réessaiera.
 */
export async function syncServerTagRole(member, { settings = null, roleId = undefined } = {}) {
  if (!member?.guild || member.user?.bot) return null;
  const configured = roleId === undefined ? getServerTagRole(member.guild.id) : roleId;
  if (!configured) return null;
  const role = member.guild.roles.cache.get(configured) ?? null;
  if (!role) return null;
  const wears = wearsServerTag(member.user, member.guild.id);
  const has = member.roles.cache.has(role.id);
  if (wears === has) return null;
  const me = member.guild.members.me ?? await member.guild.members.fetchMe().catch(() => null);
  if (!me?.permissions?.has?.(P.ManageRoles) || role.position >= (me.roles?.highest?.position ?? 0)) return null;
  if (wears) {
    const refused = await roleGrantRefusal(member.guild, role, { automatic: true, settings, targetId: member.id });
    if (refused) return null;
    await member.roles.add(role, "Tag du serveur affiché");
    return "added";
  }
  await member.roles.remove(role, "Tag du serveur retiré");
  return "removed";
}

/**
 * Membres à réconcilier.
 *
 * Cache complet (`cache.size >= memberCount`) : on ne rappelle pas Discord.
 * L'intent GuildMembers maintient ensuite arrivées, départs et rôles.
 * Le gateway n'envoie pas les hors-ligne au-dessus de `large_threshold`
 * (50 par défaut), donc au démarrage le cache est souvent incomplet : un
 * `fetch()` le remplit, et les balayages suivants s'en passent.
 * Si ce fetch échoue, on synchronise quand même qui est déjà en cache
 * (un échec ne saute plus tout le balayage).
 *
 * Cas restant : un tag changé pendant une coupure, alors que le membre est
 * déjà en cache. `user.primaryGuild` reste celui du dernier événement jusqu'au
 * prochain `userUpdate` (ou jusqu'à ce que le cache redevienne incomplet).
 * Les changements en direct passent déjà par `userUpdate` et `guildMemberAdd`.
 */
export async function membersForServerTagSweep(guild) {
  const cache = guild?.members?.cache ?? null;
  const count = Number(guild?.memberCount);
  if (cache && Number.isFinite(count) && count > 0 && cache.size >= count) return cache;
  const fetched = await guild?.members?.fetch?.().catch(() => null);
  if (fetched?.values) return fetched;
  return cache;
}

/** Balayage complet d'un serveur (au démarrage puis régulièrement). */
export async function sweepServerTagRoles(guild, { settings = null } = {}) {
  const roleId = getServerTagRole(guild.id);
  if (!roleId) return { added: 0, removed: 0 };
  const members = await membersForServerTagSweep(guild);
  const counts = { added: 0, removed: 0 };
  for (const member of members?.values?.() ?? []) {
    const result = await syncServerTagRole(member, { settings, roleId }).catch(() => null);
    if (result) counts[result] += 1;
  }
  return counts;
}

async function configure({ guild, actor, sub, role, settings, env }) {
  if (!canConfigure(actor, guild, env)) return "⛔ Réservé à l'OWNER, au propriétaire du serveur et aux administrateurs.";
  if (sub === "etat") {
    const roleId = getServerTagRole(guild.id);
    return roleId ? `Le rôle <@&${roleId}> est donné aux membres qui affichent le tag du serveur.` : "Aucun rôle n'est lié au tag du serveur. Choisis-en un avec `/tagserveur role`.";
  }
  if (sub === "desactiver") {
    db.prepare("DELETE FROM server_tag_roles WHERE guild_id=?").run(guild.id);
    return "✅ Le tag du serveur ne donne plus de rôle (les rôles déjà donnés restent).";
  }
  if (sub === "role") {
    if (!role) return "⚠️ Choisis un rôle.";
    const refused = await roleGrantRefusal(guild, role, { automatic: true, settings });
    if (refused) return `⛔ ${refused.replace(/^⛔\s*/u, "")}`;
    const me = guild.members.me ?? await guild.members.fetchMe();
    if (!me.permissions.has(P.ManageRoles) || role.position >= me.roles.highest.position) return "⚠️ Place mon rôle au-dessus de ce rôle et donne-moi « Gérer les rôles ».";
    db.prepare(`INSERT INTO server_tag_roles(guild_id, role_id, configured_by, updated_at) VALUES(?,?,?,?)
      ON CONFLICT(guild_id) DO UPDATE SET role_id=excluded.role_id, configured_by=excluded.configured_by, updated_at=excluded.updated_at`)
      .run(guild.id, role.id, actor.id, Date.now());
    await sendCentralLog(guild, settings, systemLogEmbed({ category: "members", title: "Tag du serveur", description: `Rôle lié au tag : <@&${role.id}>\nPar : <@${actor.id}>` })).catch(() => {});
    const counts = await sweepServerTagRoles(guild, { settings });
    return `✅ Les membres qui affichent le tag du serveur reçoivent maintenant <@&${role.id}> (${counts.added} ajouté(s), ${counts.removed} retiré(s)).`;
  }
  if (sub === "synchroniser") {
    if (!getServerTagRole(guild.id)) return "Aucun rôle n'est lié au tag du serveur.";
    const counts = await sweepServerTagRoles(guild, { settings });
    return `✅ Synchronisé : ${counts.added} ajouté(s), ${counts.removed} retiré(s).`;
  }
  return "Sous-commande inconnue.";
}

export async function handleServerTagInteraction(interaction, settings, { env = process.env } = {}) {
  if (!interaction?.isChatInputCommand?.() || interaction.commandName !== "tagserveur" || !interaction.guild) return false;
  await interaction.deferReply({ ephemeral: true });
  const content = await configure({ guild: interaction.guild, actor: interaction.member, sub: interaction.options.getSubcommand(), role: interaction.options.getRole?.("role") ?? null, settings, env });
  await interaction.editReply({ content, allowedMentions: { parse: [] } });
  return true;
}
