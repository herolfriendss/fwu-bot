import {
  ActionRowBuilder,
  AuditLogEvent,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
  RoleSelectMenuBuilder,
  UserSelectMenuBuilder,
} from "discord.js";
import { canUseAdminPlusScope, getAdminPlusScope } from "./systems/sysplus/admin-plus-scopes.js";
import { getAdminPlusRoleId } from "./systems/sysplus/role-config.js";
import { recordSysPlusAudit } from "./systems/sysplus/audit.js";
import { roleAssignmentDecision } from "./role-policy.js";
import { assertRoleGrantable, guildRoleInfo, rankGrantRefusal } from "./role-grant-guard.js";
import { blrGrantRefusal } from "./blr.js";
import { systemLogEmbed, sendCentralLog } from "./logs.js";
import { herBotAvatar, themePanelEmbed } from "./theme.js";
import { parsePndOwnerId } from "./pnd-owner-policy.js";
import {
  RANKALL_MAX_MEMBERS,
  cancelRankAllPreview,
  canUndoRankAllJob,
  claimRankAllJob,
  createRankAllPreview,
  dangerousRolePermissions,
  executeRankAllJob,
  getRankAllJob,
  planRankAll,
  requestRankAllStop,
  undoRankAllJob,
} from "./rankall-runner.js";
import { fetchAllMembers } from "./member-cache.js";
import { grantTo as grantPersonalRole, takeFrom as takePersonalRole, ownerOfPersonalRole } from "./systems/sysplus/personal-role-panel.js";
import { isSysPlus } from "./systems/sysplus/permissions.js";
import { loadRoleTiersStrict } from "./shared/tiers.js";
import { addRankDelegate, isRankDelegate, listRankDelegates, removeRankDelegate, MAX_RANK_DELEGATES } from "./rank-delegates.js";

const P = PermissionFlagsBits;
const MEMBER_SELECT = "herrole:member";

function canManageRoles(member, settings) {
  const adminRoleId = settings?.adminPlus?.roleId ?? getAdminPlusRoleId(member?.guild?.id);
  return canUseAdminPlusScope(member, settings?.sysPlus?.roleId ?? null, adminRoleId, "roles", getAdminPlusScope(member?.guild?.id, "roles"));
}

function hierarchyError(actor, target, role, botMember) {
  return roleAssignmentDecision({
    actorId: actor.id,
    ownerId: actor.guild.ownerId,
    pndOwnerId: parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID),
    targetId: target.id,
    actorPosition: actor.roles.highest.position,
    targetPosition: target.roles.highest.position,
    roleId: role.id,
    everyoneRoleId: actor.guild.id,
    rolePosition: role.position,
    roleManaged: role.managed,
    botId: botMember.id,
    botPosition: botMember.roles.highest.position,
  }).reason;
}

// Décision 178 : commande → [chemin, ajout ?].
const ROLE_SLASH = Object.freeze({ rank: ["rank", true], unrank: ["rank", false], roleadd: ["decorative", true], removerole: ["decorative", false] });
const ROLE_SLASH_COMMANDS = new Set(["rank", "unrank", "roleadd", "removerole"]);

export const RANK_DENIED = "⛔ /rank : réservé à l'OWNER, au palier 0 % et aux membres autorisés par l'OWNER (/role access), jusqu'au palier 1 %.";
export const ROLE_ADD_DENIED = "⛔ /role add : réservé à l'OWNER, aux ADMIN+ autorisés, au palier 0 % et aux membres autorisés par l'OWNER (/role access). Un SYS+ peut donner son propre rôle perso.";
export const NOT_A_RANK = "Ce rôle n'est pas un rang (palier déclaré avec /quota palier, SYS+ ou ADMIN+) : pour un rôle décoratif, utilise /role add.";
export const IS_A_RANK = "Ce rôle est un rang : utilise /rank (OWNER et palier 0 %).";
export const NOT_DECORATIVE = "Ce rôle n'est pas décoratif (permissions sensibles ou rôle réservé) : /role add ne donne que des rôles décoratifs.";

/**
 * Pure (décision 178) : quelle commande sert à quel rôle. `want` : "rank" (/rank, /unrank),
 * "decorative" (/role add, /role remove) ou "auto" (panneau). Retourne le chemin à appliquer
 * ("rank" ou "decorative") ou lève une Error lisible.
 */
export function rolePathFor(want, kind) {
  if (want === "rank") {
    if (kind !== "rank") throw new Error(NOT_A_RANK);
    return "rank";
  }
  if (want === "decorative") {
    if (kind === "rank") throw new Error(IS_A_RANK);
    if (kind !== "decorative") throw new Error(NOT_DECORATIVE);
    return "decorative";
  }
  return kind === "rank" ? "rank" : "decorative";
}

function roleIdsOf(member) {
  const cache = member?.roles?.cache;
  if (typeof cache?.keys === "function") return [...cache.keys()];
  return Array.isArray(cache) ? cache.map((role) => role.id) : [];
}

