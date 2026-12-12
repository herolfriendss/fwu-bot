// Routeur des interactions Discord (slash, boutons, menus, fenêtres) : écouteur interactionCreate.
// Extrait de bot/index.js sans changement de comportement (mission 04, B-12) par extraction outillée :
// les noms importés par index.js sont importés ici, les autres sont lus à l'usage via ctx (getters).
import { familyInteractionFacade } from "../command-families.js";
import { handleAutomationInteraction } from "../automation.js";
import { handleBlacklistInteraction } from "../blacklist.js";
import { handleBanwordInteraction } from "../banword.js";
import { handleBlrInteraction } from "../blr-commands.js";
import { BOT_PROFILES, discordBotLabel, slashCommandOwner } from "../bot-runtime.js";
import { handleCasinoInteraction } from "../casino/commands.js";
import { handleCommandPanelInteraction, openCommandPanel, openPanelAt } from "../command-panel.js";
import { contextMenuByName, contextMenuValue } from "../context-menus.js";
import { handleDmAllInteraction } from "../dmall.js";
import { handleUndogAllInteraction } from "../dog-commands.js";
import { grantPnd, handleEconomyInteraction } from "../economy.js";
import { EMBED_COMMANDS, handleEmbedInteraction } from "../embeds.js";
import { handleAgentsInteraction } from "../features/agents-commands.js";
import { handleAnimationInteraction } from "../features/animation-commands.js";
import { handleAuthorityInteraction } from "../features/authority-commands.js";
import { handleBlindtestInteraction, isBlindTestRunning } from "../features/blindtest.js";
import { handleBountyInteraction } from "../features/bounty.js";
import { handleClanInteraction } from "../features/clans-commands.js";
import { handleCommunityInteraction } from "../features/community.js";
import { handleConfessionInteraction } from "../features/confessions-commands.js";
import { handleCountdownInteraction } from "../features/event-countdown.js";
import { handleFamilyInteraction } from "../features/family.js";
import { handleFiscInteraction } from "../features/fisc.js";
import { handleInvoiceInteraction } from "../features/fisc-invoices.js";
import { handleBankruptcyInteraction } from "../features/fisc-bankruptcy.js";
import { handleFwuPlusInteraction } from "../features/fwu-plus.js";
import { handleHeistInteraction } from "../features/heist.js";
import { handleHelpComponent } from "../features/help-panel.js";
import { handleInvestPlusInteraction } from "../features/investplus-commands.js";
import { handleInviteRewardsInteraction } from "../features/invite-rewards.js";
import { handleMemberOfMonthInteraction } from "../features/member-of-month.js";
import { handleOverviewInteraction } from "../features/overview.js";
import { handlePerkInteraction } from "../features/perks-commands.js";
import { parsePersonalHelpButton, personalHelpPayload } from "../features/personal-help.js";
import { handleDropButton, handleDropInteraction } from "../features/pnd-drop.js";
import { handleQuestInteraction } from "../features/quests-commands.js";
import { handleSelfUpdateInteraction } from "../features/self-update.js";
import { handleSeniorityInteraction } from "../features/seniority.js";
import { handleSmashInteraction } from "../features/smash.js";
import { handleSnipeInteraction } from "../features/snipe.js";
import { handleStatChannelsInteraction } from "../features/stat-channels.js";
import { handleSuckmeInteraction } from "../features/suckme.js";
import { handleWaitingButton, handleWaitingInteraction } from "../features/support-waiting.js";
import { handleTicketRatingButton } from "../features/ticket-rating.js";
import { handleToolsInteraction } from "../features/tools-commands.js";
import { announceTournaments, handleTournamentInteraction } from "../features/tournament.js";
import { handleTtsInteraction } from "../features/tts.js";
import { handleUserCardInteraction } from "../features/user-card.js";
import { handleVersusInteraction } from "../features/versus.js";
import { handleVoicePlusInteraction } from "../features/voice-plus.js";
import { handleWelcomeConfigInteraction } from "../features/welcome-config.js";
import { handleGamesInteraction } from "../games.js";
import { handleEventInteraction } from "../features/events.js";
import { handleTeamInteraction } from "../features/event-teams.js";
import { handleAltInteraction } from "../guard/alt-detect.js";
import { handleChannelAuditButton } from "../guard/channel-audit.js";
import { handleGuardInteraction } from "../guard/commands.js";
import { handleMediaOnlyInteraction } from "../guard/media-only.js";
import { handleNightInteraction } from "../guard/night-mode.js";
import { handleRaidInteraction } from "../guard/raid-commands.js";
import { handleTrapPardon, isGuardAdmin } from "../guard/raid-protection.js";
import { handleReportInteraction } from "../guard/report-message.js";
import { handleShieldInteraction } from "../guard/shield-commands.js";
import { handleGuildGuardInteraction } from "../guild-guard-commands.js";
import { guildAllowed } from "../guild-guard.js";
import { HELP_ASK_PREFIX, handleHelpAskInteraction, handleHelpAssistantInteraction } from "../help-assistant.js";
import { checkInteractionHierarchy } from "../hierarchy-guard.js";
import { interactionTargetId, logSecurityEvent } from "../security-event-log.js";
import { gateInteraction, refuseGatedInteraction } from "../interaction-gate.js";
import { reportInteractionFailure } from "../interaction-reply.js";
import { armSlowCommandWatchdog } from "../interaction-watchdog.js";
import { handleLiveInteraction } from "../live-commands.js";
import { handleLogsInteraction } from "../logs-commands.js";
import { isLogsHub } from "../logs-hub.js";
import { handleModerationInteraction } from "../moderation.js";
import { routeMonobotInteraction } from "../monobot-runtime.js";
import { handleMusicExtrasInteraction, handleMusicInteraction, handleMusicPick } from "../music/music.js";
import { runAsActor } from "../owner-shield.js";
import { handleGuideInteraction } from "../permission-guide.js";
import { handlePndIntelligenceInteraction, handlePndIntelligenceMessage } from "../pnd-intelligence.js";
import { handleKnowledgeInteraction } from "../pnd-knowledge.js";
import { getPndPrivilegedIds, parsePndOwnerId } from "../pnd-owner-policy.js";
import { handlePresenceInteraction } from "../presence.js";
import { handleDossierButton } from "../reply-layer.js";
import { handleResumeInteraction } from "../resume.js";
import { handleRoleInteraction } from "../role-commands.js";
import { handleServerTagInteraction } from "../server-tag-role.js";
import { logCommandUsage } from "../shared/audit.js";
import { usageEntry } from "../shared/usage-stats.js";
import { globalMaintenanceState, parseGlobalMaintenanceButton, runToolCommand, stabilityRefusal } from "../stability.js";
import { freezeRefusal } from "../staff-freeze-gate.js";
import { STAFF_COMMANDS, handleStaffModerationInteraction } from "../staff-moderation.js";
import { unwrapSyntheticGroup } from "../synthetic-group.js";
import { handlePackInteraction } from "../systems/entitlements/commands.js";
import { handleGardeInteraction } from "../systems/garde/commands.js";
import { handleLocknameInteraction } from "../systems/lockname/commands.js";
import { handleMalusInteraction } from "../systems/malus/commands.js";
import { handleMarketInteraction } from "../systems/marketplace/commands.js";
import { handlePanelSetupInteraction } from "../systems/setup/panel-setup.js";
import { capabilityRefusal } from "../systems/sysplus/capabilities.js";
import { handleCharterInteraction } from "../systems/sysplus/charter.js";
import { handleSysPlusInteraction } from "../systems/sysplus/commands.js";
import { handleCustomRolesInteraction } from "../systems/sysplus/custom-roles.js";
import { handleDoubleValidationButton } from "../systems/sysplus/double-validation.js";
import { handlePersonalRolePanel, publishPanel as publishPersonalRolePanel } from "../systems/sysplus/personal-role-panel.js";
import { handleStaffLogInteraction } from "../systems/sysplus/staff-log.js";
import { handleStaffRoutineInteraction } from "../systems/sysplus/staff-routine.js";
import { handleTrialConfirm } from "../systems/sysplus/temporary.js";
import { handleWhitelistInteraction } from "../systems/sysplus/whitelist-commands.js";
import { handleWaoufInteraction } from "../systems/waouf/commands.js";
import { handleTicketsInteraction } from "../tickets.js";
import { handleTipeuInteraction } from "../tipeu.js";
import { handleV4SlashInteraction, runPrefixFromSlash } from "../v4-commands.js";
import { handleVoiceInteraction } from "../voice-commands.js";
import { handleMassButton, handleMassInteraction } from "../voice-mass.js";
import { handleAccessAllInteraction } from "../voice-move.js";
import { handleVoiceV2Interaction } from "../voice-v2.js";
import { handleWebhookInteraction } from "../webhooks.js";
import { handleWetInteraction } from "../wet.js";

