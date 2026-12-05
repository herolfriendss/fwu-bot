// LOGS V2 — bot installateur (décision 113). Application Discord séparée, lancée à la main par
// l'OWNER sur le VPS, qui prépare le serveur de logs EXISTANT (jamais un deuxième serveur) :
//   1. analyse les rôles, catégories et salons ;
//   2. aperçu par défaut, application seulement avec --appliquer ;
//   3. crée ce qui manque avec la structure réellement utilisée par les bots (logs-hub.js) ;
//   4. donne l'écriture au seul bot qui publie les journaux (celui qui porte /logs : les autres
//      bots lui relaient leurs journaux, ils n'ont pas besoin d'être sur ce serveur) ;
//   5. vérifie les permissions de ce bot salon par salon et signale tout bot de trop ;
//   6. rend un rapport. Rien n'est jamais supprimé.
// L'installateur a besoin d'Administrateur pendant son passage (les catégories sont fermées à tous
// sauf aux rôles de lecture et au bot qui écrit) ; le rapport rappelle de le retirer ensuite.
import { PermissionFlagsBits } from "discord.js";
import { inspectLogsHub } from "./logs-hub.js";
import { expectedLogSpecs, syncLogsHub } from "./logs-hub-setup.js";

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
 * Renvoie un rapport ; ne lève que pour un serveur introuvable ou des identifiants invalides.
 */
export async function runLogsInstaller({ client, hubId, writerId, apply = false }) {
  if (!SNOWFLAKE.test(String(hubId))) throw new Error("Serveur de logs invalide.");
  if (!SNOWFLAKE.test(String(writerId))) throw new Error("Identifiant du bot qui écrit les journaux invalide (--ecrivain).");
  const report = { hubId, apply, blocking: [], warnings: [], sync: null, writer: null, extraBots: [], channels: { ok: 0, failing: [] }, ready: null, invites: {} };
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

  const writer = await hub.members.fetch({ user: writerId, force: true }).catch(() => null);
  report.writer = writer ? { id: writer.id, name: writer.user?.username ?? writer.id, present: true } : { id: writerId, present: false };
  if (!writer) {
    report.blocking.push("Le bot qui écrit les journaux n'est pas encore sur le serveur de logs.");
    report.invites.writer = inviteLink(writerId, hubId, WRITER_PERMISSIONS.bits);
  } else if (writer.permissions.has(PermissionFlagsBits.Administrator)) {
    report.warnings.push("Le bot qui écrit les journaux a Administrateur sur le serveur de logs : retire-le, il n'a besoin que de 4 permissions.");
  }

  // Autres bots : ils n'ont rien à faire ici (les journaux sont relayés par le bot qui écrit).
  // Liste des applications installées (pas besoin de l'intent privilégié des membres).
  const integrations = await hub.fetchIntegrations?.().catch(() => null);
  for (const integration of integrations?.values?.() ?? []) {
    const botId = integration.application?.bot?.id ?? integration.account?.id;
    if (integration.type !== "discord" || !botId || botId === me.id || botId === writerId) continue;
    const member = await hub.members.fetch({ user: botId }).catch(() => null);
    report.extraBots.push({ id: botId, name: integration.name ?? botId, admin: Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator)) });
  }

  const canApply = apply && report.blocking.length === 0;
  if (apply && !canApply) report.warnings.push("Rien n'a été modifié : corrige d'abord les points bloquants.");
  report.sync = await syncLogsHub(hub, { apply: canApply, writer });
  report.warnings.push(...report.sync.warnings);

  if (writer) {
    if (canApply) await hub.channels.fetch();
    for (const spec of expectedLogSpecs()) {
      const channel = hub.channels.cache.find((item) => item.name === spec.name && item.isTextBased?.());
      if (!channel) {
        if (!spec.optional) report.channels.failing.push({ name: spec.name, reason: "absent" });
        continue;
      }
      const perms = channel.permissionsFor(writer);
      if (perms?.has(WRITER_PERMISSIONS.bits)) report.channels.ok += 1;
      else report.channels.failing.push({ name: spec.name, reason: "permissions" });
    }
    try { report.ready = inspectLogsHub(hub, { botMember: writer }).ready; } catch { report.ready = false; }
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
  if (report.invites.writer) lines.push(`  Inviter le bot qui écrit (4 permissions, pas d'administrateur) : ${report.invites.writer}`);
  if (report.writer?.present) lines.push(`Bot qui écrit les journaux : ${report.writer.name} (${report.writer.id})`);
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
  if (report.writer?.present) {
    lines.push(`Salons où le bot peut écrire : ${report.channels.ok}`);
    for (const item of report.channels.failing) lines.push(`  À corriger : ${item.name} (${item.reason === "absent" ? "salon absent" : "permissions insuffisantes"})`);
  }
  for (const bot of report.extraBots) {
    lines.push(`Bot en trop : ${bot.name} (${bot.id})${bot.admin ? " avec Administrateur" : ""}. Les journaux lui sont relayés : il peut être retiré du serveur de logs.`);
  }
  for (const warning of report.warnings) lines.push(`Attention : ${warning}`);
  if (report.ready === true) lines.push("PRÊT : tous les salons obligatoires sont isolés et accessibles au bot qui écrit.");
  else if (report.ready === false) lines.push("PAS ENCORE PRÊT : relance avec --appliquer une fois les points bloquants corrigés.");
  if (report.apply && report.ready) lines.push("Fin : retire Administrateur à l'installateur ou exclus-le du serveur de logs. Donne les rôles « Logs … » aux lecteurs.");
  return lines.join("\n");
}