/** Palier 0 % : association explicite d'un des rôles ACTUELS du membre (jamais son nom). */
async function hasTier0Role(member) {
  try {
    const tiers = await loadRoleTiersStrict(member.guild.id);
    return roleIdsOf(member).some((id) => tiers.get(id) === 0);
  } catch {
    return false;
  }
}

/**
 * Pure : quel droit /rank s'applique. `full` (OWNER, ADMIN+ autorisé, palier 0 %, délégué) :
 * rôles ordinaires avec hiérarchie et garde centrale ; `personal` : le SYS+ donne SON rôle perso ;
 * null : refus.
 */
export function rankMode({ full, sysPlus, ownsRole }) {
  if (ownsRole && sysPlus) return "personal";
  if (full) return "full";
  return null;
}

async function rankAccess(guild, member, settings, roleId) {
  const full = canManageRoles(member, settings) || isRankDelegate(guild.id, member.id) || await hasTier0Role(member);
  const ownsRole = Boolean(roleId) && ownerOfPersonalRole(guild.id, roleId) === member.id;
  const sysPlus = ownsRole && isSysPlus(member, settings?.sysPlus?.roleId ?? null);
  return rankMode({ full, sysPlus, ownsRole });
}

async function applyPersonalRole({ guild, actor, target, role, add, settings }) {
  if (target.user?.bot) throw new Error("Un rôle perso ne se donne pas à un bot.");
  if (target.id === actor.id) throw new Error("C'est déjà ton rôle perso.");
  const hasRole = target.roles.cache.has(role.id);
  if (add && hasRole) return { changed: false, target, role };
  if (!add && !hasRole) return { changed: false, target, role };
  if (add) {
    const { done, refused } = await grantPersonalRole(guild, role, actor.id, [target.id], settings);
    if (!done.length) throw new Error(refused[0] ? `Refusé : ${refused[0].replace(/^<@\d+> \(|\)$/g, "")}.` : "Attribution impossible.");
  } else {
    const done = await takePersonalRole(guild, role, actor.id, [target.id]);
    if (!done.length) throw new Error("Retrait impossible.");
  }
  recordSysPlusAudit(guild.id, actor.id, add ? "role.personal_add" : "role.personal_remove", target.id, { roleId: role.id, roleName: role.name });
  await sendCentralLog(guild, settings, systemLogEmbed({ category: "permissions", title: add ? "🎭 Rôle perso donné" : "🎭 Rôle perso retiré", description: `Acteur : <@${actor.id}>\nCible : <@${target.id}>\nRôle : <@&${role.id}>` })).catch(() => {});
  return { changed: true, target, role };
}

async function applyRole({ guild, actor, targetId, roleId, add, settings, want = "auto" }) {
  const freshActor = await guild.members.fetch({ user: actor.id, force: true });
  const [target, role, botMember] = await Promise.all([
    guild.members.fetch({ user: targetId, force: true }).catch(() => null),
    guild.roles.fetch(roleId, { force: true }).catch(() => null),
    guild.members.fetchMe({ force: true }),
  ]);
  if (!target) throw new Error("Membre introuvable sur ce serveur.");
  if (!role) throw new Error("Rôle introuvable.");
  // Décision 178 : /rank pour les rangs, /role add pour les rôles décoratifs.
  // Décision 179 : palier 0 % et membres autorisés (/role access) rankent jusqu'au palier 1 %.
  const ownsRole = ownerOfPersonalRole(guild.id, roleId) === freshActor.id;
  const info = await guildRoleInfo(guild, role, { settings });
  const path = ownsRole && want !== "rank" ? "decorative" : rolePathFor(want, info.kind);
  let mode;
  if (path === "rank") {
    const actorIsOwner = isPndOwner(freshActor.id);
    if (!(actorIsOwner || isRankDelegate(guild.id, freshActor.id) || await hasTier0Role(freshActor))) throw new Error(RANK_DENIED.replace(/^⛔ /, ""));
    const refusal = rankGrantRefusal({ role, tier: info.tier, access: info.access, actorIsOwner })
      ?? (add && !actorIsOwner ? blrGrantRefusal(guild.id, target.id, role) : null);
    if (refusal) throw new Error(refusal);
    mode = "rank";
  } else {
    mode = await rankAccess(guild, freshActor, settings, roleId);
    if (!mode) throw new Error(ROLE_ADD_DENIED.replace(/^⛔ /, ""));
  }
  if (!botMember.permissions.has(P.ManageRoles)) throw new Error("Je dois avoir la permission Gérer les rôles.");
  if (role.position >= botMember.roles.highest.position) throw new Error("Le rôle demandé est au-dessus ou au même niveau que le rôle du bot.");
  // Rôle perso du SYS+ : placé à son niveau, sans permission ; la garde centrale (BLR, permissions)
  // et la limite d'amis du panneau s'appliquent dans grantTo.
  if (mode === "personal") return applyPersonalRole({ guild, actor: freshActor, target, role, add, settings });
  const denied = hierarchyError(freshActor, target, role, botMember);
  if (denied) throw new Error(denied);
  // Rang (décision 179) : règle de /rank vérifiée plus haut ; l'OWNER passe par la garde centrale (BLR).
  // Autres rôles : SYS+, ADMIN+, WHITELIST, paliers : OWNER seulement ; rôles à permissions : OWNER ou palier 0 %.
  if (mode !== "rank" || isPndOwner(freshActor.id)) {
    await assertRoleGrantable(guild, role, { actorId: freshActor.id, actorRoleIds: roleIdsOf(freshActor), settings, removal: !add, targetId: target.id });
  }
  const hasRole = target.roles.cache.has(role.id);
  if (add && hasRole) return { changed: false, target, role };
  if (!add && !hasRole) return { changed: false, target, role };
  if (add) await target.roles.add(role, `Gestion des rôles par ${actor.id}`);
  else await target.roles.remove(role, `Gestion des rôles par ${actor.id}`);
  recordSysPlusAudit(guild.id, actor.id, add ? "role.add" : "role.remove", target.id, { roleId: role.id, roleName: role.name });
  await sendCentralLog(guild, settings, systemLogEmbed({ category: "permissions", title: add ? "🎭 Rôle attribué" : "🎭 Rôle retiré", description: `Acteur : <@${actor.id}>\nCible : <@${target.id}>\nRôle : <@&${role.id}>` })).catch(() => {});
  return { changed: true, target, role };
}

