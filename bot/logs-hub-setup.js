// /logs configurer (OWNER, décision du 05/12) : crée ou répare le serveur de logs.
// Sans « appliquer », simple aperçu. Avec : crée les rôles de lecture, les catégories
// isolées (personne ne voit sauf les rôles prévus et le bot) et les salons manquants,
// replace les salons mal rangés et resynchronise leurs permissions.
// Ne supprime rien, sauf MZ sur demande explicite (supprimer-mz, décision 186) : les anciens salons
// hors liste sont seulement signalés.
import { ChannelType, PermissionFlagsBits } from "discord.js";
import { activeSourceGuildIds } from "./logs-config.js";
import { allLogChannels, hasIsolatedLogPermissions, isLogWriterBotRole, logRolesForCategory, logRolesForSource, logSourceForGuild, MZ_LOG_ROLES } from "./logs-hub.js";

const REASON = "Serveur de logs : configuration demandée par l'OWNER";
const BOT_ALLOW = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory];
const READER_ALLOW = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory];

/** Salons attendus (facultatifs compris) pour les serveurs sources actifs. */
export function expectedLogSpecs() {
  const active = new Set(activeSourceGuildIds().map(logSourceForGuild).filter(Boolean));
  return allLogChannels().filter((spec) => active.has(spec.source));
}

export function missingHubPermissions(me) {
  const missing = [];
  if (!me?.permissions?.has?.(PermissionFlagsBits.ManageChannels)) missing.push("Gérer les salons");
  if (!me?.permissions?.has?.(PermissionFlagsBits.ManageRoles)) missing.push("Gérer les rôles");
  return missing;
}

/**
 * Aperçu (apply = false) ou application. Retourne le compte rendu ; jamais de suppression.
 */
/** Rôle géré (créé par Discord à l'invitation) du bot `botId` sur ce serveur. */
export function managedBotRole(hub, botId) {
  return hub?.roles?.cache?.find?.((role) => role.managed === true && role.tags?.botId === botId) ?? null;
}

const overwriteList = (category) => [...(category?.permissionOverwrites?.cache?.values?.() ?? [])];

