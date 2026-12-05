// FWU CORE — /agents : départements, missions et rapports de l'entreprise virtuelle.
// Réservé à l'OWNER et au rôle SYS+ (core-permissions). Les agents sont en lecture seule :
// une mission produit un rapport, jamais une action sur le serveur.
import { EmbedBuilder } from "discord.js";
import { decide } from "../core-permissions.js";
import { AGENT_CAPABILITIES, DEPARTMENTS, PROJECTS, cancelAgentMission, createAgentMission, getAgentMission, listAgentMissions, runAgentMission } from "../core-agents.js";
import { parsePndOwnerId } from "../pnd-owner-policy.js";
import { buildListingDraft, formatDirectories, formatListing, getListing, saveListingDraft, validateListing } from "../growth-scout.js";

const STATUS = Object.freeze({ pending: "en attente", running: "en cours", done: "terminée", partial: "partielle", failed: "échouée", cancelled: "annulée" });

export function reportEmbed(mission) {
  const report = mission.report;
  const embed = new EmbedBuilder()
    .setTitle(`Mission n°${mission.number} — ${PROJECTS[mission.project]?.label ?? mission.project} (${STATUS[mission.status] ?? mission.status})`)
    .setDescription(`Objectif : ${mission.objective}`.slice(0, 500));
  if (report) {
    embed.addFields(
      { name: "Constats", value: (report.findings.join("\n") || "Aucune donnée disponible.").slice(0, 1024) },
      { name: "Recommandations (aucune action automatique)", value: report.recommendations.map((r) => `• ${r}`).join("\n").slice(0, 1024) },
      { name: "Contrôle des livrables", value: `${report.controls.accepted}/${report.controls.total} acceptés${report.controls.unavailable.length ? ` · sources indisponibles : ${report.controls.unavailable.join(", ")}` : ""}${report.controls.rejected.length ? `\nRefusés : ${report.controls.rejected.join(" ; ")}` : ""}`.slice(0, 1024) },
      { name: "Départements", value: report.departments.join(", ").slice(0, 1024) },
    );
  }
  return embed.setFooter({ text: "Agents en lecture seule" });
}