function isPndOwner(userId) {
  const owner = parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID);
  return Boolean(owner && owner === userId);
}

/** /rankacces donner|retirer|liste : OWNER configuré uniquement (décision 121). */
export function rankAccessReply(interaction) {
  if (!interaction.guild) return { content: "Cette commande doit être utilisée dans un serveur." };
  if (!isPndOwner(interaction.user.id)) return { content: "⛔ Seul l'OWNER configuré des bots autorise un membre à utiliser /rank." };
  const sub = interaction.options.getSubcommand(false);
  const guildId = interaction.guild.id;
  if (sub === "liste") {
    const rows = listRankDelegates(guildId);
    return { content: rows.length
      ? `🎭 Membres autorisés à utiliser /rank (${rows.length}/${MAX_RANK_DELEGATES}) :\n${rows.map((r) => `• <@${r.memberId}> depuis <t:${Math.floor(r.grantedAt / 1000)}:d>`).join("\n")}\nIls donnent seulement des rôles ordinaires placés sous leur rôle le plus haut.`
      : "Aucun membre autorisé : /rank reste réservé à l'OWNER, aux ADMIN+ autorisés et au palier 0 % (et aux SYS+ pour leur propre rôle perso)." };
  }
  const user = interaction.options.getUser("membre", true);
  if (user.bot) return { content: "Un bot ne peut pas être autorisé." };
  if (sub === "donner") {
    const result = addRankDelegate(guildId, user.id, interaction.user.id);
    if (result === "full") return { content: `Limite atteinte (${MAX_RANK_DELEGATES} membres). Retire d'abord quelqu'un.` };
    if (result === "already") return { content: `ℹ️ <@${user.id}> est déjà autorisé.` };
    recordSysPlusAudit(guildId, interaction.user.id, "role.rank_delegate_add", user.id, {});
    return { content: `✅ <@${user.id}> peut maintenant utiliser /rank sur ce serveur, pour des rôles ordinaires seulement : jamais SYS+, ADMIN+, WHITELIST, un rôle de palier ou un rôle à permissions, et toujours sous son rôle le plus haut. Retrait : \`/rankacces retirer\`.` };
  }
  if (sub === "retirer") {
    if (!removeRankDelegate(guildId, user.id)) return { content: `ℹ️ <@${user.id}> n'était pas autorisé.` };
    recordSysPlusAudit(guildId, interaction.user.id, "role.rank_delegate_remove", user.id, {});
    return { content: `✅ <@${user.id}> ne peut plus utiliser /rank (sauf s'il est ADMIN+ autorisé ou au palier 0 %).` };
  }
  return { content: "Sous-commande inconnue." };
}

const RANKALL_DENIED = "⛔ Commande réservée au propriétaire configuré des bots.";