export async function syncLogsHub(hub, { apply = false, writer = null, writers = null } = {}) {
  const report = { rolesCreated: [], categoriesCreated: [], categoriesFixed: [], channelsCreated: [], channelsMoved: [], channelsSynced: [], strays: [], warnings: [] };
  const me = hub.members?.me;
  // Bot qui écrit les journaux : celui qui lance la commande (/logs configurer), ou le bot
  // désigné quand c'est l'installateur LOGS V2 qui prépare le serveur (décision 113).
  // Plusieurs bots qui écrivent (décision 172 : PRIME et SUCK ME) : l'accès passe par leur rôle
  // géré, porté par eux seuls, pour que chacun voie la catégorie isolée sans casser celle de l'autre.
  const writerList = (writers ?? (writer ? [writer] : null))?.filter(Boolean) ?? null;
  const multi = Boolean(writers);
  const writerRoles = multi ? writerList.map((item) => managedBotRole(hub, item.id)).filter(Boolean) : [];
  const author = writerList?.[0] ?? me;
  if (apply) {
    const missing = missingHubPermissions(me);
    if (missing.length) throw new Error(`Il manque au bot dans le serveur de logs : ${missing.join(", ")}.`);
  }
  const specs = expectedLogSpecs();
  const sources = [...new Set(specs.map((spec) => spec.source))];

  // 1. Rôles de lecture (sans aucune permission : ils ne servent qu'à voir les salons).
  for (const source of sources) {
    for (const roleSpec of logRolesForSource(source)) {
      const existing = hub.roles.cache.find((role) => role.name === roleSpec.name);
      if (existing) {
        if (existing.permissions?.has?.(PermissionFlagsBits.Administrator)) report.warnings.push(`Le rôle « ${roleSpec.name} » a la permission Administrateur : retire-la, sinon l'isolation des logs est refusée.`);
        continue;
      }
      report.rolesCreated.push(roleSpec.name);
      if (apply) await hub.roles.create({ name: roleSpec.name, color: roleSpec.color, permissions: [], mentionable: false, hoist: false, reason: REASON });
    }
  }

  // 2. Catégories isolées.
  const categories = new Map();
  for (const spec of specs) if (!categories.has(spec.category)) categories.set(spec.category, spec.source);
  const needsIsolation = (category, source) => {
    if (!multi) return !hasIsolatedLogPermissions(category, source, author);
    const current = overwriteList(category);
    // Ancien accès direct d'un membre (avant la décision 172) : remplacé par les rôles gérés.
    if (current.some((item) => item.type === 1 && item.allow?.has?.(PermissionFlagsBits.ViewChannel))) return true;
    if (writerRoles.some((role) => !current.some((item) => item.id === role.id && item.allow?.has?.(PermissionFlagsBits.ViewChannel)))) return true;
    return !writerList.every((item) => hasIsolatedLogPermissions(category, source, item));
  };
  const categoryChannels = new Map();
  for (const [name, source] of categories) {
    const overwrites = (current) => [
      { id: hub.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      ...(multi
        ? writerRoles.map((role) => ({ id: role.id, allow: BOT_ALLOW }))
        : [
            ...(author ? [{ id: author.id, allow: BOT_ALLOW }] : []),
            // Les autres bots qui écrivent (rôle géré, 4 permissions) gardent leur accès.
            ...overwriteList(current)
              .filter((item) => item.type === 0 && isLogWriterBotRole(hub.roles.cache.get?.(item.id), item))
              .map((item) => ({ id: item.id, allow: BOT_ALLOW })),
          ]),
      ...logRolesForCategory(name, source)
        .map((spec) => hub.roles.cache.find((role) => role.name === spec.name))
        .filter(Boolean)
        .map((role) => ({ id: role.id, allow: READER_ALLOW })),
    ];
    let category = hub.channels.cache.find((channel) => channel.type === ChannelType.GuildCategory && channel.name === name);
    if (!category) {
      report.categoriesCreated.push(name);
      if (apply) category = await hub.channels.create({ name, type: ChannelType.GuildCategory, permissionOverwrites: overwrites(), reason: REASON });
    } else if (needsIsolation(category, source)) {
      report.categoriesFixed.push(name);
      if (apply) await category.permissionOverwrites.set(overwrites(category), REASON);
    }
    if (category) categoryChannels.set(name, category);
  }

  // 3. Salons : créés, replacés ou resynchronisés avec leur catégorie.
  for (const spec of specs) {
    const category = categoryChannels.get(spec.category) ?? null;
    const channel = hub.channels.cache.find((item) => item.name === spec.name && item.type === ChannelType.GuildText);
    if (!channel) {
      report.channelsCreated.push(spec.name);
      if (apply && category) await hub.channels.create({ name: spec.name, type: ChannelType.GuildText, parent: category.id, reason: REASON });
      continue;
    }
    if (channel.parentId !== category?.id) {
      report.channelsMoved.push(spec.name);
      if (apply && category) await channel.setParent(category.id, { lockPermissions: true, reason: REASON });
      continue;
    }
    if (channel.permissionsLocked !== true) {
      report.channelsSynced.push(spec.name);
      if (apply) await channel.lockPermissions();
    }
  }

  // Anciens salons « logs-… » hors liste : signalés, jamais supprimés.
  const expected = new Set(specs.map((spec) => spec.name));
  report.strays = [...hub.channels.cache.values()]
    .filter((channel) => channel.type === ChannelType.GuildText && /logs-/.test(channel.name) && !expected.has(channel.name))
    .map((channel) => channel.name);
  return report;
}

/**
 * Retrait de MZ du serveur de logs (décision 186, demande de l'OWNER du 12/12) : catégories
 * « MZ… », leurs salons, les salons « mz-… » et les rôles de lecture MZ. MZ est désactivé : rien
 * n'y écrit. Refusé si une source MZ est active. Aperçu sans `apply`. Seule suppression permise ici.
 */
export async function removeMzFromHub(hub, { apply = false, mzActive = false } = {}) {
  const report = { categories: [], channels: [], roles: [], failed: [] };
  if (mzActive) throw new Error("La source MZ est active : retrait refusé. Désactive-la d'abord.");
  const isMzCategory = (c) => c.type === ChannelType.GuildCategory && /^mz(\b|\s|—|-)/i.test(String(c.name).trim());
  const categories = [...hub.channels.cache.values()].filter(isMzCategory);
  const categoryIds = new Set(categories.map((c) => c.id));
  const channels = [...hub.channels.cache.values()].filter((c) => c.type !== ChannelType.GuildCategory
    && (categoryIds.has(c.parentId) || /^mz-/i.test(String(c.name))));
  const mzRoleNames = new Set(MZ_LOG_ROLES.map((r) => r.name));
  const roles = [...hub.roles.cache.values()].filter((r) => mzRoleNames.has(r.name) && !r.managed);
  const remove = async (item, list, label) => {
    list.push(label);
    if (!apply) return;
    try { await item.delete("Serveur de logs : retrait de MZ demandé par l'OWNER"); } catch { report.failed.push(label); }
  };
  for (const c of channels) await remove(c, report.channels, c.name);
  for (const c of categories) await remove(c, report.categories, c.name);
  for (const r of roles) await remove(r, report.roles, r.name);
  return report;
}

export function formatMzReport(report, { apply }) {
  const list = (items) => (items.length ? items.map((name) => `\`${name}\``).join(", ") : "aucun");
  const verb = apply ? "supprimés" : "à supprimer";
  const lines = [
    `🧹 **MZ dans le serveur de logs** : catégories ${verb} : ${list(report.categories)}`,
    `Salons ${verb} : ${list(report.channels)}`,
    `Rôles ${verb} : ${list(report.roles)}`,
  ];
  if (report.failed.length) lines.push(`⚠️ Suppression refusée par Discord pour : ${list(report.failed)} (vérifie « Gérer les salons » et « Gérer les rôles »).`);
  return lines.join("\n");
}

export function formatHubReport(report, { apply, ready = null, writers = null }) {
  const list = (items) => (items.length ? items.map((name) => `\`${name}\``).join(", ") : "aucun");
  const verb = apply ? "" : " (à faire)";
  const lines = [
    apply ? "✅ **Serveur de logs configuré**" : "🔎 **Aperçu de la configuration du serveur de logs** : rien n'a encore été modifié.",
    `Rôles créés${verb} : ${list(report.rolesCreated)}`,
    `Catégories créées${verb} : ${list(report.categoriesCreated)}`,
    `Catégories réisolées${verb} : ${list(report.categoriesFixed)}`,
    `Salons créés${verb} : ${list(report.channelsCreated)}`,
    `Salons replacés${verb} : ${list(report.channelsMoved)}`,
    `Salons resynchronisés${verb} : ${list(report.channelsSynced)}`,
  ];
  if (writers?.length) lines.push(`Bots qui écrivent les journaux (accès par leur rôle géré) : ${list(writers)}`);
  if (report.strays.length) lines.push(`Anciens salons gardés tels quels (supprime-les à la main si besoin) : ${list(report.strays)}`);
  for (const warning of report.warnings) lines.push(`⚠️ ${warning}`);
  if (ready != null) lines.push(ready ? "🟢 Tous les salons obligatoires sont prêts : les journaux arrivent." : "🟠 Des salons obligatoires manquent encore : relance avec `appliquer:true`.");
  if (!apply) lines.push("Pour appliquer : `/logs configurer appliquer:true`.");
  lines.push("Donne les rôles « Logs … » aux personnes qui doivent lire chaque catégorie.");
  return lines.join("\n").slice(0, 1990);
}