function departmentsEmbed() {
  const lines = Object.entries(DEPARTMENTS).map(([key, d]) => `**${d.label}** — ${d.agent} : ${d.mission}\nCapacités : ${AGENT_CAPABILITIES[key].map((c) => `\`${c}\``).join(", ")}`);
  const projects = Object.values(PROJECTS).map((p) => `**${p.label}** → ${p.departments.map((d) => DEPARTMENTS[d].label).join(", ")}`);
  return new EmbedBuilder().setTitle("Entreprise virtuelle — départements").setDescription(lines.join("\n\n").slice(0, 3500))
    .addFields({ name: "Projets", value: projects.join("\n").slice(0, 1024) });
}

export async function handleAgentsInteraction(interaction, settings, { db, env = process.env, now = () => Date.now() } = {}) {
  if (!interaction.isChatInputCommand?.() || interaction.commandName !== "agents") return false;
  if (!interaction.guildId) {
    await interaction.reply({ content: "Commande réservée aux serveurs.", ephemeral: true });
    return true;
  }
  const sub = interaction.options.getSubcommand();
  const actor = { id: interaction.user.id, roleIds: [...(interaction.member?.roles?.cache?.keys?.() ?? interaction.member?.roles ?? [])] };
  // GROWTH SCOUT : validation de la fiche réservée à l'OWNER configuré (jamais SYS+, ADMIN+ ni propriétaire du serveur).
  if (sub === "fiche-valider") {
    const owner = parsePndOwnerId(env.PND_OWNER_DISCORD_ID);
    if (!owner || interaction.user.id !== owner) {
      await interaction.reply({ content: "⛔ Seul l'OWNER peut valider la fiche d'annuaire.", ephemeral: true, allowedMentions: { parse: [] } });
      return true;
    }
    const ok = validateListing(interaction.guildId, interaction.user.id, { ...(db ? { db } : {}), now: now() });
    const listing = getListing(interaction.guildId, db ? { db } : {});
    await interaction.reply({ content: ok ? formatListing(listing) : (listing ? "ℹ️ Cette fiche est déjà validée." : formatListing(null)), ephemeral: true, allowedMentions: { parse: [] } });
    return true;
  }
  const action = sub === "mission" || sub === "annuler" || sub === "fiche" ? "agents.mission.create" : "agents.mission.view";
  const decision = decide(action, actor, { settings, env });
  if (!decision.allowed) {
    await interaction.reply({ content: `⛔ ${decision.reason ?? "Réservé à l'OWNER et au rôle SYS+."}`, ephemeral: true, allowedMentions: { parse: [] } });
    return true;
  }
  const options = db ? { db, env } : { env };
  if (sub === "fiche") {
    const o = interaction.options;
    const listingOptions = db ? { db } : {};
    const wantsNew = o.getString("presentation", false) !== null || o.getString("points", false) !== null || o.getString("etiquettes", false) !== null;
    if (!wantsNew) {
      await interaction.reply({ content: formatListing(getListing(interaction.guildId, listingOptions)), ephemeral: true, allowedMentions: { parse: [] } });
      return true;
    }
    let content;
    try {
      const draft = buildListingDraft({
        guildName: interaction.guild?.name ?? "",
        memberCount: Number.isFinite(interaction.guild?.memberCount) ? interaction.guild.memberCount : null,
        pitch: o.getString("presentation", false) ?? "",
        highlights: String(o.getString("points", false) ?? "").split(/[,\s]+/).filter(Boolean),
        tags: o.getString("etiquettes", false) ?? "",
      });
      content = formatListing(saveListingDraft(interaction.guildId, interaction.user.id, draft, { ...listingOptions, now: now() }));
    } catch (error) {
      content = `❌ ${String(error?.message ?? "Fiche impossible.").slice(0, 300)}`;
    }
    await interaction.reply({ content, ephemeral: true, allowedMentions: { parse: [] } });
    return true;
  }
  if (sub === "annuaires") {
    await interaction.reply({ content: formatDirectories(getListing(interaction.guildId, db ? { db } : {})), ephemeral: true, allowedMentions: { parse: [] } });
    return true;
  }
  if (sub === "departements") {
    await interaction.reply({ embeds: [departmentsEmbed()], ephemeral: true });
    return true;
  }
  if (sub === "missions") {
    const rows = listAgentMissions(interaction.guildId, options);
    const text = rows.length ? rows.map((m) => `n°${m.number} · ${PROJECTS[m.project]?.label ?? m.project} · ${STATUS[m.status] ?? m.status} — ${m.objective.slice(0, 80)}`).join("\n") : "Aucune mission pour ce serveur.";
    await interaction.reply({ content: text.slice(0, 1900), ephemeral: true, allowedMentions: { parse: [] } });
    return true;
  }
  if (sub === "rapport") {
    const mission = getAgentMission(interaction.guildId, interaction.options.getInteger("numero", true), options);
    await interaction.reply(mission ? { embeds: [reportEmbed(mission)], ephemeral: true } : { content: "Mission introuvable sur ce serveur.", ephemeral: true });
    return true;
  }
  if (sub === "annuler") {
    const ok = cancelAgentMission(interaction.guildId, interaction.options.getInteger("numero", true), interaction.user.id, { ...options, now: now() });
    await interaction.reply({ content: ok ? "Mission annulée." : "Mission introuvable ou déjà terminée.", ephemeral: true });
    return true;
  }
  if (sub === "mission") {
    await interaction.deferReply({ ephemeral: true });
    try {
      const created = createAgentMission({ guildId: interaction.guildId, actorId: interaction.user.id, project: interaction.options.getString("projet", true), objective: interaction.options.getString("objectif", true) }, { ...options, now: now() });
      const mission = runAgentMission(interaction.guildId, created.number, { ...options, now: now() });
      await interaction.editReply({ embeds: [reportEmbed(mission)] });
    } catch (error) {
      await interaction.editReply({ content: `❌ ${String(error?.message ?? "Mission impossible.").slice(0, 300)}` });
    }
    return true;
  }
  return false;
}