/** Shared preview for =rankall and /rankall. Throws user-facing errors; mutates nothing on Discord. */
async function buildRankAllPreview(guild, actorId, roleId, settings = null) {
  const [actor, botMember, role] = await Promise.all([
    guild.members.fetch({ user: actorId, force: true }),
    guild.members.fetchMe({ force: true }),
    guild.roles.fetch(roleId, { force: true }),
  ]);
  if (!role) throw new Error("Rôle introuvable.");
  if (role.managed || role.id === guild.id) throw new Error("Ce rôle est protégé ou géré par une intégration.");
  const dangerous = dangerousRolePermissions(role);
  if (dangerous.length) throw new Error(`Refusé : ce rôle porte des permissions sensibles (${dangerous.join(", ")}). Une attribution générale ne peut concerner qu'un rôle cosmétique ou d'accès.`);
  await assertRoleGrantable(guild, role, { automatic: true, settings });
  if (!botMember.permissions.has(P.ManageRoles)) throw new Error("Je dois avoir la permission Gérer les rôles.");
  const members = await fetchAllMembers(guild);
  const plan = planRankAll({ members: [...members.values()], role, guild, actor, botMember, blocked: (member) => (blrGrantRefusal(guild.id, member.id, role) ? "membre BLR" : null) });
  if (!plan.eligible.length) throw new Error("Aucun membre éligible à cette attribution.");
  if (plan.eligible.length > RANKALL_MAX_MEMBERS) throw new Error(`Trop de membres concernés (${plan.eligible.length}). Plafond : ${RANKALL_MAX_MEMBERS}.`);
  const job = createRankAllPreview({ guildId: guild.id, actorId, roleId: role.id, eligibleCount: plan.eligible.length, skippedCount: plan.skipped.length });
  const sample = plan.eligible.slice(0, 10).map((member) => member.displayName ?? member.user?.username ?? member.id).join(", ");
  const reasons = new Map();
  for (const item of plan.skipped) reasons.set(item.reason, (reasons.get(item.reason) ?? 0) + 1);
  const reasonLines = [...reasons.entries()].slice(0, 4).map(([reason, count]) => `  • ${count} — ${reason}`).join("\n");
  const content = [
    "⚠️ **Attribution générale — aperçu**",
    `Rôle : <@&${role.id}>`,
    `Membres concernés : **${plan.eligible.length}**`,
    `Déjà titulaires : **${plan.alreadyHolding}** · Bots exclus : **${plan.bots}**`,
    `Ignorés (hiérarchie/protection) : **${plan.skipped.length}**${reasonLines ? `\n${reasonLines}` : ""}`,
    `Exemples : ${sample}${plan.eligible.length > 10 ? "…" : ""}`,
    "",
    "Confirme dans les 60 secondes. Tu pourras arrêter l'opération en cours, puis l'annuler pendant 15 minutes.",
  ].join("\n");
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`rankall:confirm:${job.id}`).setLabel(`Confirmer pour ${plan.eligible.length} membres`).setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`rankall:abort:${job.id}`).setLabel("Annuler").setStyle(ButtonStyle.Secondary),
  );
  return { content, components: [row], allowedMentions: { parse: [] } };
}

function rankAllSummary(title, role, result, skipped) {
  return `${title}\nRôle : <@&${role.id}>\nAttribués : **${result.assigned}**\nÉchecs / changements de hiérarchie : **${result.failed}**${skipped != null ? `\nIgnorés au précontrôle : **${skipped}**` : ""}`;
}

async function editRankAllMessage(interaction, payload) {
  try { await interaction.editReply(payload); }
  catch {
    // Interaction tokens expire after 15 minutes; fall back to the message itself when possible.
    await interaction.message?.edit?.(payload).catch(() => {});
  }
}