/** ctx : accès différés à l'état de bot/index.js (27 noms). */
export function registerInteractionRouter(client, ctx) {
client.on("interactionCreate", (rawInteraction) => {
  // Monobot : chemin enregistré → forme historique, avant tout autre traitement.
  let interaction = rawInteraction;
  let monobotRefusal = null;
  if (ctx.MONOBOT && (rawInteraction.isChatInputCommand?.() || rawInteraction.isAutocomplete?.())) {
    ({ interaction, refusal: monobotRefusal } = routeMonobotInteraction(rawInteraction, ctx.MONOBOT_DEPS));
  }
  // Familles (décision 157) : `/dog all` est présenté aux handlers comme `dogall` (mêmes contrôles).
  if (!ctx.MONOBOT) interaction = familyInteractionFacade(interaction);
  unwrapSyntheticGroup(interaction);
  // Désarmé par settle() à la fin du traitement : jamais de deferReply après un refus ou une sortie anticipée.
  const watchdog = armSlowCommandWatchdog(interaction);
  ctx.slashifyInteractionReplies(interaction);
  runAsActor(interaction.user?.id, async () => {
    if (monobotRefusal) {
      ctx.record("monobot_route_refused");
      if (interaction.isAutocomplete?.()) await interaction.respond([]).catch(() => {});
      else await interaction.reply({ content: monobotRefusal, ephemeral: true }).catch(() => {});
      return;
    }
    // Serveur non autorisé ou serveur de logs : refus privé explicite (plus de sortie silencieuse).
    const logsOwner = slashCommandOwner("logs");
    const gate = gateInteraction(interaction, {
      allowedGuild: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS),
      isLogsHub,
      carriesLogsCommand: ctx.MONOBOT || logsOwner === ctx.RUNTIME.profile || ctx.HOSTED.has(logsOwner),
    });
    if (!gate.pass) {
      ctx.record(gate.reason);
      await refuseGatedInteraction(interaction, gate.message);
      return;
    }
    // Boutons de maintenance globale : visibles uniquement dans la session éphémère de l'OWNER.
    if (interaction.isButton?.() && String(interaction.customId).startsWith("stability:global:")) {
      const action = parseGlobalMaintenanceButton(interaction.customId, interaction.user?.id, process.env);
      const ownerId = parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID);
      if (!action || !ownerId) {
        await interaction.reply({ content: "⛔ Seul l'OWNER configuré peut piloter la maintenance globale.", ephemeral: true, allowedMentions: { parse: [] } }).catch(() => {});
        return;
      }
      const wasActive = Boolean(globalMaintenanceState());
      if ((action === "on" && wasActive) || (action === "off" && !wasActive)) {
        const current = runToolCommand({ member: interaction.member, sub: "etat", profile: ctx.RUNTIME.profile });
        await interaction.update({ content: current, components: [ctx.globalMaintenanceActionRow(ownerId, wasActive)], allowedMentions: { parse: [] } }).catch(() => {});
        return;
      }
      const sub = action === "on" ? "maintenance-global-on" : "maintenance-global-off";
      const actionResult = runToolCommand({ member: interaction.member, sub, reason: "Maintenance globale", profile: ctx.RUNTIME.profile });
      const succeeded = action === "on"
        ? actionResult.startsWith("🛠️ Maintenance globale activée")
        : actionResult.startsWith("✅ Maintenance globale terminée");
      if (!succeeded) {
        await interaction.update({ content: actionResult, components: [ctx.globalMaintenanceActionRow(ownerId, wasActive)], allowedMentions: { parse: [] } }).catch(() => {});
        return;
      }
      const active = Boolean(globalMaintenanceState());
      const changed = action === "on" ? active : !active;
      let announcementError = false;
      // Accusé immédiat : l'annonce publique peut dépasser les 3 s accordées par Discord (limite de débit).
      const deferred = await interaction.deferUpdate().then(() => true).catch(() => false);
      if (changed) {
        const channel = interaction.channel;
        const announcement = action === "on"
          ? "🛠️ **Maintenance globale activée.** Les commandes sont temporairement suspendues sur tous les bots."
          : "✅ **La maintenance globale est terminée.** Les commandes sont de nouveau disponibles.";
        if (channel?.isTextBased?.() && typeof channel.send === "function") {
          await channel.send({ content: announcement, allowedMentions: { parse: [] } }).catch(() => { announcementError = true; });
        } else announcementError = true;
      }
      const status = runToolCommand({ member: interaction.member, sub: "etat", profile: ctx.RUNTIME.profile });
      const reply = announcementError ? `${status}\n⚠️ L'annonce publique n'a pas pu être envoyée dans ce salon.` : status;
      const panel = { content: reply, components: [ctx.globalMaintenanceActionRow(ownerId, active)], allowedMentions: { parse: [] } };
      await (deferred ? interaction.editReply(panel) : interaction.update(panel)).catch(() => {});
      return;
    }
    // Note de ticket (bouton reçu en MP, sans serveur).
    if (await handleTicketRatingButton(interaction).catch(() => true)) return;
    // Menu du bot (/menu) : navigation privée liée à l'auteur ; l'action choisie repasse
    // par ce même chemin (gel, maintenance, hiérarchie, permissions, handlers).
    if (interaction.isChatInputCommand?.() && interaction.commandName === "menu") {
      await openCommandPanel(interaction, ctx.commandPanelContext(interaction)).catch(() => ctx.record("menu_error"));
      ctx.auditSlashUsage(interaction, "Menu");
      return;
    }
    if (interaction.isUserContextMenuCommand?.() || interaction.isMessageContextMenuCommand?.()) {
      const menu = contextMenuByName(interaction.commandName, interaction.isUserContextMenuCommand() ? 2 : 3, ctx.RUNTIME.profile, ctx.hostedList());
      if (menu) {
        await openPanelAt(interaction, ctx.commandPanelContext(interaction), { command: menu.command, group: menu.group ?? null, sub: menu.sub ?? null, preset: { [menu.option]: contextMenuValue(menu, interaction) } })
          .catch(() => ctx.record("menu_error"));
        ctx.auditSlashUsage(interaction, "Menu clic droit");
        return;
      }
    }
    if (String(interaction.customId ?? "").startsWith("cp:")) {
      await handleCommandPanelInteraction(interaction, {
        dispatch: (fake) => { client.emit("interactionCreate", fake); },
        canRun: (definition, member) => ctx.panelCanSee(definition, member, interaction.user?.id),
      }).catch(() => ctx.record("menu_error"));
      return;
    }
    // A slash command is handled only by the bot that owns its domain. Buttons
    // and menus always come back to the bot that posted them: no filter needed.
    // Gel d'urgence du staff : commandes du staff refusées (sauf owner), sur les 5 bots.
    // V2 : mode maintenance du bot et commandes coupées par le staff (l'OWNER passe toujours).
    if (interaction.isChatInputCommand?.() && interaction.commandName !== "stabilite") {
      const stop = stabilityRefusal({ profile: ctx.RUNTIME.profile, command: interaction.commandName, userId: interaction.user?.id });
      if (stop) { await interaction.reply({ content: stop, ephemeral: true, allowedMentions: { parse: [] } }).catch(() => {}); return; }
    }
    if (interaction.isChatInputCommand?.() && interaction.commandName === "stabilite") {
      const o = interaction.options;
      const sub = o.getSubcommand();
      const reason = o.getString("raison", false);
      const content = runToolCommand({ member: interaction.member, sub, command: o.getString("commande", false), reason, profile: o.getString("bot", false) ?? ctx.RUNTIME.profile });
      let announcementError = false;
      if (sub === "maintenance-global-on" || sub === "maintenance-global-off") {
        const channel = o.getChannel("salon", false) ?? interaction.channel;
        const started = sub === "maintenance-global-on" && content.startsWith("🛠️ Maintenance globale activée");
        const ended = sub === "maintenance-global-off" && content.startsWith("✅ Maintenance globale terminée");
        if ((started || ended) && channel?.isTextBased?.() && typeof channel.send === "function") {
          const announcement = started
            ? `🛠️ **Le serveur passe en maintenance globale.** Les commandes sont temporairement suspendues sur tous les bots.${reason ? `\nMotif : ${reason}` : ""}`
            : "✅ **La maintenance globale est terminée.** Les commandes sont de nouveau disponibles.";
          await channel.send({ content: announcement, allowedMentions: { parse: [] } }).catch(() => { announcementError = true; });
        } else if (started || ended) announcementError = true;
      }
      const reply = announcementError ? `${content}\n⚠️ L'annonce publique n'a pas pu être envoyée dans le salon choisi.` : content;
      const ownerId = parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID);
      const controls = sub === "etat" && ownerId && interaction.user?.id === ownerId
        ? [ctx.globalMaintenanceActionRow(ownerId, Boolean(globalMaintenanceState()))]
        : [];
      await interaction.reply({ content: reply, components: controls, ephemeral: true, allowedMentions: { parse: [] } }).catch(() => {});
      return;
    }
    if (interaction.isChatInputCommand?.() && interaction.guildId) {
      const definition = ctx.SLASH_COMMANDS.find((c) => c.name === interaction.commandName);
      const refusal = await freezeRefusal({ guildId: interaction.guildId, member: interaction.member, commandName: interaction.commandName, category: definition?.category ?? "", settings: ctx.settings });
      if (refusal) { await interaction.reply({ content: refusal, ephemeral: true }).catch(() => {}); return; }
      // Capacités SYS+ retirées par l'OWNER (décision 131).
      const capabilityStop = capabilityRefusal({ guildId: interaction.guildId, member: interaction.member, commandName: interaction.commandName, ownerId: parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID) });
      if (capabilityStop) { await interaction.reply({ content: capabilityStop, ephemeral: true }).catch(() => {}); return; }
    }
    if (interaction.isChatInputCommand?.() || interaction.isAutocomplete?.()) {
      const owner = slashCommandOwner(interaction.commandName);
      if (owner && owner !== ctx.RUNTIME.profile && !ctx.HOSTED.has(owner) && !ctx.MONOBOT) {
        if (interaction.isChatInputCommand()) {
          await interaction.reply({ content: `Cette commande est désormais gérée par **${discordBotLabel(owner)}**.`, ephemeral: true }).catch(() => {});
        }
        return;
      }
    }
    // Statistiques d'usage : chaque commande lancée, sans contenu (décision 76).
    if (interaction.isChatInputCommand?.() && interaction.guildId) void logCommandUsage(usageEntry(interaction, ctx.RUNTIME.profile));
    // Autocomplete (sanction types, embeds) answers before the hierarchy check: no target is acted upon.
    if (interaction.isAutocomplete?.()) {
      if (STAFF_COMMANDS.has(interaction.commandName)) await handleStaffModerationInteraction(interaction, ctx.settings[interaction.guildId], { bot: ctx.RUNTIME.profile });
      else if (EMBED_COMMANDS.has(interaction.commandName)) await handleEmbedInteraction(interaction, ctx.settings[interaction.guildId], { bot: ctx.RUNTIME.profile, audit: ctx.auditLog });
      return;
    }
    // Hierarchy: a member can only be targeted by someone ranked above them (OWNER: full access).
    const hierarchyRefusal = await checkInteractionHierarchy(interaction).catch(() => "⛔ Hiérarchie des rôles illisible : action refusée par sécurité.");
    if (hierarchyRefusal) {
      ctx.record("hierarchy_refused");
      void logSecurityEvent(interaction.guild, ctx.settings?.[interaction.guildId] ?? null, {
        category: "security",
        action: "hierarchy_refused",
        severity: "warning",
        actorId: interaction.user?.id,
        targetId: interactionTargetId(interaction),
        title: "Hiérarchie : action refusée",
        details: "La commande a été refusée avant toute action : la cible est protégée par la hiérarchie, ou la hiérarchie n'a pas pu être lue.",
        bot: ctx.RUNTIME.profile,
      });
      await interaction.reply({ content: hierarchyRefusal, ephemeral: true, allowedMentions: { parse: [] } }).catch(() => {});
      return;
    }
    // Centre d'aide : « Poser une question » (bouton du panneau public puis modale).
    if (String(interaction.customId ?? "").startsWith(HELP_ASK_PREFIX)
      && await handleHelpAskInteraction(interaction, { apiUrl: ctx.API, secret: ctx.BOT_SYNC_CREDENTIAL, ...ctx.buildAiHelpContext(interaction.guildId) })) return;
    if ((interaction.isButton?.() || interaction.isStringSelectMenu?.()) && await handleHelpComponent(interaction, ctx.helpContextFor(interaction))) return;
    const helpPage = interaction.isButton?.() ? parsePersonalHelpButton(interaction.customId) : null;
    if (helpPage) {
      if (helpPage.userId !== interaction.user.id) {
        await interaction.reply({ content: "Cette aide appartient à un autre membre : tape `=help` ou `/aide` pour la tienne.", ephemeral: true }).catch(() => {});
        return;
      }
      // Droits relus à chaque page.
      const pages = await ctx.personalHelpFor(interaction).catch(() => null);
      if (pages) await interaction.update(personalHelpPayload(pages, helpPage.page, interaction.user.id)).catch(() => {});
      else await interaction.reply({ content: "Aide indisponible pour le moment.", ephemeral: true }).catch(() => {});
      return;
    }
    if (await handleReportInteraction(interaction, { client, logReport: ctx.reportToStaff }).catch(() => { ctx.record("report_error"); return true; })) { ctx.record("report"); return; }
    if (await handleDossierButton(interaction, { settings: ctx.settings[interaction.guildId] })) return;
    if (await handleLogsInteraction(interaction, ctx.settings[interaction.guildId])) { ctx.auditSlashUsage(interaction, "Journaux"); return; }
    if (await handleBlrInteraction(interaction, ctx.settings[interaction.guildId])) { ctx.auditSlashUsage(interaction, "BLR"); return; }
    if (await handleTipeuInteraction(interaction, ctx.settings[interaction.guildId])) { ctx.auditSlashUsage(interaction, "TIPEU"); return; }
    if (await handleServerTagInteraction(interaction, ctx.settings[interaction.guildId])) { ctx.auditSlashUsage(interaction, "Tag du serveur"); return; }
    if (await handleGuideInteraction(interaction, ctx.settings[interaction.guildId])) { ctx.auditSlashUsage(interaction, "Guide"); return; }
    if (await handlePresenceInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Statut"); return; }
    if (await handleSmashInteraction(interaction, ctx.settings[interaction.guildId])) { ctx.auditSlashUsage(interaction, "Smash or pass"); return; }
    if (await handleFamilyInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Famille"); return; }
    if (await handleTrapPardon(interaction, { client, getSettings: (guildId) => ctx.settings[guildId] })) return;
    if (await handleRaidInteraction(interaction, ctx.settings[interaction.guildId])) { ctx.auditSlashUsage(interaction, "Anti-raid"); return; }
    if (await handleChannelAuditButton(interaction, { isAdmin: (member) => isGuardAdmin(member), audit: async (guild, title, description) => ctx.auditLog(guild, ctx.settings[guild.id], title, description) })) return;
    if (await handleMassButton(interaction, { settings: ctx.settings[interaction.guildId] })) return;
    if (await handleMassInteraction(interaction, ctx.settings[interaction.guildId])) { ctx.auditSlashUsage(interaction, "Vocal de masse"); return; }
    if (await handleAccessAllInteraction(interaction, ctx.settings[interaction.guildId], { bot: ctx.RUNTIME.profile, audit: (title, description) => ctx.auditLog(interaction.guild, ctx.settings[interaction.guildId], title, description) })) { ctx.auditSlashUsage(interaction, "Vocal"); return; }
    if (await handleToolsInteraction(interaction, { client, guildAllowed: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id) })) { ctx.auditSlashUsage(interaction, "Outils staff"); return; }
    if (await handleResumeInteraction(interaction, ctx.settings[interaction.guildId])) { ctx.auditSlashUsage(interaction, "RESUME"); return; }
    if (await handleDmAllInteraction(interaction, ctx.settings[interaction.guildId])) return;
    if (await handleUndogAllInteraction(interaction, ctx.settings[interaction.guildId])) return;
    if (await handleWetInteraction(interaction, ctx.settings[interaction.guildId], [...client.guilds.cache.values()].filter((guild) => guildAllowed(guild.id, ctx.ALLOWED_GUILDS) && !isLogsHub(guild.id)))) { ctx.auditSlashUsage(interaction, "WET"); return; }
    if (await handleBlacklistInteraction(interaction, ctx.settings[interaction.guildId])) return;
    if (await handleBanwordInteraction(interaction, ctx.settings[interaction.guildId])) return;
    if (await handleWelcomeConfigInteraction(interaction, ctx.settings[interaction.guildId])) { ctx.auditSlashUsage(interaction, "Accueil"); return; }
    if (await handleAltInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Doubles comptes"); return; }
    if (await handleGuardInteraction(interaction, ctx.settings[interaction.guildId], { report: ctx.guardReport })) { ctx.auditSlashUsage(interaction, "GUARD"); return; }
    if (await handleCommunityInteraction(interaction, ctx.settings[interaction.guildId])) { ctx.auditSlashUsage(interaction, "Communauté"); return; }
    if (await handleFiscInteraction(interaction)) { ctx.auditSlashUsage(interaction, "LE FISC"); return; }
    if (await handleInvoiceInteraction(interaction)) { ctx.auditSlashUsage(interaction, "LE FISC"); return; }
    if (await handleBankruptcyInteraction(interaction)) { ctx.auditSlashUsage(interaction, "LE FISC"); return; }
    if (await handleHeistInteraction(interaction)) { ctx.auditSlashUsage(interaction, "LE FISC"); return; }
    if (await handleBlindtestInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Blind test"); return; }
    if (await handleTtsInteraction(interaction, { busy: isBlindTestRunning })) { ctx.auditSlashUsage(interaction, "Lecture vocale"); return; }
    if (await handleStatChannelsInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Salons compteurs"); return; }
    if (await handleStaffLogInteraction(interaction, { getSettings: (id) => ctx.settings[id] }).catch(() => { ctx.record("staff_log_error"); return true; })) return;
    if (await handleDoubleValidationButton(interaction, { client, roleIdOf: (id) => ctx.settings[id]?.sysPlus?.roleId ?? null }).catch(() => { ctx.record("sysplus_temporary_error"); return true; })) return;
    if (await handleTrialConfirm(interaction, { client }).catch(() => { ctx.record("sysplus_temporary_error"); return true; })) return;
    if (await handleCharterInteraction(interaction, { getSettings: (id) => ctx.settings[id] }).catch(() => { ctx.record("charter_error"); return true; })) return;
    if (await handleStaffRoutineInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Rapport du staff"); return; }
    if (await handleWaitingButton(interaction)) return;
    if (await handleWaitingInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Salle d'attente"); return; }
    if (await handleCountdownInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Compte à rebours"); return; }
    if (await handleSeniorityInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Ancienneté"); return; }
    if (await handleDropButton(interaction)) return;
    if (await handleDropInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Largage PND"); return; }
    if (await handleMemberOfMonthInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Membre du mois"); return; }
    if (await handleSnipeInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Snipe"); return; }
    if (await handleInviteRewardsInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Invitations"); return; }
    if (await handleBountyInteraction(interaction)) { ctx.auditSlashUsage(interaction, "LE FISC"); return; }
    if (await handleMediaOnlyInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Salons médias"); return; }
    if (await handleNightInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Mode nuit"); return; }
    if (await handleVersusInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Jeux entre membres"); void announceTournaments(client).catch(() => ctx.record("versus_error")); return; }
    if (await handleTournamentInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Tournois"); return; }
    if (await handleSelfUpdateInteraction(interaction)) { ctx.auditSlashUsage(interaction, "SUCK ME"); return; }
    if (await handleAuthorityInteraction(interaction)) { ctx.auditSlashUsage(interaction, "AUTHORITY"); return; }
    if (await handleAgentsInteraction(interaction, ctx.settings[interaction.guildId])) { ctx.auditSlashUsage(interaction, "Agents"); return; }
    if (await handleUserCardInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Fiche membre"); return; }
    if (await handleSuckmeInteraction(interaction, ctx.settings[interaction.guildId])) { ctx.auditSlashUsage(interaction, "SUCK ME"); return; }
    if (await handleMusicExtrasInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Musique & radio"); return; }
    if (await handleLiveInteraction(interaction, ctx.settings, { apiUrl: ctx.API, secret: ctx.BOT_SYNC_CREDENTIAL })) { ctx.auditSlashUsage(interaction, "Alertes LIVE"); return; }
    if (interaction.isChatInputCommand?.() && interaction.commandName === "ia" && ["demande", "historique"].includes(interaction.options.getSubcommand(false))) {
      // PND Intelligence (former =pndia): same engine, preview then confirmation button.
      const sub = interaction.options.getSubcommand();
      await runPrefixFromSlash(interaction, sub === "historique" ? "=pndia history" : `=pndia ${interaction.options.getString("texte", true)}`,
        (message) => handlePndIntelligenceMessage(message, { apiUrl: ctx.API, secret: ctx.BOT_SYNC_CREDENTIAL, instructions: ctx.settings[interaction.guildId]?.ai?.instructions ?? "", settings: ctx.settings, ownerIds: getPndPrivilegedIds(process.env.PND_OWNER_DISCORD_ID, process.env.PND_COFOUNDER_DISCORD_IDS) }),
        { ephemeral: false });
      ctx.auditSlashUsage(interaction, "PND Intelligence");
      return;
    }
    if (await ctx.handleAiMemoryInteraction(interaction)) return;
    if (await handlePndIntelligenceInteraction(interaction, { settings: ctx.settings, ownerIds: getPndPrivilegedIds(process.env.PND_OWNER_DISCORD_ID, process.env.PND_COFOUNDER_DISCORD_IDS) })) { ctx.auditSlashUsage(interaction, "PND Intelligence"); return; }
    if (await handlePackInteraction(interaction, { configuredOwners: process.env.PND_OWNER_DISCORD_ID })) return;
    if (await handleMarketInteraction(interaction, { roleId: ctx.settings[interaction.guildId]?.sysPlus?.roleId ?? null, configuredOwners: process.env.PND_OWNER_DISCORD_ID })) return;
    if (await handleWhitelistInteraction(interaction, ctx.settings, { audit: (guild, title, description) => ctx.auditLog(guild, ctx.settings[guild?.id], title, description) })) return;
    if (await handleLocknameInteraction(interaction, ctx.settings[interaction.guildId])) { ctx.auditSlashUsage(interaction, "LOCKNAME"); return; }
    if (await handleWaoufInteraction(interaction, ctx.settings[interaction.guildId], ctx.record)) { ctx.auditSlashUsage(interaction, "WAOUF"); return; }
    if (await handleMalusInteraction(interaction, ctx.settings[interaction.guildId], ctx.record)) { ctx.auditSlashUsage(interaction, "MALUS"); return; }
    if (await handleGardeInteraction(interaction, ctx.settings[interaction.guildId], ctx.record)) { ctx.auditSlashUsage(interaction, "GARDE"); return; }
    if (await handleFwuPlusInteraction(interaction, ctx.settings[interaction.guildId], { grant: grantPnd, record: ctx.record, ai: { apiUrl: ctx.API, secret: ctx.BOT_SYNC_CREDENTIAL } })) { ctx.auditSlashUsage(interaction, "Communauté"); return; }
    if (await handleVoicePlusInteraction(interaction, ctx.record)) { ctx.auditSlashUsage(interaction, "Vocal"); return; }
    if (await handleSysPlusInteraction(interaction, ctx.settings, {
      apiUrl: ctx.API,
      secret: ctx.BOT_SYNC_CREDENTIAL,
      record: ctx.record,
      // Les handlers SYS+ appellent audit(guild, titre, description) : on ajoute les réglages du serveur.
      audit: (guild, title, description) => ctx.auditLog(guild, ctx.settings[guild?.id], title, description),
    })) return;
    if (await handlePersonalRolePanel(interaction, ctx.settings[interaction.guildId])) return;
    if (interaction.isChatInputCommand?.() && interaction.commandName === "rolepanel" && interaction.options.getSubcommand(false) === "espace") {
      await interaction.deferReply({ ephemeral: true });
      const content = await publishPersonalRolePanel(interaction, ctx.settings[interaction.guildId]).catch((error) => `❌ ${error instanceof Error ? error.message : "Publication impossible."}`);
      await interaction.editReply({ content, allowedMentions: { parse: [] } }).catch(() => {});
      return;
    }
    if (await handleCustomRolesInteraction(interaction, ctx.settings[interaction.guildId])) return;
    if (await handleRoleInteraction(interaction, ctx.settings[interaction.guildId])) return;

    if (await handlePanelSetupInteraction(interaction, ctx.settings, {
      apiUrl: ctx.API,
      secret: ctx.BOT_SYNC_CREDENTIAL,
      record: ctx.record,
      audit: ctx.auditLog,
      commandGroups: ctx.commandGroupsForThisBot(),
    })) {
      if (interaction.isChatInputCommand?.() || interaction.isButton?.() || interaction.isStringSelectMenu?.()) {
        ctx.auditSlashUsage(interaction, "Centre de contrôle");
      }
      return;
    }

    if (await ctx.handleCoreSlashInteraction(interaction)) return;
    if (await handleGuildGuardInteraction(interaction, ctx.settings[interaction.guildId], {
      apiUrl: ctx.API,
      secret: ctx.BOT_SYNC_CREDENTIAL,
      record: ctx.record,
    })) return;
    if (await handleStaffModerationInteraction(interaction, ctx.settings[interaction.guildId], { bot: ctx.RUNTIME.profile })) { ctx.auditSlashUsage(interaction, "Modération staff"); return; }
    if (await handleEmbedInteraction(interaction, ctx.settings[interaction.guildId], { bot: ctx.RUNTIME.profile, audit: ctx.auditLog, ai: { apiUrl: ctx.API, secret: ctx.BOT_SYNC_CREDENTIAL } })) return;
    if (await handleModerationInteraction(interaction, ctx.settings[interaction.guildId], { apiUrl: ctx.API, secret: ctx.BOT_SYNC_CREDENTIAL, bot: ctx.RUNTIME.profile })) return;
    if (await handleVoiceV2Interaction(interaction, ctx.settings[interaction.guildId], ctx.record)) { ctx.auditSlashUsage(interaction, "Vocal temporaire"); return; }
    // Commandes et boutons : une commande slash n'arrive qu'à son bot propriétaire (filtre en tête),
    // un bouton revient toujours au bot qui l'a publié. Aucune condition de domaine ici.
    if (await handleShieldInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Bouclier"); return; }
    if (await handleQuestInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Quêtes"); return; }
    if (await handleClanInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Clans & saisons"); return; }
    if (await handleOverviewInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Profil membre"); return; }
    if (await handleConfessionInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Confessions"); return; }
    if (await handleInvestPlusInteraction(interaction, ctx.settings[interaction.guildId])) { ctx.auditSlashUsage(interaction, "Invest +"); return; }
    if (await handleAnimationInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Animation"); return; }
    if (await handleCasinoInteraction(interaction)) { ctx.auditSlashUsage(interaction, "PND Casino"); return; }
    if (await handlePerkInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Avantages"); return; }
    if (await handleEventInteraction(interaction, { record: ctx.record })) { ctx.auditSlashUsage(interaction, "Jeux & événements"); return; }
    if (await handleTeamInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Jeux & événements"); return; }
    if (await handleGamesInteraction(interaction, ctx.settings[interaction.guildId], ctx.record)) { ctx.auditSlashUsage(interaction, "Jeux & événements"); return; }
    if (interaction.isChatInputCommand?.() && interaction.commandName === "ia" && interaction.options.getSubcommand(false) === "question") {
      if (await handleHelpAssistantInteraction(interaction, { apiUrl: ctx.API, secret: ctx.BOT_SYNC_CREDENTIAL, ...ctx.buildAiHelpContext(interaction.guildId) })) {
        ctx.auditSlashUsage(interaction, "Assistant d'aide");
        return;
      }
    }
    if (await handleKnowledgeInteraction(interaction)) return;
    if (await handleTicketsInteraction(interaction, ctx.settings[interaction.guildId], {
      apiUrl: ctx.API,
      secret: ctx.BOT_SYNC_CREDENTIAL,
      record: ctx.record,
    })) return;
    if (await handleWebhookInteraction(interaction, ctx.settings[interaction.guildId], ctx.record)) return;
    if (await handleAutomationInteraction(interaction, ctx.settings[interaction.guildId], {
      apiUrl: ctx.API,
      secret: ctx.BOT_SYNC_CREDENTIAL,
      record: ctx.record,
    })) { ctx.auditSlashUsage(interaction, "Automatisation"); return; }
    if (await handleV4SlashInteraction(interaction, ctx.settings[interaction.guildId])) {
      const category = ctx.ECONOMY_V4_COMMANDS.has(interaction.commandName)
        ? "Économie PND"
        : "Commande V4";
      ctx.auditSlashUsage(interaction, category);
      return;
    }
    if (await handleEconomyInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Économie PND"); return; }
    if (await handleMusicPick(interaction)) return;
    if (await handleMusicInteraction(interaction)) { ctx.auditSlashUsage(interaction, "Musique & radio"); return; }
    await handleVoiceInteraction(interaction, ctx.settings[interaction.guildId]);
    await ctx.handleSavedSlashCommand(interaction);
  }).catch(async (error) => {
    if (error?.code === "OWNER_PROTECTED" || error?.code === "BLR_PROTECTED") {
      const payload = { content: error.message, ephemeral: true, allowedMentions: { parse: [] } };
      await (interaction.deferred || interaction.replied ? interaction.followUp(payload) : interaction.reply(payload)).catch(() => {});
      return;
    }
    console.error("[bot] interaction_error:", error?.message ?? "Unknown error");
    ctx.record("interaction_error");
    await reportInteractionFailure(interaction);
  }).finally(() => watchdog.settle());
});
}
