// LOGS V2 — bot installateur (décision 113). Application Discord séparée, lancée à la main par
// l'OWNER sur le VPS, qui prépare le serveur de logs EXISTANT (jamais un deuxième serveur) :
//   1. analyse les rôles, catégories et salons ;
//   2. aperçu par défaut, application seulement avec --appliquer ;
//   3. crée ce qui manque avec la structure réellement utilisée par les bots (logs-hub.js) ;
//   4. donne l'écriture aux bots qui publient les journaux (décision 172, amende 113) : PRIME, qui
//      relaie les journaux des bots dédiés, et SUCK ME, qui porte /logs. Chacun reçoit 4 permissions
//      seulement, par son rôle géré (créé par Discord à l'invitation, porté par ce seul bot) ;
//   5. vérifie les permissions de ces bots salon par salon et signale tout bot de trop ;
//   6. rend un rapport. Rien n'est jamais supprimé.
// L'installateur a besoin d'Administrateur pendant son passage (les catégories sont fermées à tous
// sauf aux rôles de lecture et aux bots qui écrivent) ; le rapport rappelle de le retirer ensuite.
import { PermissionFlagsBits } from "discord.js";
import { inspectLogsHub } from "./logs-hub.js";
import { expectedLogSpecs, managedBotRole, syncLogsHub } from "./logs-hub-setup.js";

export const WRITER_PERMISSIONS = Object.freeze({
  bits: PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages | PermissionFlagsBits.EmbedLinks | PermissionFlagsBits.ReadMessageHistory,
  labels: ["Voir le salon", "Envoyer des messages", "Intégrer des liens", "Voir les anciens messages"],
});

const SNOWFLAKE = /^\d{17,20}$/;

/** Pur : lien d'invitation, permissions minimales, serveur imposé. */
export function inviteLink(clientId, guildId, permissions) {
  if (!SNOWFLAKE.test(String(clientId)) || !SNOWFLAKE.test(String(guildId))) throw new Error("Identifiant invalide.");
  const url = new URL("https://discord.com/oauth2/authorize");
  url.searchParams.set("client_id", String(clientId));
  url.searchParams.set("scope", "bot");
  url.searchParams.set("permissions", String(permissions));
  url.searchParams.set("guild_id", String(guildId));
  url.searchParams.set("disable_guild_select", "true");
  return url.toString();
}

/**
 * Passage complet. `client` : client discord.js connecté avec le token de l'installateur.
 * `writerIds` : bots qui écrivent (PRIME et SUCK ME) ; `writerId` reste accepté seul.
 * Renvoie un rapport ; ne lève que pour un serveur introuvable ou des identifiants invalides.
 */
export async function runLogsInstaller({ client, hubId, writerId = null, writerIds = null, apply = false }) {
  if (!SNOWFLAKE.test(String(hubId))) throw new Error("Serveur de logs invalide.");
  const ids = [...new Set((writerIds ?? [writerId]).map((id) => String(id ?? "").trim()))];
  if (!ids.length || ids.some((id) => !SNOWFLAKE.test(id))) throw new Error("Identifiant du bot qui écrit les journaux invalide (--ecrivain).");
  const report = { hubId, apply, blocking: [], warnings: [], sync: null, writers: [], extraBots: [], channels: { ok: 0, failing: [] }, ready: null, invites: {} };
  const hub = await client.guilds.fetch(hubId).catch(() => null);
  if (!hub) {
    report.blocking.push("L'installateur n'est pas dans le serveur de logs.");
    report.invites.installer = inviteLink(client.user.id, hubId, PermissionFlagsBits.Administrator);
    return report;
  }
  await Promise.all([hub.roles.fetch(), hub.channels.fetch()]);
  const me = hub.members.me ?? await hub.members.fetchMe();
  if (!me.permissions.has(PermissionFlagsBits.Administrator)) {
    report.blocking.push("L'installateur doit avoir Administrateur pendant son passage (les salons de logs sont fermés à tous les autres).");
  }

  const members = [];
  report.invites.writers = [];
  for (const id of ids) {
    const member = await hub.members.fetch({ user: id, force: true }).catch(() => null);
    const name = member?.user?.username ?? id;
    report.writers.push(member ? { id, name, present: true } : { id, present: false });
    if (!member) {
      report.blocking.push(`Le bot qui écrit les journaux (${id}) n'est pas encore sur le serveur de logs.`);
      report.invites.writers.push({ id, link: inviteLink(id, hubId, WRITER_PERMISSIONS.bits) });
      continue;
    }
    members.push(member);
    if (member.permissions.has(PermissionFlagsBits.Administrator)) {
      report.warnings.push(`${name} a Administrateur sur le serveur de logs : retire-le, il n'a besoin que de 4 permissions.`);
    }
    // Plusieurs bots qui écrivent : l'accès passe par le rôle géré de chacun (décision 172).
    if (ids.length > 1 && !managedBotRole(hub, id)) {
      report.blocking.push(`${name} n'a pas de rôle géré sur le serveur de logs (invité sans permissions) : exclus-le puis réinvite-le avec le lien ci-dessous.`);
      report.invites.writers.push({ id, link: inviteLink(id, hubId, WRITER_PERMISSIONS.bits) });
    }
  }

  // Autres bots : ils n'ont rien à faire ici (leurs journaux sont relayés par PRIME).
  // Liste des applications installées (pas besoin de l'intent privilégié des membres).
  const integrations = await hub.fetchIntegrations?.().catch(() => null);
  for (const integration of integrations?.values?.() ?? []) {
    const botId = integration.application?.bot?.id ?? integration.account?.id;
    if (integration.type !== "discord" || !botId || botId === me.id || ids.includes(botId)) continue;
    const member = await hub.members.fetch({ user: botId }).catch(() => null);
    report.extraBots.push({ id: botId, name: integration.name ?? botId, admin: Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator)) });
  }

  const canApply = apply && report.blocking.length === 0;
  if (apply && !canApply) report.warnings.push("Rien n'a été modifié : corrige d'abord les points bloquants.");
  report.sync = await syncLogsHub(hub, ids.length > 1 ? { apply: canApply, writers: members } : { apply: canApply, writer: members[0] ?? null });
  report.warnings.push(...report.sync.warnings);

  if (members.length) {
    if (canApply) await hub.channels.fetch();
    const failing = new Map();
    for (const spec of expectedLogSpecs()) {
      const channel = hub.channels.cache.find((item) => item.name === spec.name && item.isTextBased?.());
      if (!channel) {
        if (!spec.optional) failing.set(spec.name, "absent");
        continue;
      }
      if (members.every((member) => channel.permissionsFor(member)?.has(WRITER_PERMISSIONS.bits))) report.channels.ok += 1;
      else failing.set(spec.name, "permissions");
    }
    report.channels.failing = [...failing].map(([name, reason]) => ({ name, reason }));
    try {
      report.ready = members.length === ids.length && members.every((member) => inspectLogsHub(hub, { botMember: member }).ready);
    } catch { report.ready = false; }
  }
  return report;
}