async function handleRankAllButton(interaction, settings) {
  const [, action, jobId] = interaction.customId.split(":");
  const job = getRankAllJob(jobId);
  if (!interaction.guild || !job || job.guildId !== interaction.guild.id) {
    await interaction.reply({ content: "Cette attribution est introuvable ou a expiré.", ephemeral: true });
    return true;
  }
  if (!isPndOwner(interaction.user.id)) {
    await interaction.reply({ content: RANKALL_DENIED, ephemeral: true });
    return true;
  }
  if (interaction.user.id !== job.actorId) {
    await interaction.reply({ content: "Cette attribution appartient à un autre utilisateur.", ephemeral: true });
    return true;
  }

  if (action === "abort") {
    const cancelled = cancelRankAllPreview(jobId, interaction.user.id);
    await interaction.update({ content: cancelled ? "✖️ Attribution générale annulée. Aucun rôle n'a été modifié." : "Cette attribution n'est plus en attente.", components: [], allowedMentions: { parse: [] } });
    return true;
  }

  if (action === "stop") {
    const requested = requestRankAllStop(jobId, interaction.user.id);
    await interaction.reply({ content: requested ? "⏹️ Arrêt demandé : l'opération s'interrompt après le membre en cours." : "Cette attribution n'est plus en cours.", ephemeral: true });
    return true;
  }

  if (action === "undo") {
    const check = canUndoRankAllJob(job, interaction.user.id);
    if (!check.ok) {
      await interaction.reply({ content: `❌ ${check.reason}`, ephemeral: true });
      return true;
    }
    await interaction.deferUpdate();
    const role = await interaction.guild.roles.fetch(job.roleId, { force: true }).catch(() => null);
    if (!role) {
      await editRankAllMessage(interaction, { content: "❌ Le rôle n'existe plus : rien à retirer.", components: [] });
      return true;
    }
    await editRankAllMessage(interaction, { content: `↩️ Annulation en cours : retrait de <@&${role.id}> à ${job.assigned.length} membre(s)…`, components: [], allowedMentions: { parse: [] } });
    const result = await undoRankAllJob({ job, guild: interaction.guild, role });
    recordSysPlusAudit(interaction.guild.id, interaction.user.id, "role.rankall_undo", null, { jobId, roleId: role.id, removed: result.removed, failed: result.failed });
    await sendCentralLog(interaction.guild, settings, systemLogEmbed({ category: "permissions", title: "↩️ Attribution générale annulée", description: `Acteur : <@${interaction.user.id}>\nRôle : <@&${role.id}>\nRetirés : **${result.removed}**\nDéjà retirés : **${result.skipped}**\nÉchecs : **${result.failed}**` })).catch(() => {});
    await editRankAllMessage(interaction, { content: result.alreadyUndone ? "ℹ️ Cette attribution a déjà été annulée." : `↩️ **Annulation terminée**\nRôle : <@&${role.id}>\nRetirés : **${result.removed}**\nDéjà retirés : **${result.skipped}**\nÉchecs : **${result.failed}**`, components: [], allowedMentions: { parse: [] } });
    return true;
  }

  if (action !== "confirm") return false;
  const claim = claimRankAllJob(jobId, interaction.user.id);
  if (!claim.ok) {
    await interaction.reply({ content: claim.reason, ephemeral: true });
    return true;
  }
  await interaction.deferUpdate();
  const stopRow = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`rankall:stop:${jobId}`).setLabel("Arrêter").setStyle(ButtonStyle.Secondary));
  try {
    const [actor, botMember, role] = await Promise.all([
      interaction.guild.members.fetch({ user: interaction.user.id, force: true }),
      interaction.guild.members.fetchMe({ force: true }),
      interaction.guild.roles.fetch(job.roleId, { force: true }),
    ]);
    if (!role || role.managed || role.id === interaction.guild.id) throw new Error("Ce rôle est introuvable ou protégé.");
    if (dangerousRolePermissions(role).length) throw new Error("Ce rôle a reçu des permissions sensibles depuis l'aperçu : attribution refusée.");
    await assertRoleGrantable(interaction.guild, role, { automatic: true, settings });
    if (!botMember.permissions.has(P.ManageRoles)) throw new Error("Permission Gérer les rôles manquante.");
    const members = await fetchAllMembers(interaction.guild);
    const plan = planRankAll({ members: [...members.values()], role, guild: interaction.guild, actor, botMember });
    await editRankAllMessage(interaction, { content: `⏳ Attribution de <@&${role.id}> en cours : 0/${plan.eligible.length}…`, components: [stopRow], allowedMentions: { parse: [] } });
    const result = await executeRankAllJob({
      job: claim.job,
      guild: interaction.guild,
      role,
      actor,
      botMember,
      members: plan.eligible,
      canManageRoles: () => botMember.permissions.has(P.ManageRoles),
      onProgress: (progress) => editRankAllMessage(interaction, { content: `⏳ Attribution de <@&${role.id}> en cours : ${progress.processed}/${progress.total} · attribués ${progress.assigned} · échecs ${progress.failed}`, components: [stopRow], allowedMentions: { parse: [] } }),
    });
    recordSysPlusAudit(interaction.guild.id, interaction.user.id, "role.rankall", null, { jobId, roleId: role.id, roleName: role.name, assigned: result.assigned, failed: result.failed, status: result.status });
    const title = result.status === "stopped" ? `⏹️ **Attribution arrêtée** (${result.processed}/${result.total})` : "✅ **Attribution terminée**";
    await sendCentralLog(interaction.guild, settings, systemLogEmbed({ category: "permissions", title: "🎭 Attribution générale de rôle", description: `Acteur : <@${interaction.user.id}>\n${rankAllSummary(title, role, result, plan.skipped.length)}` })).catch(() => {});
    const undoRow = result.assigned
      ? [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`rankall:undo:${jobId}`).setLabel("Annuler l'attribution (15 min)").setStyle(ButtonStyle.Secondary))]
      : [];
    await editRankAllMessage(interaction, { content: rankAllSummary(title, role, result, plan.skipped.length), components: undoRow, allowedMentions: { parse: [] } });
  } catch (error) {
    await editRankAllMessage(interaction, { content: `❌ ${error instanceof Error ? error.message : "Attribution interrompue."}`, components: [] });
  }
  return true;
}

function panelRows(memberId = null, roleId = null) {
  if (!memberId) {
    return [new ActionRowBuilder().addComponents(
      new UserSelectMenuBuilder().setCustomId(MEMBER_SELECT).setPlaceholder("Choisir un membre").setMinValues(1).setMaxValues(1),
    )];
  }
  if (!roleId) {
    return [
      new ActionRowBuilder().addComponents(
        new UserSelectMenuBuilder().setCustomId(`herrole:member:${memberId}`).setPlaceholder("Changer de membre").setMinValues(1).setMaxValues(1),
      ),
      new ActionRowBuilder().addComponents(
        new RoleSelectMenuBuilder().setCustomId(`herrole:role:${memberId}`).setPlaceholder("Choisir un rôle").setMinValues(1).setMaxValues(1),
      ),
    ];
  }
  return [
    new ActionRowBuilder().addComponents(
      new UserSelectMenuBuilder().setCustomId(`herrole:member:${memberId}`).setPlaceholder("Changer de membre").setMinValues(1).setMaxValues(1),
    ),
    new ActionRowBuilder().addComponents(
      new RoleSelectMenuBuilder().setCustomId(`herrole:role:${memberId}:${roleId}`).setPlaceholder("Changer de rôle").setMinValues(1).setMaxValues(1),
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`herrole:apply:add:${memberId}:${roleId}`).setLabel("Ajouter le rôle").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`herrole:apply:remove:${memberId}:${roleId}`).setLabel("Retirer le rôle").setStyle(ButtonStyle.Danger),
    ),
  ];
}

async function replyResult(interaction, add, result) {
  const verb = add ? "attribué à" : "retiré à";
  const status = result.changed ? "✅" : "ℹ️";
  const content = result.changed
    ? `${status} Le rôle **${result.role.name}** a été ${verb} **${result.target.displayName}**.`
    : `${status} Aucun changement : **${result.target.displayName}** ${add ? "possède déjà" : "ne possède pas"} le rôle **${result.role.name}**.`;
  await interaction.reply({ content, ephemeral: true, allowedMentions: { parse: [] } });
}

export async function handleRoleMessage(message, settings = {}) {
  const [command] = message.content.trim().split(/\s+/);
  const name = command?.toLowerCase();
  if (name === "=rankall") {
    if (!message.guild || !message.member) return true;
    if (!isPndOwner(message.author.id)) {
      await message.reply({ content: RANKALL_DENIED, allowedMentions: { parse: [] } });
      return true;
    }
    const role = message.mentions.roles.first();
    if (!role) {
      await message.reply({ content: "Utilisation : `=rankall @rôle`.", allowedMentions: { parse: [] } });
      return true;
    }
    try {
      await message.reply(await buildRankAllPreview(message.guild, message.author.id, role.id, settings));
    } catch (error) {
      await message.reply({ content: `❌ ${error instanceof Error ? error.message : "Action impossible."}`, allowedMentions: { parse: [] } });
    }
    return true;
  }
  if (!["=rank", "=unrank", "=addrole", "=removerole"].includes(name)) return false;
  const prefixWant = name === "=rank" || name === "=unrank" ? "rank" : "decorative";
  const prefixAdd = name === "=rank" || name === "=addrole";
  if (!message.guild || !message.member) return true;
  try {
    const target = message.mentions.members.first();
    const role = message.mentions.roles.first();
    if (!target || !role) throw new Error(`Utilisation : \`${name} @membre @rôle\`.`);
    const result = await applyRole({ guild: message.guild, actor: message.member, targetId: target.id, roleId: role.id, add: prefixAdd, settings, want: prefixWant });
    await message.reply({ content: result.changed ? `✅ Rôle **${role.name}** ${prefixAdd ? "ajouté à" : "retiré à"} **${target.displayName}**.` : "ℹ️ Aucun changement nécessaire.", allowedMentions: { parse: [] } });
  } catch (error) {
    await message.reply({ content: `❌ ${error instanceof Error ? error.message : "Action impossible."}`, allowedMentions: { parse: [] } });
  }
  return true;
}

/**
 * Pur : texte de `/role list` (décision 173). Rôles d'un membre (du plus haut au plus bas, sans
 * @everyone) ou membres d'un rôle. Les membres d'un rôle viennent du cache du bot : le texte le dit,
 * pour qu'une liste partielle ne passe jamais pour complète.
 */
export function formatRoleList({ member = null, role = null, max = 40 }) {
  if (member) {
    const roles = (member.roles ?? []).filter((item) => item.id !== member.guildId).sort((a, b) => b.position - a.position);
    if (!roles.length) return `**${member.displayName}** n'a aucun rôle.`;
    const shown = roles.slice(0, max).map((item) => `<@&${item.id}>`).join(" ");
    return `**Rôles de ${member.displayName}** (${roles.length}) : ${shown}${roles.length > max ? ` … et ${roles.length - max} autre(s).` : ""}`;
  }
  if (role) {
    const members = role.members ?? [];
    if (!members.length) return `Aucun membre connu du bot n'a <@&${role.id}> (liste tirée du cache du bot).`;
    const shown = members.slice(0, max).map((item) => item.displayName).join(", ");
    return `**Membres avec <@&${role.id}>** (${members.length}, connus du bot) : ${shown}${members.length > max ? ` … et ${members.length - max} autre(s).` : ""}`;
  }
  return "Choisis un membre ou un rôle.";
}

/**
 * Pur : texte de /role history (décision 175). `entries` : entrées « mise à jour des rôles d'un membre »
 * du journal d'audit Discord (au plus `scanned`), filtrées ici sur la cible. Échantillon borné et annoncé
 * comme tel : Discord ne garde ce journal que 45 jours et seules les `scanned` dernières entrées sont lues.
 */