/** Pur : rapport lisible dans un terminal. */
export function formatInstallerReport(report) {
  const lines = [];
  const list = (items) => (items?.length ? items.join(", ") : "aucun");
  lines.push(report.apply ? "LOGS V2 : application" : "LOGS V2 : aperçu (rien n'est modifié ; relance avec --appliquer)");
  lines.push(`Serveur de logs : ${report.hubId}`);
  for (const item of report.blocking) lines.push(`BLOQUANT : ${item}`);
  if (report.invites.installer) lines.push(`  Inviter l'installateur : ${report.invites.installer}`);
  for (const item of report.invites.writers ?? []) lines.push(`  Inviter le bot qui écrit ${item.id} (4 permissions, pas d'administrateur) : ${item.link}`);
  for (const item of report.writers ?? []) if (item.present) lines.push(`Bot qui écrit les journaux : ${item.name} (${item.id})`);
  if (report.sync) {
    const s = report.sync;
    const verb = report.apply && !report.blocking.length ? "" : " (à faire)";
    lines.push(`Rôles de lecture créés${verb} : ${list(s.rolesCreated)}`);
    lines.push(`Catégories créées${verb} : ${list(s.categoriesCreated)}`);
    lines.push(`Catégories réisolées${verb} : ${list(s.categoriesFixed)}`);
    lines.push(`Salons créés${verb} : ${list(s.channelsCreated)}`);
    lines.push(`Salons replacés${verb} : ${list(s.channelsMoved)}`);
    lines.push(`Salons resynchronisés${verb} : ${list(s.channelsSynced)}`);
    if (s.strays.length) lines.push(`Anciens salons gardés tels quels : ${list(s.strays)}`);
  }
  if (report.writers?.some((item) => item.present)) {
    lines.push(`Salons où ${report.writers.length > 1 ? "chaque bot qui écrit" : "le bot"} peut écrire : ${report.channels.ok}`);
    for (const item of report.channels.failing) lines.push(`  À corriger : ${item.name} (${item.reason === "absent" ? "salon absent" : "permissions insuffisantes"})`);
  }
  for (const bot of report.extraBots) {
    lines.push(`Bot en trop : ${bot.name} (${bot.id})${bot.admin ? " avec Administrateur" : ""}. Il n'écrit pas les journaux : il peut être retiré du serveur de logs.`);
  }
  for (const warning of report.warnings) lines.push(`Attention : ${warning}`);
  if (report.ready === true) lines.push("PRÊT : tous les salons obligatoires sont isolés et accessibles aux bots qui écrivent.");
  else if (report.ready === false) lines.push("PAS ENCORE PRÊT : relance avec --appliquer une fois les points bloquants corrigés.");
  if (report.apply && report.ready) lines.push("Fin : retire Administrateur à l'installateur ou exclus-le du serveur de logs. Donne les rôles « Logs … » aux lecteurs.");
  return lines.join("\n");
}