export function formatRoleHistory(entries, { targetId, targetName, scanned = 100, max = 15 }) {
  const lines = [];
  for (const entry of entries ?? []) {
    if (entry?.targetId !== targetId) continue;
    for (const change of entry.changes ?? []) {
      if (change?.key !== "$add" && change?.key !== "$remove") continue;
      const roles = (change.new ?? []).map((role) => `<@&${role.id}>`).join(" ");
      if (!roles) continue;
      const when = Math.floor(Number(entry.createdTimestamp ?? 0) / 1000);
      lines.push(`• <t:${when}:f> ${change.key === "$add" ? "➕" : "➖"} ${roles} par ${entry.executorId ? `<@${entry.executorId}>` : "inconnu"}${entry.reason ? ` — ${String(entry.reason).slice(0, 80)}` : ""}`);
    }
  }
  const scope = `parmi les ${scanned} dernières modifications de rôles du serveur (journal d'audit Discord, 45 jours au plus)`;
  if (!lines.length) return `Aucun changement de rôle trouvé pour **${targetName}** ${scope}.`;
  return [`**Historique des rôles de ${targetName}** (${lines.length}, ${scope})`, ...lines.slice(0, max), lines.length > max ? `… et ${lines.length - max} autre(s).` : null]
    .filter(Boolean).join("\n");
}

export async function handleRoleInteraction(interaction, settings = {}) {
  if (interaction.isChatInputCommand() && interaction.commandName === "rolehistory") {
    if (!interaction.guild) {
      await interaction.reply({ content: "Cette commande doit être utilisée dans un serveur.", ephemeral: true });
      return true;
    }
    const actor = await interaction.guild.members.fetch({ user: interaction.user.id, force: true }).catch(() => null);
    if (!actor || !(isPndOwner(interaction.user.id) || canManageRoles(actor, settings))) {
      await interaction.reply({ content: "⛔ Accès réservé à l'OWNER, aux SYS+ et aux ADMIN+ autorisés sur les rôles.", ephemeral: true });
      return true;
    }
    const user = interaction.options.getUser("membre", true);
    await interaction.deferReply({ ephemeral: true });
    const logs = await interaction.guild.fetchAuditLogs({ type: AuditLogEvent.MemberRoleUpdate, limit: 100 }).catch(() => null);
    if (!logs) {
      await interaction.editReply({ content: "❌ Je ne peux pas lire le journal d'audit : il me faut la permission « Voir les logs du serveur »." });
      return true;
    }
    const entries = [...logs.entries.values()].map((entry) => ({
      targetId: entry.targetId ?? entry.target?.id ?? null, executorId: entry.executorId ?? entry.executor?.id ?? null,
      createdTimestamp: entry.createdTimestamp, reason: entry.reason ?? null, changes: entry.changes ?? [],
    }));
    const content = formatRoleHistory(entries, { targetId: user.id, targetName: user.username ?? user.id, scanned: 100 });
    await interaction.editReply({ content: content.slice(0, 2000), allowedMentions: { parse: [] } });
    return true;
  }
  if (interaction.isChatInputCommand() && interaction.commandName === "rolelist") {
    if (!interaction.guild) {
      await interaction.reply({ content: "Cette commande doit être utilisée dans un serveur.", ephemeral: true });
      return true;
    }
    const actor = await interaction.guild.members.fetch({ user: interaction.user.id, force: true }).catch(() => null);
    if (!actor || !(isPndOwner(interaction.user.id) || canManageRoles(actor, settings))) {
      await interaction.reply({ content: "⛔ Accès réservé à l'OWNER, aux SYS+ et aux ADMIN+ autorisés sur les rôles.", ephemeral: true });
      return true;
    }
    const user = interaction.options.getUser("membre", false);
    const role = interaction.options.getRole("role", false);
    const target = user ? await interaction.guild.members.fetch(user.id).catch(() => null) : null;
    if (user && !target) {
      await interaction.reply({ content: "Membre introuvable.", ephemeral: true });
      return true;
    }
    const content = formatRoleList({
      member: target ? { displayName: target.displayName, guildId: interaction.guild.id, roles: [...target.roles.cache.values()].map((item) => ({ id: item.id, position: item.position })) } : null,
      role: !target && role ? { id: role.id, members: [...(role.members?.values?.() ?? [])].map((item) => ({ displayName: item.displayName })) } : null,
    });
    await interaction.reply({ content: content.slice(0, 2000), ephemeral: true, allowedMentions: { parse: [] } });
    return true;
  }
  if (interaction.isChatInputCommand() && interaction.commandName === "rankall") {
    if (!interaction.guild) {
      await interaction.reply({ content: "Cette commande doit être utilisée dans un serveur.", ephemeral: true });
      return true;
    }
    if (!isPndOwner(interaction.user.id)) {
      await interaction.reply({ content: RANKALL_DENIED, ephemeral: true });
      return true;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const role = interaction.options.getRole("role", true);
      await interaction.editReply(await buildRankAllPreview(interaction.guild, interaction.user.id, role.id, settings));
    } catch (error) {
      await interaction.editReply({ content: `❌ ${error instanceof Error ? error.message : "Action impossible."}`, components: [] }).catch(() => {});
    }
    return true;
  }
  const isRolePanelManage = interaction.isChatInputCommand()
    && interaction.commandName === "rolepanel"
    && interaction.options.getSubcommand(false) === "manage";
  if (interaction.isChatInputCommand() && (ROLE_SLASH_COMMANDS.has(interaction.commandName) || isRolePanelManage)) {
    if (!interaction.guild) {
      await interaction.reply({ content: "Cette commande doit être utilisée dans un serveur.", ephemeral: true });
      return true;
    }
    const actor = await interaction.guild.members.fetch({ user: interaction.user.id, force: true }).catch(() => null);
    // /rank et /removerole : le droit exact (rôle perso, délégué, palier 0 %) est vérifié par applyRole.
    if (!actor || (isRolePanelManage && !canManageRoles(actor, settings))) {
      await interaction.reply({ content: isRolePanelManage ? "⛔ Accès réservé aux membres SYS+ ou ADMIN+ autorisés." : "Membre introuvable.", ephemeral: true });
      return true;
    }
    if (interaction.commandName === "rolepanel") {
      const embed = themePanelEmbed(new EmbedBuilder().setTitle("🌙 Gestion des rôles").setDescription("Choisis un membre, puis un rôle. Tu pourras ensuite l'ajouter ou le retirer. Les permissions et la hiérarchie sont revérifiées à chaque action."), { thumbnailUrl: herBotAvatar(interaction.guild) });
      await interaction.reply({ embeds: [embed], components: panelRows(), ephemeral: true });
      return true;
    }
    const target = interaction.options.getMember("membre") ?? await interaction.guild.members.fetch(interaction.options.getUser("membre", true).id).catch(() => null);
    const role = interaction.options.getRole("role", true);
    if (!target) {
      await interaction.reply({ content: "Membre introuvable.", ephemeral: true });
      return true;
    }
    try {
      const [want, add] = ROLE_SLASH[interaction.commandName];
      const result = await applyRole({ guild: interaction.guild, actor, targetId: target.id, roleId: role.id, add, settings, want });
      await replyResult(interaction, add, result);
    } catch (error) {
      await interaction.reply({ content: `❌ ${error instanceof Error ? error.message : "Action impossible."}`, ephemeral: true });
    }
    return true;
  }

  if (interaction.isChatInputCommand() && interaction.commandName === "rankacces") {
    await interaction.reply({ ...rankAccessReply(interaction), ephemeral: true, allowedMentions: { parse: [] } });
    return true;
  }
  if (interaction.isButton() && interaction.customId.startsWith("rankall:")) {
    return handleRankAllButton(interaction, settings);
  }
  if (!interaction.isMessageComponent() || !interaction.customId.startsWith("herrole:")) return false;
  if (!interaction.guild) {
    await interaction.reply({ content: "Cette interaction doit être utilisée dans un serveur.", ephemeral: true });
    return true;
  }
  const actor = await interaction.guild.members.fetch({ user: interaction.user.id, force: true }).catch(() => null);
  if (!actor || !canManageRoles(actor, settings)) {
    await interaction.reply({ content: "⛔ Tu n'as plus les permissions nécessaires.", ephemeral: true });
    return true;
  }
  const [scope, action, a, b] = interaction.customId.split(":");
  try {
    if (action === "member" && (interaction.isUserSelectMenu())) {
      const memberId = interaction.values[0];
      const panel = themePanelEmbed(new EmbedBuilder().setTitle("🌙 Gestion des rôles").setDescription(`Membre sélectionné : <@${memberId}>. Choisis maintenant un rôle.`), { thumbnailUrl: herBotAvatar(interaction.guild) });
      await interaction.update({ content: null, embeds: [panel], components: panelRows(memberId), allowedMentions: { parse: [] } });
      return true;
    }
    if (action === "role" && interaction.isRoleSelectMenu()) {
      const memberId = a;
      const roleId = interaction.values[0];
      const panel = themePanelEmbed(new EmbedBuilder().setTitle("🌙 Gestion des rôles").setDescription(`Membre : <@${memberId}>\nRôle : <@&${roleId}>\nChoisis l'action à effectuer.`), { thumbnailUrl: herBotAvatar(interaction.guild) });
      await interaction.update({ content: null, embeds: [panel], components: panelRows(memberId, roleId), allowedMentions: { parse: [] } });
      return true;
    }
    if (action === "apply" && interaction.isButton()) {
      const operation = a;
      const memberId = b;
      const roleId = interaction.customId.split(":")[4];
      const result = await applyRole({ guild: interaction.guild, actor, targetId: memberId, roleId, add: operation === "add", settings });
      const add = operation === "add";
      await interaction.update({ content: result.changed ? `✅ Rôle **${result.role.name}** ${add ? "attribué à" : "retiré à"} **${result.target.displayName}**.` : "ℹ️ Aucun changement nécessaire.", embeds: [], components: [], allowedMentions: { parse: [] } });
      return true;
    }
  } catch (error) {
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) await interaction.reply({ content: `❌ ${error instanceof Error ? error.message : "Action impossible."}`, ephemeral: true }).catch(() => {});
    return true;
  }
  return false;
}
