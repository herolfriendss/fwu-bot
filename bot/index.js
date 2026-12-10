// Bot Discord 24h/24 — à lancer sur ton VPS. Les réglages viennent du site (onglet « Bot 24h/24 »).
import { unwrapSyntheticGroup } from "./synthetic-group.js";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, GatewayIntentBits, Partials, PermissionFlagsBits, REST } from "discord.js";
import { applyBotDescription, handlePresenceInteraction, startPresence } from "./presence.js";
import { currentlyPlayingTitle } from "./music/music.js";
import { jackpotAmount } from "./casino/store.js";
import { buildActivitySnapshot } from "./activity-snapshot.js";
import { loadCommandUsage, usageEntry } from "./shared/usage-stats.js";
import { guardedJob } from "./shared/guarded-job.js";
import { buildCoreSnapshot } from "./core-snapshot.js";
import { existsSync } from "node:fs";
// The dashboard and the Oracle bot share one command definition file. In the
// repository it lives in ../src/lib; the public source archive ships a copy at
// the bot root so an isolated installation also works.
const sharedSlashCommands = new URL("../src/lib/slash-commands.ts", import.meta.url);
const localSlashCommands = new URL("./slash-commands.ts", import.meta.url);
const slashCommandsModule = await import((existsSync(sharedSlashCommands) ? sharedSlashCommands : localSlashCommands).href);
const { SLASH_COMMANDS, slashCommandsByCategory, toDiscordCommand, registeredMemberPermissions, STAFF_COMMAND_VISIBILITY = {} } = slashCommandsModule;
const EXTRA_SLASH_COMMANDS = slashCommandsModule.EXTRA_SLASH_COMMANDS ?? [];
const sharedMonobot = new URL("../src/lib/monobot-slash.ts", import.meta.url);
const monobotModule = await import((existsSync(sharedMonobot) ? sharedMonobot : new URL("./monobot-slash.ts", import.meta.url)).href);
import { isMonobotEnabled, monobotRegistrationPlan, monobotSlashPaths, prefixCommandDomain, routeMonobotInteraction } from "./monobot-runtime.js";
import { resolvePrefixCommand } from "./prefix-commands.js";
import { handleVoiceMessage, handleVoiceInteraction, handleMenotteVoiceState, reconcileVoiceMenottes, expireVoiceMenottes, forgetVoicePanels, reconcilePrivateVoiceLocks, unlockPrivateVoiceChannel } from "./voice-commands.js";
import { handleAntiMoveVoiceState, primeAntiMoveAuditSnapshots } from "./anti-move.js";
import { createVoiceDropGuard, nextRegion } from "./voice-drop-guard.js";
import { createRelayWatcher, degradedPlan, restorePlan } from "./relay-watch.js";
import { handleTier0Ban, handleTier0Kick, handleTier0MemberUpdate, handleTier0VoiceState, onTier0Degraded, primeTier0Members } from "./tier0-shield.js";
import { handleManualRoleUpdate } from "./manual-role-guard.js";
import { handleNativeBan, handleNativeKick, handleNativeTimeout, handleNativeVoiceModeration } from "./native-moderation-quota.js";
import { getAdminPlusRoleId } from "./systems/sysplus/role-config.js";
import { capabilityRefusal } from "./systems/sysplus/capabilities.js";
import { recoverInterruptedRankAllJobs } from "./rankall-runner.js";
import { reportInteractionFailure } from "./interaction-reply.js";
import { labelPermissions, newlyGrantedDangerous, newlyRiskyOverwrites } from "./acl-risk.js";
import { buildHealthReport, registerHealthProvider } from "./health-report.js";
import { expireVoiceAccessRequests } from "./voice-access-store.js";
import { handleSysPlusMessage, handleSysPlusInteraction } from "./systems/sysplus/commands.js";
import { handlePackInteraction } from "./systems/entitlements/commands.js";
import { handleMarketInteraction } from "./systems/marketplace/commands.js";
import { createClientStudioSender, publishDueDrafts, recoverInterruptedStudioPublishes } from "./creator-studio.js";
import { handleWhitelistInteraction } from "./systems/sysplus/whitelist-commands.js";
import { enforceProtectedNickname, handleLocknameInteraction, handleLocknameMessage, reconcileProtectedNicknames } from "./systems/lockname/commands.js";
import { expireWaoufActions, handleWaoufInteraction, handleWaoufMessage } from "./systems/waouf/commands.js";
import { expireMalus, handleMalusInteraction, handleMalusMessage } from "./systems/malus/commands.js";
import { handleExileVoiceState, handlePatateMessage } from "./systems/malus/voice-games.js";
import { handleCibleMessage, handleRansomMessage } from "./systems/malus/economy-malus.js";
import { cachedBans, createPermissionWatch, isPhishingExecution, matchBanEvader, missingPermissions, permissionLabel } from "./guard/extra-watch.js";
import { quarantineMember } from "./guard/commands.js";
import { recordAiUsage, sendMonthlyAiReport } from "./ai-usage.js";
import { handleVoicePlusInteraction } from "./features/voice-plus.js";
import { createHealthWatch, healthProblems, readVpsHealth } from "./vps-health.js";
import { checkFlow, recordFlow } from "./guard/flow-watch.js";
import { dirname as pathDirname } from "node:path";
import { awardRichestOfMonth } from "./features/richest-month.js";
import { countChallengeMessage, expireTempChannels, handleBoost, handleFwuPlusInteraction, payChallenge, sendWeeklySummary } from "./features/fwu-plus.js";
import { astreinteMembers, expireFrozenChannels, handleGardeInteraction, msUntilWeeklyReport, sendSanctionEndReminders, sendWeeklyStaffReports } from "./systems/garde/commands.js";
import { enforceLeashNickname, handleDogCommand, handleLeashVoiceState, handleUndogAllInteraction, reconcileLeashedMembers } from "./dog-commands.js";
import { handleMusicExtrasInteraction, handleMusicMessage, handleMusicInteraction, handleMusicPick, handleRadioMessage, startConfiguredRadios } from "./music/music.js";
import { economySnapshot, grantPnd, handleEconomyMessage, handleEconomyInteraction, reconcilePendingEconomy, recoverBlackjackGames, settleExpiredEconomyAuctions, transferEconomyRole } from "./economy.js";
import { handleV4SlashInteraction, runPrefixFromSlash } from "./v4-commands.js";
import { handleSocialMessage } from "./social.js";
import { handleCardsMessage } from "./cards.js";
import { handleGuildGuardInteraction } from "./guild-guard-commands.js";
import { enforceGuildAllowlist, guildAllowed, handleGuildCreate, handleGuildGuardJoin, parseGuildAllowlist } from "./guild-guard.js";
import { handleModerationInteraction } from "./moderation.js";
import { handleReactionVerificationCommand, handleReactionVerificationReaction } from "./reaction-verification.js";
import { shouldApplySpamLimit } from "./spam-policy.js";
import { enforceMentionFlood } from "./spam-runtime.js";
import { handleGuardianReviewMessage, recordGuardianMessageRisk, pruneGuardianRiskSignals, pruneGuardianReviews } from "./guardian-risk.js";
import { handleVoiceV2Interaction, handleVoiceV2State, forgetGuildTempVoices, forgetTempVoice, reconcileTempVoices } from "./voice-v2.js";
import { handleGamesInteraction, handleGamesMessage, startGamesScheduler } from "./games.js";
import { handleCommandPanelInteraction, openCommandPanel, openPanelAt, panelLayoutFor } from "./command-panel.js";
import { CONTEXT_MENUS, contextMenuBody, contextMenuByName, contextMenusFor, contextMenuValue } from "./context-menus.js";
import { isFavorite as isPanelFavorite, listShortcuts, recordRecent, toggleFavorite } from "./command-panel-store.js";
import { handleTicketChannelDelete, handleTicketsInteraction, handleTicketsMessage, isTicketStaff } from "./tickets.js";
import { noteTicketMessage, runTicketReminders } from "./features/ticket-followup.js";
import { buildWelcomePayload, buildDeparturePayload } from "./welcome.js";
import { handleWelcomeConfigInteraction, welcomeFor } from "./features/welcome-config.js";
import { invocationOf, parsePersonalHelpButton, personalHelpPages, personalHelpPayload } from "./features/personal-help.js";
import { purgeExpiredTranscripts } from "./ticket-records.js";
import { getKnowledgePage, handleKnowledgeInteraction, handleKnowledgeMessage } from "./pnd-knowledge.js";
import { KNOWLEDGE_TOPICS } from "./pnd-knowledge-policy.js";
import { HELP_ASK_PREFIX, handleHelpAskInteraction, handleHelpAssistantInteraction } from "./help-assistant.js";
import { handleAutomationInteraction, handleAutomationJoin, handleAutomationMessage, startAutomationScheduler } from "./automation.js";
import { handleRoleInteraction, handleRoleMessage } from "./role-commands.js";
import { sweepVoiceAccessExpiries } from "./voice-access-extras.js";
import { handleCustomRolesInteraction, handleCustomRolesMessage } from "./systems/sysplus/custom-roles.js";
import { handleCasinoMessage } from "./casino.js";
import { handleCasinoInteraction } from "./casino/commands.js";
import { runCascade, startCascade } from "./cascade.js";
import { handleConfessionInteraction } from "./features/confessions-commands.js";
import { handleInvestPlusChannelDelete, handleInvestPlusInteraction, handleInvestPlusMessage, runInvestPlusJobs } from "./features/investplus-commands.js";
import { handleAnimationInteraction, handleCountingDelete, handleCountingMessage, handleStarboardReaction } from "./features/animation-commands.js";
import { runQotd } from "./features/qotd.js";
import { handleOverviewInteraction } from "./features/overview.js";
import { handleClanInteraction } from "./features/clans-commands.js";
import { handleQuestInteraction } from "./features/quests-commands.js";
import { handlePerkInteraction } from "./features/perks-commands.js";
import { removeColourRole } from "./features/perks.js";
import { pruneEvents } from "./event-bus.js";
import { handleBusinessInvestmentMessage } from "./business-investments-commands.js";
import { startInvestmentMaintenance } from "./business-investments-maintenance.js";
import { handlePndIntelligenceMessage, handlePndIntelligenceInteraction, expirePendingPndIntelligenceActions, recoverInterruptedPndIntelligenceActions } from "./pnd-intelligence.js";
import { handleOrganizationMessage } from "./organization-commands.js";
import { startOrganizationMaintenance } from "./organization-maintenance.js";
import { recordAnalyticsMetric, flushAnalyticsMetrics } from "./analytics-buffer.js";
import { installProcessGuard } from "./process-guard.js";
import { decideRemoteCommand } from "./remote-control.js";
import { autoIncidentNotice, recordGuardIncident } from "./systems/sysplus/auto-incidents.js";
import { setSysPlusAuditObserver } from "./systems/sysplus/audit.js";
import { freezeRefusal, startFreezeRefresh } from "./staff-freeze-gate.js";
import { startFreezeExpiry } from "./systems/sysplus/freeze-commands.js";
import { startStaffAbuseAlerts } from "./systems/sysplus/abuse-alerts.js";
import { startNotesRetention } from "./systems/sysplus/staff-notes.js";
import { recoverInterruptedAutomationRuns } from "./automation-rules.js";
import { handleAutomationRulesMessage } from "./automation-rules-commands.js";
import { previewGuildAutomationRules, previewScheduledAutomationRules, buildAutomationEventFromMember } from "./automation-rules-runtime.js";
import { handleVoicePresenceMessage, reconcileActiveVoiceSessions, trackVoiceStateUpdate } from "./voice-audit.js";
import { handleStaffMemberHistoryMessage } from "./staff-audit.js";
import { captureGuildInviteSnapshot, resolveMemberInvite, recordMemberInvite, recordInviteLifecycle } from "./invite-attribution.js";
import { addCentralLogObserver, setCentralLogRelay, systemLogEmbed, sendCentralLog } from "./logs.js";
import { BOT_PROFILES, BOT_PROFILE_IDS, ACTIVE_BOT_PROFILE_IDS, listDomainLeases, botsConfigPath, LEASE_RENEW_MS, createDomainGate, enqueueRelayedLog, loadBotPrefixes, parsePrefixedMessage, misprefixedCommand, SHARED_PREFIX_COMMANDS, resolveBotRuntime, slashCommandOwner, slashRegistrationPlan, currentHostedProfiles, FLEET_HOSTS, RETIRED_SLASH_COMMANDS, takeRelayedLogs, requeueRelayedLog, slashRegistrationBody, staffCommandsHidden, PANEL_LAYOUTS, slashCommandNamesForProfile, botSyncBase, countLostRelayedLogs, formatRelayLossLine, isBridgedPrefixCommand } from "./bot-runtime.js";
import { runPrefixAsSlash } from "./prefix-slash-bridge.js";
import { handleLiveInteraction, handleLiveMessage } from "./live-commands.js";
import { SLASH_FOR_PREFIX, menuifyPayload, prefixifyPayload, slashifyPayload } from "./prefix-to-slash.js";
import { enableLearnMore, handleDossierButton, installMessageReplyLayer, installReplyLayer } from "./reply-layer.js";
import { installMonochromeTheme } from "./monochrome-theme.js";
import { installBlrShield } from "./blr-shield.js";
import { createErrorWatch, globalMaintenanceState, maintenanceState, parseGlobalMaintenanceButton, runToolCommand, stabilityRefusal } from "./stability.js";
import { handleSmashInteraction } from "./features/smash.js";
import { handleFamilyInteraction } from "./features/family.js";
import { expireTempbans } from "./guard/tempban.js";
import { checkMfa, handleBotAdded, handleRoleDrift, handleTokenLeak, handleTrapPardon, handleWebhookCreated, isGuardAdmin, isRaidActive, raidAutoExit, recordJoinForRaid, springBlrTrap } from "./guard/raid-protection.js";
import { handleRaidInteraction, handleRaidPrefix } from "./guard/raid-commands.js";
import { handleChannelAuditButton } from "./guard/channel-audit.js";
import { handleMassButton, handleMassInteraction, handleMassMessage } from "./voice-mass.js";
import { handlePrivateVoiceOwnerState, resetAbandonedPrivateVoices } from "./voice-private-reset.js";
import { handleAccessAllInteraction } from "./voice-move.js";
import { LEARN_MORE_PREFIX, handleGuideInteraction, handleGuideMessage, startGuideRefresh } from "./permission-guide.js";
import { handleBlrInteraction, handleBlrMemberAdd, handleBlrMemberUpdate, handleBlrMessage, sweepBlr } from "./blr-commands.js";
import { handleTipeuInteraction, handleTipeuMessage } from "./tipeu.js";
import { handleServerTagInteraction, sweepServerTagRoles, syncServerTagRole } from "./server-tag-role.js";
import { handleLogsInteraction, handleLogsMessage } from "./logs-commands.js";
import { logEvent, startLogMaintenance } from "./log-events.js";
import { activeSourceGuildIds } from "./logs-config.js";
import { enforceBlacklistOnJoin, handleBlacklistInteraction, handleBlacklistMessage, isBlacklisted } from "./blacklist.js";
import { enforceWetOnJoin, handleWetInteraction, processPendingWetBans, processPendingWetUnbans } from "./wet.js";
import { handleDmAllInteraction, handleDmAllMessage, recoverInterruptedDmAllJobs } from "./dmall.js";
import { handleResumeInteraction, handleResumeMessage, pruneResumeEvents, recordResumeEvent } from "./resume.js";
import { handleStaffModerationInteraction, STAFF_COMMANDS } from "./staff-moderation.js";
import { handleGuardPrefixCommand } from "./guard-commands.js";
import { checkAltOnJoin, forgetBanList, handleAltInteraction, handleAltMessage } from "./guard/alt-detect.js";
import { handleGhostPing } from "./guard/ghost-ping.js";
import { handleSnipeInteraction, rememberDeleted, rememberEdited } from "./features/snipe.js";
import { handleInviteRewardsInteraction, runInviteRewards } from "./features/invite-rewards.js";
import { expireBounties, handleBountyInteraction } from "./features/bounty.js";
import { handleMediaOnlyInteraction, handleMediaOnlyMessage, removeMediaChannel } from "./guard/media-only.js";
import { handleNightInteraction, runNightMode } from "./guard/night-mode.js";
import { handleFlagReaction } from "./features/flag-translate.js";
import { commandsByBot, handleHelpComponent, helpAudienceAllows, helpPayload, lockHelpChannel, memberHelpContext, publishHelpPanel } from "./features/help-panel.js";
import { REPORT_CONTEXT_COMMAND, handleReportInteraction, reportButtons } from "./guard/report-message.js";
import { handleTicketRatingButton } from "./features/ticket-rating.js";
import { handleVoiceMoveCommand } from "./voice-move.js";
import { handleEmbedInteraction, EMBED_COMMANDS } from "./embeds.js";
import { SHARED_DB_ALERTS, startSharedLayer } from "./shared/index.js";
import { startUsageRetention } from "./shared/retention.js";
import { logCommandUsage } from "./shared/audit.js";
import { getVoiceConnections } from "@discordjs/voice";
import { hasAiMemoryConsent, setAiMemoryConsent } from "./ai-memory-preferences.js";
import { canUseAiMemory } from "./ai-memory-policy.js";
import { describePndAiFailure } from "./ai-error-messages.js";
import { checkLiveAlerts } from "./live-alerts.js";
import { handleWebhookInteraction } from "./webhooks.js";
import { handlePanelSetupInteraction } from "./systems/setup/panel-setup.js";
import { getPndPrivilegedIds, parsePndOwnerId } from "./pnd-owner-policy.js";
import { memberTier, TIER_LABELS } from "./shared/tiers.js";
import { quotaStatusForUser, formatQuotaStatus } from "./shared/quotas.js";
import { isSysPlus, isAdminPlus } from "./systems/sysplus/permissions.js";
import { checkInteractionHierarchy, checkPrefixHierarchy, prefixTargetId } from "./hierarchy-guard.js";
import { createAntiNuke, fwuBotIds, lockdownFor, registerBotIdentity } from "./guard/anti-nuke.js";
/** Verrou GUARD du serveur (null si coupé) : qui n'a pas le droit d'ajouter bots, webhooks et permissions. */
const guardLockdown = (guild) => { try { return lockdownFor(guild, { ownerId: parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID), selfId: client.user?.id ?? null }); } catch { return null; } };
import { createAutomod } from "./guard/automod.js";
import { handleShieldInteraction, checkHoneypotMessage } from "./guard/shield-commands.js";
import { runAutoconfig } from "./autoconfig.js";
import { handleGuardInteraction } from "./guard/commands.js";
import { communityAutoconfig, handleCommunityInteraction, handleLevelMessage, runBirthdays, runReminders, tickVoiceXp } from "./features/community.js";
import { resetWeeklyVoicePresence } from "./weekly-leaderboard.js";
import { economyText, handleFiscInteraction, runLoanCollection, runWealthTax } from "./features/fisc.js";
import { takeInflationAlerts } from "./features/economy-balance.js";
import { handleHeistInteraction } from "./features/heist.js";
import { handleBlindtestInteraction, handleBlindtestMessage, isBlindTestRunning } from "./features/blindtest.js";
import { handleTtsInteraction, handleTtsMessage } from "./features/tts.js";
import { forgetStatChannel, handleStatChannelsInteraction, runStatChannels } from "./features/stat-channels.js";
import { handleMemberOfMonthInteraction, runMemberOfMonth } from "./features/member-of-month.js";
import { handleStaffLogInteraction } from "./systems/sysplus/staff-log.js";
import { handleCharterInteraction } from "./systems/sysplus/charter.js";
import { maybeAutoFreeze } from "./systems/sysplus/auto-freeze.js";
import { handleDoubleValidationButton } from "./systems/sysplus/double-validation.js";
import { handleTrialConfirm, runTemporarySysPlus } from "./systems/sysplus/temporary.js";
import { runTemporaryWhitelist } from "./systems/sysplus/whitelist-temporary.js";
import { handleStaffRoutineInteraction, runStaffRoutine } from "./systems/sysplus/staff-routine.js";
import { handleWaitingButton, handleWaitingInteraction, handleWaitingVoiceState } from "./features/support-waiting.js";
import { handleCountdownInteraction, runCountdowns } from "./features/event-countdown.js";
import { handleSeniorityInteraction, runSeniority } from "./features/seniority.js";
import { handleDropButton, handleDropInteraction, noteActivity, runPndDrops } from "./features/pnd-drop.js";
import { handleModmailDm, handleToolsInteraction, onStickyChannelMessage } from "./features/tools-commands.js";
import { handleVersusInteraction, runVersusExpiry } from "./features/versus.js";
import { announceTournaments, handleTournamentInteraction } from "./features/tournament.js";
import { announceUpdateResult, handleSelfUpdateInteraction } from "./features/self-update.js";
import { handleSuckmeInteraction, ladderOf, runAnnouncements, runMeetingReminders, runStaffShiftExpiry, runTempRoles, saveLadder } from "./features/suckme.js";
import { armSlowCommandWatchdog } from "./interaction-watchdog.js";
import { gateInteraction, refuseGatedInteraction } from "./interaction-gate.js";
import { STAFF_ONLY_MESSAGE, isServerStaff } from "./server-staff.js";
import { installOwnerShield, runAsActor } from "./owner-shield.js";
import { assertOwnerConfig } from "./owner-config.js";
import { db } from "./database.js";
import { installDiscordCompat } from "./discord-compat.js";
import { clearConnectedMarker, clearGatewayFailures, createGatewayWatchdog, listGatewayFailures, parseSessionLimit, recordGatewayFailure, writeConnectedMarker } from "./gateway-watchdog.js";
import { clearGatewayWait, clearSessionWaitMarker, listGatewayWaits, planGatewayLogin, recentlyStartedProfiles, recordGatewayStart, recordGatewayWait, sessionReserveFromEnv, writeSessionWaitMarker } from "./session-budget.js";
import { createFleetWatcher, describeFleetChange, installedProfiles, profileState, watchedProfiles } from "./fleet-watch.js";
import { pruneJobs, runJobs } from "./core-queue.js";
import { expireDue as expireAuthorityExceptions } from "./authority.js";
import { handleAuthorityInteraction } from "./features/authority-commands.js";
import { handleAgentsInteraction } from "./features/agents-commands.js";
import { recoverAgentMissions } from "./core-agents.js";
import { runAuthoritySync } from "./authority-sync.js";
import { handleUserCardInteraction } from "./features/user-card.js";
import { createQuotaReportGate, quotaSummary } from "./shared/quota-summary.js";
import { enforcePersonalRole, handlePersonalRolePanel, publishPanel as publishPersonalRolePanel, restoreOwnerRole } from "./systems/sysplus/personal-role-panel.js";
import { LOGS_HUB_GUILD_ID, ACTIVE_SOURCE_GUILD_IDS, allowedRuntimeGuild, filterInactiveSourceGuilds, isLogsHub, inspectLogsHub, lastLogsHubFailure } from "./logs-hub.js";

// Convert legacy ephemeral/fetchReply options once at the interaction boundary.
installDiscordCompat();
const { SITE_URL, BOT_SYNC_SECRET } = process.env;
// FWU multi-bot: PND_BOT_PROFILE selects the application (fwu by default).
// FWU PRIME is the new central profile; the OWNER must supply its replacement Discord token.
let RUNTIME;
try { RUNTIME = resolveBotRuntime(process.env); } catch (error) {
  console.error(`❌ ${error.message}`);
  process.exit(1);
}
const DISCORD_TOKEN = RUNTIME.token;
if (!DISCORD_TOKEN || !SITE_URL || !BOT_SYNC_SECRET) {
  console.error(`❌ Remplis ${RUNTIME.config.tokenEnv}, SITE_URL et BOT_SYNC_SECRET dans le fichier .env`);
  process.exit(1);
}
if (!/^[A-Za-z0-9_-]{32,256}$/.test(BOT_SYNC_SECRET)) {
  console.error("❌ BOT_SYNC_SECRET doit être une clé dédiée au profil courant, de 32 à 256 caractères.");
  process.exit(1);
}
const IS_FWU = RUNTIME.profile === "fwu";
// Monobot (FWU_MONOBOT=1, profil fwu) : une application, la projection ≤ 100 racines, tous les domaines.
const MONOBOT = isMonobotEnabled(process.env, RUNTIME.profile);
const MONOBOT_DEPS = {
  routes: monobotModule.MONOBOT_SLASH_ROUTES,
  rootNames: new Set(monobotModule.MONOBOT_SLASH_COMMANDS.map((command) => command.name)),
  resolve: monobotModule.resolveMonobotSlashRoute,
  facade: monobotModule.legacyInteractionFacade,
};
if (MONOBOT) console.log(`[bot] Mode monobot : ${monobotModule.MONOBOT_SLASH_COMMANDS.length} racines slash, ${monobotModule.MONOBOT_SLASH_ROUTES.size} routes.`);
// Chaque application possède son préfixe (= + ; - $ …, bot/config/bots.json).
// Le préfixe * du profil PRIME sert aux raccourcis d'aide ; les commandes d'administration
// restent slash-only. Une commande métier n'est traitée que par son propriétaire.
let BOT_PREFIXES;
try { BOT_PREFIXES = loadBotPrefixes(process.env); } catch (error) {
  console.error(`❌ ${error.message}`);
  process.exit(1);
}
const OWN_PREFIX = BOT_PREFIXES[RUNTIME.profile];
console.log(`[bot] ${RUNTIME.config.label} : ${OWN_PREFIX ? `préfixe « ${OWN_PREFIX} »` : "commandes slash uniquement"} (réglage : ${botsConfigPath(process.env)}).`);
const BOT_LABEL = RUNTIME.config.label;
// One gate per process: serves(domain) says whether this process handles that
// domain right now. With no dedicated bot running, FWU serves everything.
const gate = createDomainGate({ profile: RUNTIME.profile });
const serves = (domain) => gate.serves(domain);
// Flotte (04/12) : SUCK ME et LE FISC gardent les commandes d'un nouveau bot (SOCIAL, EVENT,
// DISPATCH, AUTHORITY, ARCADE) tant que celui-ci n'est pas en ligne. Revu toutes les 5 min ;
// un changement réenregistre les commandes slash de ce bot.
let HOSTED = new Set(MONOBOT ? [] : currentHostedProfiles(RUNTIME.profile) ?? []);
const hostedList = () => [...HOSTED];
/**
 * Ce processus porte-t-il les commandes de `domain` ? Les tâches qui modifient les messages
 * publiés par ces commandes (fin d'un giveaway…) doivent tourner sur le même bot : Discord
 * interdit de modifier le message d'un autre bot.
 */
function carriesDomain(domain) {
  if (RUNTIME.profile === domain) return serves(domain);
  const host = FLEET_HOSTS[domain];
  if (host && RUNTIME.profile === host) return HOSTED.has(domain) && serves(host);
  return IS_FWU && serves(domain) && (!host || serves(host));
}
// A dedicated bot takes over its domain only once it is connected AND present on every
// protected server. Otherwise FWU keeps handling it: no protection gap if, for example,
// GUARD was never invited or got kicked from a server.
function dedicatedBotReady() {
  if (!client?.isReady?.()) return false;
  const servers = ALLOWED_GUILDS.filter((guildId) => !isLogsHub(guildId));
  return servers.length > 0 && servers.every((guildId) => client.guilds.cache.has(guildId));
}
function tickDomainLease() {
  if (IS_FWU) {
    // FWU's own lease only while it is really on Discord: the backup bots watch it.
    if (client?.isReady?.()) return gate.tick();
    if (gate.held) gate.release();
    return true;
  }
  if (dedicatedBotReady()) return gate.tick();
  if (gate.held) gate.release(); // FWU takes the domain back within a minute
  return false;
}
setInterval(guardedJob("lease_tick_error", () => { tickDomainLease(); watchRelays(); }, (code) => record(code)), LEASE_RENEW_MS).unref?.();

// Fleet watch (bot/fleet-watch.js): the main bot tells the staff when another bot goes down,
// waits for its Discord connection budget, stops for good or comes back; SUCK ME does the same
// for the main bot. Owner DM only for a definitive stop (and the return after it).
const FLEET_WATCHED = watchedProfiles(RUNTIME.profile, ACTIVE_BOT_PROFILE_IDS);
const fleetWatcher = createFleetWatcher();
const FLEET_EVENT_CODES = { down: "fleet_bot_down", waiting: "fleet_bot_waiting", stopped: "fleet_bot_stopped", not_started: "fleet_bot_not_started", online: "fleet_bot_online" };
let fleetInstalled = { at: 0, set: new Set() };
function fleetInstalledProfiles(now = Date.now()) {
  // Relu toutes les 5 minutes : un bot installé entre-temps est pris en compte sans redémarrage.
  if (now - fleetInstalled.at > 5 * 60_000) {
    try { fleetInstalled = { at: now, set: installedProfiles(FLEET_WATCHED, (id) => BOT_PROFILES[id]?.tokenEnv) }; } catch { fleetInstalled = { at: now, set: new Set() }; }
  }
  return fleetInstalled.set;
}
function fleetStates(now = Date.now()) {
  const leases = new Map(listDomainLeases(now).map((lease) => [lease.domain, lease]));
  const failures = new Map(listGatewayFailures(db).map((failure) => [failure.profile, failure]));
  const waits = new Map(listGatewayWaits(db).map((wait) => [wait.profile, wait]));
  const started = recentlyStartedProfiles(db, now);
  const installed = fleetInstalledProfiles(now);
  return Object.fromEntries(FLEET_WATCHED.map((profile) => [profile, profileState({
    lease: leases.get(profile) ?? null, failure: failures.get(profile) ?? null, wait: waits.get(profile) ?? null, startedRecently: started.has(profile), installed: installed.has(profile), now,
  })]));
}
async function watchFleet() {
  if (!FLEET_WATCHED.length || !client?.isReady?.()) return;
  let changes;
  try { changes = fleetWatcher.update(fleetStates()); } catch { record("fleet_watch_error"); return; }
  for (const change of changes) {
    const label = BOT_PROFILES[change.profile]?.label ?? change.profile;
    const text = describeFleetChange(change, label, { pm2Name: change.profile === "fwu" ? "her-v5-bot" : `fwu-${change.profile}` });
    if (!text) continue;
    record(FLEET_EVENT_CODES[change.to] ?? "fleet_watch_error");
    for (const guild of relayGuilds()) auditLog(guild, settings[guild.id], text.title, text.description, text.color);
    const ownerId = String(process.env.PND_OWNER_DISCORD_ID ?? "").trim();
    if (text.owner && /^\d{17,20}$/.test(ownerId)) {
      const owner = await client.users.fetch(ownerId).catch(() => null);
      await owner?.send(`${text.title}\n${text.description}`).catch(() => {});
    }
  }
}
if (FLEET_WATCHED.length) setInterval(() => { void watchFleet().catch(() => record("fleet_watch_error")); }, 30_000).unref?.();

// FWU CORE 2.2 (bot/core-queue.js): each bot runs the jobs addressed to its own profile, for the
// servers it serves. Jobs wait while the bot is down and run when it comes back. Modules register
// their handlers in CORE_JOB_HANDLERS as they start using the queue.
const CORE_JOB_HANDLERS = {
  "core.ping": async () => {},
};
const CORE_JOB_HOLDER = `${RUNTIME.profile}:${process.pid}`;
setInterval(() => {
  if (!client?.isReady?.()) return;
  void runJobs(RUNTIME.profile, CORE_JOB_HOLDER, CORE_JOB_HANDLERS, { guildIds: ALLOWED_GUILDS.filter((id) => !isLogsHub(id)) })
    .then((r) => { if (r.dead) record("core_job_dead"); })
    .catch(() => record("core_job_error"));
}, 15_000).unref?.();
if (IS_FWU) setInterval(() => { try { pruneJobs(); } catch { record("core_job_error"); } }, 6 * 3_600_000).unref?.();
// AUTHORITY 3.4: mirror to the console and console decisions, by the bot carrying /authority.
let authorityResults = [];
setInterval(() => {
  if (!client?.isReady?.() || !carriesDomain("authority")) return;
  void runAuthoritySync({ apiUrl: botSyncBase(process.env), secret: BOT_SYNC_CREDENTIAL, guildIds: ALLOWED_GUILDS.filter((id) => !isLogsHub(id)), pendingResults: authorityResults })
    .then((round) => { authorityResults = round.results; })
    .catch(() => record("core_job_error"));
}, 60_000).unref?.();
// AUTHORITY: marks expired exceptions for the history (checks never depend on this job).
if (IS_FWU) setInterval(() => { try { expireAuthorityExceptions(); } catch { record("core_job_error"); } }, 5 * 60_000).unref?.();
if (!IS_FWU) {
  // Dedicated bots hand their logs to FWU (Logs Hub owner, RESUME source).
  setCentralLogRelay(({ guild, embed, fallbackChannelIds, components, allowedUserIds, category, mentionRoleIds }) => enqueueRelayedLog({
    guildId: guild.id, sourceProfile: RUNTIME.profile, embed, fallbackChannelIds, components, allowedUserIds, category, mentionRoleIds,
  }));
} else {
  addCentralLogObserver((guild, embed) => {
    if (!guild?.id || isLogsHub(guild.id)) return;
    try { recordResumeEvent(guild.id, embed); } catch { /* RESUME never blocks a log */ }
  });
}
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    gate.release();
    process.exit(0);
  });
}
// Fail closed: a contradictory OWNER configuration must stop the bot before it connects.
try { assertOwnerConfig(process.env); } catch { process.exit(1); }
const API = `${botSyncBase(process.env)}/api/public/bot-sync`;
const BOT_SYNC_CREDENTIAL = `${RUNTIME.profile}.${BOT_SYNC_SECRET}`;
const AUTH = { Authorization: `Bearer ${BOT_SYNC_CREDENTIAL}` };

function globalMaintenanceActionRow(ownerId, active) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`stability:global:${active ? "off" : "on"}:${ownerId}`)
      .setLabel(active ? "Terminer la maintenance globale" : "Activer la maintenance globale")
      .setStyle(active ? ButtonStyle.Success : ButtonStyle.Danger),
  );
}
function buildAiHelpContext(guildId) {
  let prefixes = {};
  try { prefixes = loadBotPrefixes(); } catch { /* slash catalogue remains usable without prefix config */ }
  const commandPaths = (command) => {
    const paths = [command.name];
    const walk = (options = [], groups = []) => {
      for (const option of options) {
        if (option.type === 1) paths.push([command.name, ...groups, option.name].join(" "));
        else if (option.type === 2) walk(option.options ?? [], [...groups, option.name]);
      }
    };
    walk(command.options ?? []);
    return [...new Set(paths)];
  };
  const commands = [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS].map((command) => {
    const owner = slashCommandOwner(command.name);
    return {
      name: command.name,
      description: String(command.description ?? ""),
      usage: String(command.usage ?? `/${command.name}`),
      paths: commandPaths(command),
      bot: owner ?? "partagé",
      prefix: owner === "fwu" || !owner ? "/" : prefixes[owner] ?? "/",
    };
  });
  const knowledge = KNOWLEDGE_TOPICS.flatMap((topic) => {
    try {
      const page = getKnowledgePage(guildId, topic.key) ?? topic;
      return [{ key: topic.key, title: page.title, content: page.content }];
    } catch {
      return [];
    }
  });
  return { commands, knowledge };
}
const STATUS_API = `${botSyncBase(process.env)}/api/public/bot-status`;
const ECONOMY_API = `${botSyncBase(process.env)}/api/public/economy-snapshot`;
const ACTIVITY_API = `${botSyncBase(process.env)}/api/public/activity-snapshot`;
// Every profile must have its own explicit guild allowlist. Empty or malformed
// configuration is a startup failure: never inherit the primary bot's server scope.
const PARSED_PROFILE_GUILDS = parseGuildAllowlist(RUNTIME.guildAllowlist);
if (!PARSED_PROFILE_GUILDS.length) {
  console.error(`❌ Allowlist absente pour le profil ${RUNTIME.profile} (${RUNTIME.config.guildAllowlistEnv}). Démarrage refusé.`);
  process.exit(1);
}
const ALLOWED_GUILDS = filterInactiveSourceGuilds(
  PARSED_PROFILE_GUILDS,
  process.env.PND_MZ_ENABLED === "true",
);
const startedAt = new Date().toISOString();
let lastSync = null;
/** Dernier enregistrement des commandes slash (diagnostic : commandes refusées par Discord). */
let lastSlashRegistration = null;
const events = [];
let reporting = false;
function record(code) {
  events.push({ at: new Date().toISOString(), code });
  if (events.length > 50) events.shift();
  // No raw errors, tokens, message content or member data in reports.
  console.log(`[bot] ${code}`);
  // V2 : une erreur qui se répète (5 en 5 min) part en alerte dans le salon d'alertes.
  if (String(code).endsWith("_error")) repeatedErrorWatch(code);
}
const repeatedErrorWatch = createErrorWatch({
  onAlert: (code, count) => {
    for (const guild of client.guilds.cache.values()) {
      if (isLogsHub(guild.id) || !guildAllowed(guild.id, ALLOWED_GUILDS)) continue;
      void logEvent(guild, settings[guild.id], { category: "errors", action: "repeated_errors", severity: "critical", details: `${BOT_LABEL} : code \`${code}\` ${count} fois en 5 minutes.`, bot: RUNTIME.profile }).catch(() => {});
    }
  },
});
registerHealthProvider(() => ({ events: [...events], lastSync, startedAt, slashRegistration: lastSlashRegistration, prefix: OWN_PREFIX ?? null }));
// S1 : les actions SYS+ qui changent des droits partent aussi au Logs Hub (le bot qui agit publie).
setSysPlusAuditObserver(({ guildId, actorId, action, targetId }) => {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return;
  auditLog(guild, settings[guildId], "🧾 Journal SYS+", `Action : \`${action}\`\nPar : <@${actorId}> (\`${actorId}\`)${targetId ? `\nCible : ${/^\d{17,20}$/.test(String(targetId)) ? `<@${targetId}> (\`${targetId}\`)` : `\`${String(targetId).slice(0, 60)}\``}` : ""}\nHistorique : \`/sysp staff audit\``, 0x8b5cf6);
});
// Promesses oubliées : comptées et visibles, redémarrage au-delà de 10 en 10 min (process-guard.js).
installProcessGuard({ record });
const lastHealthStatus = new Map();
function checkHealthAlerts() {
  for (const guild of client.guilds.cache.values()) {
    if (!guildAllowed(guild.id, ALLOWED_GUILDS) || isLogsHub(guild.id)) continue;
    try {
      const { evaluation, text } = buildHealthReport(client, guild, Date.now(), RUNTIME.profile);
      const previous = lastHealthStatus.get(guild.id) ?? "ok";
      lastHealthStatus.set(guild.id, evaluation.status);
      // Alert only on transition to critical (and once on recovery), never every cycle.
      if (evaluation.status === "critical" && previous !== "critical") {
        record("health_critical");
        auditLog(guild, settings[guild.id], "🩺 Santé du bot — alerte", `${IS_FWU ? "" : `Bot : **${BOT_LABEL}**\n`}${text}`.slice(0, 3500), 0xdc2626);
      } else if (previous === "critical" && evaluation.status !== "critical") {
        auditLog(guild, settings[guild.id], "🩺 Santé du bot — rétablie", `${IS_FWU ? "" : `Bot : **${BOT_LABEL}**\n`}${text}`.slice(0, 3500), 0x22c55e);
      }
    } catch { record("health_check_error"); }
  }
}
const quotaReportGate = createQuotaReportGate();
async function reportStatus() {
  // Every FWU bot reports its own status; dedicated bots are stored in their own row.
  if (reporting) return;
  reporting = true;
  try {
    const visibleGuilds = [...client.guilds.cache.filter((guild) => guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id)).values()];
    // Console (mission 10) : comptes de quotas, bot principal seulement (une seule source).
    const withQuotas = IS_FWU && quotaReportGate.include();
    const summaries = withQuotas ? await Promise.all(visibleGuilds.map((guild) => quotaSummary(guild.id).catch(() => null))) : [];
    const send = (includeQuotas) => fetch(STATUS_API, {
      method: "POST", headers: { ...AUTH, "Content-Type": "application/json" }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        ...(IS_FWU ? {} : { profile: RUNTIME.profile }),
        connected: client.isReady(),
        startedAt,
        lastSync,
        events,
        guilds: visibleGuilds.map((guild, index) => ({
          id: guild.id,
          name: guild.name,
          icon: guild.icon,
          ...(includeQuotas && summaries[index] ? { quotas: summaries[index] } : {}),
        })),
      }),
    });
    const included = withQuotas && summaries.some(Boolean);
    let res = await send(included);
    // Site pas encore à jour (schéma strict) : même rapport sans quotas, quotas en pause 1 h.
    if (quotaReportGate.rejected(res.status, included)) res = await send(false);
    noteStatusDelivery(res.ok ? null : `HTTP ${res.status}`);
    // Console du site : la réponse peut contenir un ordre de redémarrage pour CE bot.
    if (res.ok) handleRemoteCommand(await res.json().catch(() => null));
  } catch (error) { noteStatusDelivery(error?.name === "TimeoutError" ? "délai dépassé (10 s)" : "site injoignable"); }
  finally { reporting = false; }
}
// Redémarrage demandé depuis la console du site : arrêt propre, PM2 relance le processus (autorestart).
// PND_REMOTE_RESTART=off désactive la fonction sur ce bot. Aucune autre action n'existe.
const handledRemoteCommands = new Set();
let remoteRestartScheduled = false;
function handleRemoteCommand(body) {
  const decision = decideRemoteCommand(body, { now: Date.now(), seen: handledRemoteCommands, enabled: process.env.PND_REMOTE_RESTART !== "off", profile: RUNTIME.profile });
  if (!decision) return;
  if (decision.action === "ignore") { record("remote_command_ignored"); return; }
  if (remoteRestartScheduled) return;
  remoteRestartScheduled = true;
  handledRemoteCommands.add(decision.id);
  record("remote_restart");
  console.log("[bot] redémarrage demandé depuis la console du site : arrêt propre, PM2 relance le bot.");
  // Un dernier rapport part d'abord, pour que le journal de la console montre l'événement.
  setTimeout(() => { void reportStatus().finally(() => process.kill(process.pid, "SIGTERM")); }, 1_000);
}
// Log status delivery problems once per outage (with the reason), not on every attempt.
let statusFailures = 0;
function noteStatusDelivery(problem) {
  if (!problem) {
    if (statusFailures >= 3) console.error(`Statut de nouveau transmis au site (après ${statusFailures} échecs).`);
    statusFailures = 0;
    return;
  }
  statusFailures += 1;
  // A single miss happens while the site restarts: only report from the third one in a row.
  if (statusFailures === 3) console.error(`Envoi du statut impossible : ${problem}. Le bot continue ; le site affichera un état ancien jusqu'au retour.`);
}
record("started");
if (serves("fisc")) recoverBlackjackGames();

let settings = {}; // { [guildId]: BotSettings }
// Rôles staff FWU (par ID) dont un mute au clic droit n'est pas annulé faute de palier (décision 128).
function nativeStaffRoleIds(guild) {
  let adminPlus = null;
  try { adminPlus = getAdminPlusRoleId(guild.id); } catch { adminPlus = null; }
  return [settings[guild.id]?.sysPlus?.roleId ?? null, adminPlus];
}

let syncEtag = null;
async function sync() {
  try {
    // Réglages inchangés : 304, rien à relire (synchro toutes les 20 s, décision 117).
    const res = await fetch(API, { headers: { ...AUTH, ...(syncEtag ? { "If-None-Match": syncEtag } : {}) }, signal: AbortSignal.timeout(15_000) });
    lastSync = new Date().toISOString();
    if (res.status === 304) return; // rien de neuf : pas d'événement ni de rapport en plus (rapport toutes les 20 s à part)
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    settings = (await res.json()).guilds ?? {};
    syncEtag = res.headers.get("etag");
    record("sync_ok");
  } catch {
    syncEtag = null;
    record("sync_error");
  }
  await reportStatus();
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hasWord = (text, w) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(w)}($|[^\\p{L}\\p{N}])`, "u").test(text);
const fill = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
const noMentions = { parse: ["users"] };
const ECONOMY_V4_COMMANDS = new Set(["pnd", "pnd-add", "pnd-remove", "pnd-history", "pnd-audit", "balance", "daily", "pay", "shop", "buy", "inventory", "leaderboard"]);

function auditLog(guild, settingsForGuild, title, description, color = 0xe21d2f) {
  if (!guild || isLogsHub(guild.id)) return;
  const embed = systemLogEmbed({ title, description: `Serveur source : **${guild.name}** (\`${guild.id}\`)\n${description}`, color });
  // sendCentralLog routes to the isolated Logs Hub and, when configured, the
  // legacy local channel. Keep one call so events are never duplicated.
  void sendCentralLog(guild, settingsForGuild, embed).catch(() => record("central_log_error"));
  notifyAstreinte(guild, title, description);
}

// Astreinte (/garde astreinte) : les alertes de sécurité partent aussi en message privé aux SYS+ d'astreinte.
const SECURITY_ALERT = /raid|nuke|anti-largage|relais|piège|phishing|verrouillage|panic|urgence|quarantaine automatique/i;
const astreinteLastDm = new Map();
function notifyAstreinte(guild, title, description) {
  if (!SECURITY_ALERT.test(String(title)) || !client?.isReady?.()) return;
  for (const memberId of astreinteMembers(guild.id)) {
    const k = `${guild.id}:${memberId}`;
    if (Date.now() - (astreinteLastDm.get(k) ?? 0) < 60_000) continue;
    astreinteLastDm.set(k, Date.now());
    void client.users.fetch(memberId).then((user) => user.send({ content: `📟 **Astreinte — ${guild.name}**\n${title}\n${String(description).slice(0, 1500)}`, allowedMentions: { parse: [] } })).catch(() => {});
  }
}

// Text exactly as the member typed it ("+ban"), before the routing rewrites it to "=ban".
const typedContent = new WeakMap();

function auditPrefixUsage(message, category) {
  const typed = typedContent.get(message) ?? `${OWN_PREFIX ?? "="}${String(message.content ?? "").trim().replace(/^=/, "")}`;
  const command = String(typed).trim().split(/\s+/, 1)[0].slice(0, 40);
  void logCommandUsage({ guildId: message.guild.id, userId: message.author.id, bot: RUNTIME.profile, command, outcome: "ok", detail: category });
  auditLog(message.guild, settings[message.guild.id], `⚙️ ${category} — commande utilisée`,
    `Membre : <@${message.author.id}>\nCommande : \`${command}\`\nSalon : <#${message.channel.id}>`);
}

function auditSlashUsage(interaction, category) {
  if (!interaction.guildId || !interaction.guild) return;
  let action = "interaction de panneau";
  if (interaction.isChatInputCommand()) {
    let subcommand = "";
    try { subcommand = interaction.options.getSubcommand(false) ?? ""; } catch { /* no subcommand */ }
    action = `/${interaction.commandName}${subcommand ? ` ${subcommand}` : ""}`;
  } else if (interaction.isButton?.()) action = "bouton de panneau";
  else if (interaction.isStringSelectMenu?.() || interaction.isUserSelectMenu?.() || interaction.isRoleSelectMenu?.() || interaction.isChannelSelectMenu?.()) action = "menu de panneau";
  void logCommandUsage({ guildId: interaction.guildId, userId: interaction.user.id, bot: RUNTIME.profile, command: action.slice(0, 60), outcome: "ok", detail: category });
  auditLog(interaction.guild, settings[interaction.guildId], `⚙️ ${category} — action effectuée`,
    `Membre : <@${interaction.user.id}>\nAction : \`${action}\`\nSalon : ${interaction.channelId ? `<#${interaction.channelId}>` : "inconnu"}`);
}

// Nobody can touch the OWNER, whatever the path (commands, panels, jobs, automatic protections).
installOwnerShield({ report: () => record("owner_shield_blocked") });
// Thème noir et blanc : embeds en niveaux de gris, boutons colorés en gris, pour tout message sortant.
installMonochromeTheme();
// BLR : aucun chemin du bot ne peut donner un rôle au-dessus du rôle membre à un membre BLR.
installBlrShield({ report: () => record("blr_blocked") });
// Refus : bouton « En savoir plus » vers le guide des permissions (/pourquoi).
enableLearnMore((path) => `${LEARN_MORE_PREFIX}${String(path ?? "").slice(0, 80)}`);
const guardReport = (guild, { title, description, color }) => sendCentralLog(guild, settings[guild.id], systemLogEmbed({ category: "security", title, description, color }));
const automod = createAutomod({ report: guardReport, record: (code) => record(code) });
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildMessageReactions, GatewayIntentBits.GuildInvites, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration, GatewayIntentBits.GuildWebhooks, GatewayIntentBits.DirectMessages, GatewayIntentBits.AutoModerationExecution, GatewayIntentBits.GuildIntegrations],
  partials: [Partials.Channel, Partials.Message, Partials.Reaction],
});

let activityReporting = false;
let activitySnapshotReported = false;
/** Classement XP et activité pour le site : un instantané borné par serveur (format du 25/11/2026). */
async function reportActivity() {
  if (activityReporting || !client.isReady()) return;
  activityReporting = true;
  try {
    const guilds = [...client.guilds.cache.filter((guild) => guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id)).values()];
    const snapshots = [];
    for (const guild of guilds) {
      const usage = await loadCommandUsage(guild.id);
      snapshots.push({ ...buildActivitySnapshot(guild.id, guild), core: buildCoreSnapshot(guild.id), ...(usage ? { usage } : {}) });
    }
    if (!snapshots.length) return;
    const send = (list) => fetch(ACTIVITY_API, {
      method: "POST",
      headers: { ...AUTH, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({ snapshots: list }),
    });
    let res = await send(snapshots);
    // Site pas encore à jour (schéma strict sans « usage ») : on renvoie sans les statistiques.
    if (res.status === 400 && snapshots.some((snapshot) => snapshot.usage)) res = await send(snapshots.map(({ usage: _usage, ...rest }) => rest));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!activitySnapshotReported) {
      activitySnapshotReported = true;
      record("activity_snapshot_ok");
    }
  } catch {
    record("activity_snapshot_error");
  } finally {
    activityReporting = false;
  }
}

let economyReporting = false;
let economySnapshotReported = false;
/**
 * Push a bounded economy mirror for every guild. SQLite remains authoritative;
 * the dashboard only displays these aggregates and never writes them back.
 */
async function reportEconomy() {
  if (economyReporting || !client.isReady()) return;
  economyReporting = true;
  try {
    const snapshots = client.guilds.cache
      .filter((guild) => guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id))
      .map((guild) => economySnapshot(guild.id, guild));
    if (!snapshots.length) return;
    const res = await fetch(ECONOMY_API, {
      method: "POST",
      headers: { ...AUTH, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({ snapshots }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!economySnapshotReported) {
      economySnapshotReported = true;
      record("economy_snapshot_ok");
    }
  } catch {
    record("economy_snapshot_error");
  } finally {
    economyReporting = false;
  }
}

async function clearAiMemory(guildId, userId) {
  const res = await fetch(API, {
    method: "POST",
    headers: { ...AUTH, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ action: "ai-memory-clear", guildId, userId, actorId: userId }),
  });
  if (!res.ok) throw new Error(`AI memory clear failed (${res.status})`);
  return true;
}

async function handleAiMemoryInteraction(interaction) {
  if (!interaction.isChatInputCommand() || interaction.commandName !== "ia") return false;
  if (!interaction.guildId) {
    await interaction.reply({ content: "Cette commande doit être utilisée sur un serveur.", ephemeral: true });
    return true;
  }
  const subcommand = interaction.options.getSubcommand();
  await interaction.deferReply({ ephemeral: true });
  try {
    if (subcommand === "memoire") {
      const enabled = interaction.options.getString("etat", true) === "on";
      if (enabled && settings[interaction.guildId]?.ai?.memoryEnabled !== true) {
        await interaction.editReply("La mémoire IA est désactivée par la configuration du serveur. Ton consentement ne sera pas activé tant que l'équipe ne l'aura pas autorisée.");
        return true;
      }
      setAiMemoryConsent(interaction.guildId, interaction.user.id, enabled);
      if (!enabled) await clearAiMemory(interaction.guildId, interaction.user.id);
      await interaction.editReply(enabled
        ? "✅ Ton consentement est enregistré. Le bot pourra utiliser les 12 derniers messages de contexte, pendant 30 jours maximum. Tu peux désactiver ou effacer ta mémoire à tout moment avec `/ia memoire` ou `/ia oublier`."
        : "🛑 Mémoire désactivée pour toi et historique effacé pour ce serveur.");
      if (interaction.guild) auditLog(interaction.guild, settings[interaction.guildId], enabled ? "🤖 IA — consentement mémoire activé" : "🤖 IA — consentement mémoire retiré", `Membre : <@${interaction.user.id}>`);
      return true;
    }
    if (subcommand !== "oublier") return false;
    await clearAiMemory(interaction.guildId, interaction.user.id);
    await interaction.editReply("🧹 Ta mémoire de conversation IA a été effacée pour ce serveur. Ton choix de consentement n'a pas été modifié.");
    if (interaction.guild) auditLog(interaction.guild, settings[interaction.guildId], "🧹 IA — mémoire effacée", `Membre : <@${interaction.user.id}>`);
  } catch {
    await interaction.editReply("❌ Impossible de modifier la mémoire pour le moment. Réessaie plus tard.");
  }
  return true;
}

const recent = new Map(); // anti-spam : `${guild}:${user}` -> timestamps
const guardianBursts = new Map(); // Guardian : fenêtres de risque, sans conservation du contenu
const aiRecent = new Map(); // limite les appels IA par membre et serveur
let recentMessagesSinceCleanup = 0;

function trackGuardianBurst(guildId, userId, now = Date.now()) {
  const key = `${guildId}:${userId}`;
  const active = (guardianBursts.get(key) ?? []).filter((at) => now - at >= 0 && now - at < 10_000);
  active.push(now);
  guardianBursts.set(key, active);
  if (guardianBursts.size > 5_000) {
    for (const [entryKey, timestamps] of guardianBursts) {
      const fresh = timestamps.filter((at) => now - at < 10_000);
      if (fresh.length) guardianBursts.set(entryKey, fresh);
      else guardianBursts.delete(entryKey);
    }
  }
  return active.length;
}

function pruneSpamState(now) {
  if (++recentMessagesSinceCleanup < 500) return;
  recentMessagesSinceCleanup = 0;
  for (const [key, timestamps] of recent) {
    const active = timestamps.filter((at) => now - at < 60_000);
    if (active.length) recent.set(key, active);
    else recent.delete(key);
  }
  for (const [key, timestamps] of guardianBursts) {
    const active = timestamps.filter((at) => now - at < 10_000);
    if (active.length) guardianBursts.set(key, active);
    else guardianBursts.delete(key);
  }
}

/** Réponse à une commande tapée avec le préfixe d'un autre bot. */
function misprefixHint(wrong, content) {
  const args = String(content ?? "").trim().slice(wrong.typedPrefix.length + wrong.word.length).trim();
  const example = `${wrong.correct}${args ? ` ${args}` : ""}`.slice(0, 120).replace(/`/g, "");
  return `ℹ️ \`${wrong.typedPrefix}${wrong.word}\` n'existe pas : cette commande est sur **${BOT_LABEL}**, avec le préfixe \`${OWN_PREFIX}\`. Tape \`${example}\` (liste : \`${OWN_PREFIX}aide\`).`;
}

/** Replies of a prefix command show this bot's prefix instead of the canonical "=". */
// Commandes rangées dans /menu (bots réorganisés) : plus tapables en slash, les réponses le signalent.
// Plus aucune commande réservée au menu (décision OWNER du 05/12) : toutes sont enregistrées.
const MENU_ONLY_COMMANDS = new Set();

function prefixifyMessageReplies(msg, prefix) {
  if (typeof msg.reply !== "function") return;
  // Même couche de réponses que les commandes slash, avec le chemin slash équivalent
  // (sensible → public minimal + dossier ; refus → supprimé après 10 s).
  const words = String(msg.content ?? "").trim().split(/\s+/);
  const slashPath = (SLASH_FOR_PREFIX[(words[0] ?? "").replace(/^=/, "").toLowerCase()] ?? "").split(" ").filter(Boolean);
  const nextWord = /^[a-z-]+$/i.test(words[1] ?? "") ? words[1].toLowerCase() : null;
  installMessageReplyLayer(msg, {
    bot: RUNTIME.profile,
    commandName: slashPath[0] ?? null,
    subcommand: slashPath.slice(1).join(" ") || nextWord,
    targetId: prefixTargetId(msg.content),
    transform: (payload) => menuifyPayload(prefixifyPayload(payload, prefix), MENU_ONLY_COMMANDS),
  });
}

// GUARD anti-nuke: destructive actions in bulk are reverted and their author neutralised.
const antiNuke = createAntiNuke({
  client, report: guardReport, record: (code) => record(code),
  // S5 : chaque attaque bloquée ouvre (ou complète) un incident SYS+.
  onTriggered: async (guild, { executorId, action, outcome }) => {
    // V2 : alerte typée (salon d'alertes + staff de garde) en plus du rapport GUARD.
    void logEvent(guild, settings[guild.id], { category: "security", action: "antinuke", severity: "critical", actorId: executorId, details: `${action} — mesure : ${outcome}`, bot: RUNTIME.profile }).catch(() => record("central_log_error"));
    const result = recordGuardIncident({ guildId: guild.id, botId: client.user.id, kind: "nuke", detail: `${action} par ${executorId}, mesure : ${outcome}` });
    const notice = autoIncidentNotice(result);
    if (notice) await guardReport(guild, { title: "📋 Incident SYS+", description: notice, color: 0xf59e0b });
    // Gel automatique (opt-in) : un compte du staff est peut-être piraté, on suspend les commandes de pouvoir.
    const frozen = await maybeAutoFreeze({ guildId: guild.id, botId: client.user.id, bot: RUNTIME.profile, reason: `${action} par ${executorId}` });
    if (frozen.frozen) await guardReport(guild, { title: "🧊 Gel automatique du staff", description: `Attaque repoussée : le staff est gelé ${frozen.minutes} min (commandes de pouvoir suspendues, l'owner garde tout). \`/sysp degel\` pour lever.`, color: 0x3b82f6 });
  },
});
const guardWatch = (guild) => guild && serves("guard") && guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id);
client.on("channelDelete", (channel) => { if (guardWatch(channel.guild)) void antiNuke.channelDelete(channel).catch(() => record("antinuke_error")); });
client.on("roleDelete", (role) => { if (guardWatch(role.guild)) void antiNuke.roleDelete(role).catch(() => record("antinuke_error")); });
client.on("guildBanAdd", (ban) => { if (guardWatch(ban.guild)) void antiNuke.ban(ban).catch(() => record("antinuke_error")); });
client.on("guildMemberRemove", async (member) => { if (guardWatch(member.guild)) void antiNuke.memberRemove(member).catch(() => record("antinuke_error")); });
client.on("webhooksUpdate", (channel) => { if (guardWatch(channel.guild)) void antiNuke.webhooksUpdate(channel).catch(() => record("antinuke_error")); });
// V2 GUARD : webhook créé hors écosystème → signalé ; dérive de permissions d'un rôle → alerte typée.
client.on("webhooksUpdate", (channel) => { if (guardWatch(channel.guild)) void handleWebhookCreated(channel, { settings: settings[channel.guild.id], trustedIds: new Set([client.user?.id, ...fwuBotIds()].filter(Boolean)), untrusted: guardLockdown(channel.guild) }).catch(() => record("antinuke_error")); });
// Rôles perso (espace membres) : jamais de permission, état restauré si la protection est active.
client.on("roleUpdate", (oldRole, newRole) => { if (serves("suckme") && guildAllowed(newRole.guild?.id, ALLOWED_GUILDS)) void enforcePersonalRole(newRole, { record }).catch(() => record("personal_role_restore_error")); });
client.on("guildMemberUpdate", (oldMember, newMember) => { if (serves("suckme") && guildAllowed(newMember.guild?.id, ALLOWED_GUILDS)) void restoreOwnerRole(oldMember, newMember, { record }).catch(() => record("personal_role_restore_error")); });
// Tag du serveur : Discord signale le changement de tag par une mise à jour du compte.
client.on("userUpdate", (_oldUser, newUser) => {
  if (!serves("suckme")) return;
  for (const guild of client.guilds.cache.values()) {
    if (!guildAllowed(guild.id, ALLOWED_GUILDS)) continue;
    const member = guild.members.cache.get(newUser.id);
    if (member) void syncServerTagRole(member, { settings: settings[guild.id] }).then((r) => { if (r) record(`server_tag_${r}`); }).catch(() => record("server_tag_error"));
  }
});
client.on("guildMemberAdd", (member) => { if (serves("suckme") && guildAllowed(member.guild?.id, ALLOWED_GUILDS)) void syncServerTagRole(member, { settings: settings[member.guild.id] }).catch(() => record("server_tag_error")); });
client.on("roleUpdate", (oldRole, newRole) => { if (guardWatch(newRole.guild)) void handleRoleDrift(oldRole, newRole, { settings: settings[newRole.guild.id], untrusted: guardLockdown(newRole.guild) }).catch(() => record("antinuke_error")); });
client.on("guildMemberAdd", (member) => {
  if (!guardWatch(member.guild)) return;
  void recordJoinForRaid(member, { settings: settings[member.guild.id] }).catch(() => record("guild_guard_error"));
  if (member.user?.bot && !fwuBotIds().has(member.id)) void handleBotAdded(member, { settings: settings[member.guild.id], untrusted: guardLockdown(member.guild) }).catch(() => record("guild_guard_error"));
  if (guardWatch(member.guild)) { recordFlow(member.guild.id, "join"); reportFlow(member.guild); }
  // Contournement de ban : compte récent avec le pseudo ou l'avatar d'un banni.
  void cachedBans(member.guild).then((bans) => {
    const hit = matchBanEvader(member, bans);
    if (!hit) return;
    record("ban_evader_suspected");
    auditLog(member.guild, settings[member.guild.id], "🚩 Contournement de ban possible", `<@${member.id}> (compte créé <t:${Math.floor(member.user.createdTimestamp / 1000)}:R>) a ${hit.reason} que le banni **${String(hit.ban.username).replace(/[*_`~|]/g, "")}** (\`${hit.ban.id}\`).\nÀ vérifier : \`/garde enquete\`, puis \`/quarantaine\` si besoin.`, 0xef4444);
  }).catch(() => {});
});
// AutoMod natif : un lien de phishing bloqué → l'auteur part en quarantaine (compte probablement piraté).
client.on("autoModerationActionExecution", (execution) => {
  if (!guardWatch(execution.guild) || execution.action?.type !== 1) return;
  void (async () => {
    const rule = execution.autoModerationRule ?? await execution.guild.autoModerationRules.fetch(execution.ruleId).catch(() => null);
    if (!isPhishingExecution(execution, rule?.name)) return;
    const member = execution.member ?? await execution.guild.members.fetch(execution.userId).catch(() => null);
    if (!member || member.permissions.has(PermissionFlagsBits.ManageMessages)) return;
    const result = await quarantineMember(execution.guild, member, { reason: "Lien de phishing bloqué par l'AutoMod (compte peut-être piraté)", actorId: client.user.id, settings: settings[execution.guild.id] });
    record(result.ok ? "phishing_quarantine" : "guild_guard_error");
    if (result.ok) auditLog(execution.guild, settings[execution.guild.id], "🎣 Phishing : auteur en quarantaine", `<@${member.id}> a tenté de poster un lien de phishing (bloqué par Discord). Il est en quarantaine : son compte est peut-être piraté.\n\`/quarantaine retirer\` quand c'est réglé.`, 0xef4444);
  })().catch(() => record("guild_guard_error"));
});
client.on("guildMemberUpdate", (oldMember, newMember) => {
  if (IS_FWU && guildAllowed(newMember.guild.id, ALLOWED_GUILDS) && !isLogsHub(newMember.guild.id)) void handleBoost(oldMember, newMember, { grant: grantPnd }).catch(() => record("fwu_plus_error"));
});
client.on("guildMemberRemove", (member) => {
  if (!guardWatch(member.guild)) return;
  recordFlow(member.guild.id, "leave");
  reportFlow(member.guild);
});
// Arrivées / départs anormaux : alerte (jamais de sanction), une par heure et par type.
function reportFlow(guild) {
  try {
    for (const alert of checkFlow(guild.id)) {
      record("member_flow_abnormal");
      auditLog(guild, settings[guild.id], alert.kind === "joins" ? "📈 Arrivées anormales" : "📉 Départs anormaux",
        `${alert.count} ${alert.kind === "joins" ? "arrivées" : "départs"} cette heure-ci, contre ${alert.baseline} d'habitude à la même heure.${alert.kind === "joins" ? "\nSi c'est un raid : \`/raid on\` puis \`/raid purge\`." : "\nVérifie qu'il n'y a pas de purge ou de problème dans un salon."}`, 0xf59e0b);
    }
  } catch { record("guild_guard_error"); }
}
client.on("guildIntegrationsUpdate", (guild) => {
  if (!guardWatch(guild)) return;
  record("integration_changed");
  auditLog(guild, settings[guild.id], "🔌 Intégrations du serveur modifiées", "Une intégration (application, bot, webhook d'abonnement) a été ajoutée, modifiée ou retirée. Vérifie dans Paramètres du serveur → Intégrations que c'est voulu.", 0xf59e0b);
});

// A prefix command runs on behalf of its author, like a slash command: the OWNER shield's
// rank rule (owner-shield.js) then applies to "+ban", "=rank"… exactly as to their slash form.
client.on("messageCreate", (msg) => (
  !msg.author?.bot && msg.guild && parsePrefixedMessage(msg.content, BOT_PREFIXES)
    ? runAsActor(msg.author.id, () => handleMessageCreate(msg))
    : handleMessageCreate(msg)
));

async function handleMessageCreate(msg) {
  // Modmail: a private message to SUCK ME (or to FWU when it runs alone) goes to the staff.
  if (!msg.guild && !msg.author.bot && (RUNTIME.profile === "suckme" || (IS_FWU && serves("suckme")))) {
    void handleModmailDm(msg, { client, guildAllowed: (id) => guildAllowed(id, ALLOWED_GUILDS) && !isLogsHub(id) }).catch(() => record("modmail_error"));
    return;
  }
  if (msg.author.bot || !msg.guild) return;
  // Defense in depth: a guild outside the allowlist is ignored even while the
  // leave request is still in flight.
  if (!guildAllowed(msg.guild.id, ALLOWED_GUILDS) || isLogsHub(msg.guild.id)) return;
  const s = settings[msg.guild.id];
  // Suivi des tickets (dates seulement) : un seul processus, celui qui porte les tickets.
  if (carriesDomain("dispatch")) {
    try { noteTicketMessage({ guildId: msg.guild.id, channelId: msg.channelId, authorId: msg.author.id, isStaff: isTicketStaff(msg.member, s) }); } catch { record("ticket_followup_error"); }
  }
  // Command routing: a prefix command is answered only by the bot that owns it,
  // read with that bot's own prefix ("+ban" on GUARD, ";mv" on FDPDLAVOC…).
  // The handlers parse the canonical "=" form: the content is rewritten once here.
  // Passive checks (anti-spam, Guardian…) still follow the domain leases.
  const prefixed = parsePrefixedMessage(msg.content, BOT_PREFIXES);
  // Monobot : le processus unique répond à tous les préfixes de domaine.
  const commandDomain = prefixCommandDomain({ monobot: MONOBOT, profile: RUNTIME.profile, prefixedOwner: prefixed?.owner ?? null, hosted: hostedList() });
  const ownCommand = Boolean(commandDomain);
  // "=pv" alors que pv est sur FDPDLAVOC (";pv") : seul le bot propriétaire répond,
  // avec la bonne forme, sans exécuter la commande (une commande n'existe que sur son bot).
  if (!prefixed) {
    const wrong = misprefixedCommand(msg.content, BOT_PREFIXES);
    if (wrong && (MONOBOT || wrong.owner === RUNTIME.profile || HOSTED.has(wrong.owner)) && !resolvePrefixCommand(s?.prefixCommands ?? [], `=${String(msg.content).trim().slice(wrong.typedPrefix.length)}`)) {
      const sent = await msg.reply({ content: misprefixHint(wrong, msg.content), allowedMentions: { parse: [], repliedUser: false } }).catch(() => null);
      if (sent?.delete) setTimeout(() => { sent.delete().catch(() => {}); }, 20_000).unref?.();
      record("prefix_hint");
      return;
    }
  }
  if (ownCommand && prefixed.word === "waouf") {
    // Orthographe alternative de =wouaf (même commande).
    prefixed.canonical = `=wouaf${prefixed.canonical.slice("=waouf".length)}`;
  }
  if (ownCommand && SHARED_PREFIX_COMMANDS.includes(prefixed.word)) {
    // "+aide", ";help", "-commandes" : la liste des commandes de CE bot (même rendu que /aide).
    prefixed.canonical = `=aide${prefixed.canonical.slice(prefixed.word.length + 1)}`;
  }
  if (ownCommand) {
    typedContent.set(msg, msg.content);
    msg.content = prefixed.canonical;
    prefixifyMessageReplies(msg, MONOBOT || HOSTED.has(prefixed.owner) ? (BOT_PREFIXES[prefixed.owner] ?? OWN_PREFIX) : OWN_PREFIX);
  }
  const runCmd = (...domains) => ownCommand && domains.includes(commandDomain);
  if (ownCommand) {
    const refusal = await freezeRefusal({ guildId: msg.guild.id, member: msg.member, prefixed: true, settings });
    if (refusal) { await msg.reply({ content: refusal, allowedMentions: { parse: [] } }).catch(() => {}); return; }
    const capabilityStop = capabilityRefusal({ guildId: msg.guild.id, member: msg.member, commandName: prefixed.word, ownerId: parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID) });
    if (capabilityStop) { await msg.reply({ content: capabilityStop, allowedMentions: { parse: [] } }).catch(() => {}); return; }
    const stop = stabilityRefusal({ profile: RUNTIME.profile, command: prefixed.word, userId: msg.author.id });
    if (stop) { await msg.reply({ content: stop, allowedMentions: { parse: [] } }).catch(() => {}); return; }
    // Same hierarchy rule as slash commands ("=dog @x", "=wakeup @x"…), fail closed.
    const hierarchyRefusal = await checkPrefixHierarchy(msg, prefixed.canonical).catch(() => "⛔ Hiérarchie des rôles illisible : action refusée par sécurité.");
    if (hierarchyRefusal) {
      record("hierarchy_refused");
      await msg.reply({ content: hierarchyRefusal, allowedMentions: { parse: [] } }).catch(() => {});
      return;
    }
  }
  if (serves("fwu")) recordAnalyticsMetric(msg.guild.id, "messages");
  // GUARD trap channel: anyone writing there is handled and the message is gone.
  // V2 GUARD : token de bot posté → supprimé et signalé ; salon piège BLR.
  if (serves("guard")) {
    if (await handleTokenLeak(msg, { settings: s }).catch(() => false)) { record("guild_guard_log"); return; }
    const trapped = await springBlrTrap(msg, s).catch(() => null);
    if (trapped) { record("guild_guard_quarantine"); return; }
  }
  if (serves("guard")) {
    const caught = await checkHoneypotMessage(msg, s).catch(() => null);
    if (caught) {
      void guardReport(msg.guild, { title: "🪤 Salon piège", description: caught }).catch(() => {});
      record("guild_guard_quarantine");
      return;
    }
  }
  // GUARD automod: a removed message stops here (no XP, no other processing).
  if (serves("guard") && await automod(msg, s).catch(() => null)) return;
  if (serves("fwu")) void handleLevelMessage(msg, { isCommand: Boolean(prefixed) }).catch(() => record("levels_error"));
  if (serves("guard")) {
  const guardianNow = Date.now();
  const mentionCount = (msg.mentions?.users?.size ?? 0) + (msg.mentions?.roles?.size ?? 0) + (msg.mentions?.everyone ? 1 : 0);
  const linkCount = (String(msg.content ?? "").match(/\bhttps?:\/\/[^\s<>()]+/gi) ?? []).length;
  const guardianRisk = recordGuardianMessageRisk({
    guildId: msg.guild.id,
    userId: msg.author.id,
    messageId: msg.id,
    mentionCount,
    linkCount,
    rapidCount: trackGuardianBurst(msg.guild.id, msg.author.id, guardianNow),
    now: guardianNow,
  });
  if (guardianRisk.review?.created) {
    const signals = guardianRisk.assessment.signals.map((signal) => `${signal.signal} ×${signal.occurrences}`).join(", ");
    auditLog(msg.guild, s, "🛡️ Guardian — dossier à examiner", `Membre : <@${msg.author.id}>\nScore indicatif : **${guardianRisk.assessment.score}/100** (${guardianRisk.assessment.severity})\nSignaux : ${signals}\nDossier : **#${guardianRisk.review.id}**\nAucune sanction automatique n'a été appliquée. Utilise \`=guardian-review list\` pour examiner la file.` , 0xf59e0b);
    record("guardian_review_opened");
  }
  }
  if (runCmd("guard") && await handleGuardianReviewMessage(msg)) return;
  // SUCK ME: keep the staff's sticky message at the bottom of its channel.
  if (serves("suckme")) onStickyChannelMessage(msg, { botUserId: client.user?.id, onError: () => record("sticky_error") });
  // GUARD : salon médias uniquement (texte seul supprimé, fil de commentaires sous chaque média).
  if (serves("fisc")) noteActivity(msg);
  if (serves("guard")) { try { if (await handleMediaOnlyMessage(msg)) return; } catch { record("media_only_error"); } }
  // FDPDLAVOC blind test: an answer in the game channel scores and stops (no-op without a running game).
  try { if (await handleBlindtestMessage(msg)) return; } catch { record("blindtest_error"); }
  // FDPDLAVOC lecture vocale : un message du chat du vocal suivi est lu à voix haute (sans bloquer la suite).
  try { handleTtsMessage(msg); } catch { record("tts_error"); }
  // SUCK ME animation: a number in the counting channel is handled here and stops.
  if (serves("suckme")) {
    try { if (await handleCountingMessage(msg)) return; } catch { record("counting_error"); }
  }
  if (runCmd("suckme") && await handleStaffMemberHistoryMessage(msg, { settings, ownerIds: getPndPrivilegedIds(process.env.PND_OWNER_DISCORD_ID, process.env.PND_COFOUNDER_DISCORD_IDS) })) { auditPrefixUsage(msg, "Historique staff"); return; }
  if (serves("suckme")) void previewGuildAutomationRules(msg.guild, "message_created", msg.id, {
    memberId: msg.author.id,
    memberRoleIds: msg.member?.roles?.cache ? [...msg.member.roles.cache.keys()] : [],
    accountAgeDays: msg.author.createdTimestamp ? Math.max(0, Math.floor((Date.now() - msg.author.createdTimestamp) / 86_400_000)) : null,
    channelId: msg.channelId,
  }, client, record);
  try {
    if (runCmd("guard") && await handleReactionVerificationCommand(msg)) return;
    if (serves("suckme") && await handleWaoufMessage(msg, settings, record)) return;
    if (IS_FWU && !msg.author.bot) { const finished = countChallengeMessage(msg.guild.id, msg.author.id); if (finished) void payChallenge(msg.guild, finished, grantPnd).catch(() => record("fwu_plus_error")); }
    if (serves("suckme") && await handleRansomMessage(msg)) return;
    if (serves("suckme")) void handleCibleMessage(msg).catch(() => record("malus_error"));
    if (serves("suckme") && await handlePatateMessage(msg)) return;
    if (serves("suckme") && await handleMalusMessage(msg, record)) return;
  } catch {
    record("waouf_error");
    return;
  }
  if (serves("guard") && s?.spam?.enabled && shouldApplySpamLimit(msg.member, s.sysPlus?.whitelistRoleId)) {
    if (await enforceMentionFlood(msg, s.spam, s.sysPlus?.whitelistRoleId, record)) return;
    const now = Date.now();
    pruneSpamState(now);
    const key = `${msg.guild.id}:${msg.author.id}`;
    const list = (recent.get(key) ?? []).filter((at) => now - at < s.spam.perSeconds * 1000);
    list.push(now);
    recent.set(key, list);
    if (list.length > s.spam.maxMessages) {
      recent.delete(key);
      try {
        await msg.member?.timeout(s.spam.timeoutMinutes * 60_000, "Anti-spam automatique");
        await msg.channel.send({ content: `🔇 <@${msg.author.id}> mis en sourdine ${s.spam.timeoutMinutes} min pour spam.`, allowedMentions: noMentions });
      } catch {
        record("spam_timeout_error");
      }
      return;
    }
  }
  if (runCmd("guard") && await handleRaidPrefix(msg, s)) { auditPrefixUsage(msg, "Anti-raid"); return; }
  if (runCmd("fdpdlavoc") && await handleMassMessage(msg, s)) { auditPrefixUsage(msg, "Vocal de masse"); return; }
  if (runCmd("guard") && await handleAltMessage(msg)) { auditPrefixUsage(msg, "Doubles comptes"); return; }
  if (runCmd("guard") && await handleGuardPrefixCommand(msg, s, { bot: RUNTIME.profile, record, audit: (title, description, color) => auditLog(msg.guild, s, title, description, color) })) { auditPrefixUsage(msg, "Administration GUARD"); return; }
  if (runCmd("fdpdlavoc") && await handleVoiceMoveCommand(msg, s, { bot: RUNTIME.profile, record, audit: (title, description, color) => auditLog(msg.guild, s, title, description, color) })) { auditPrefixUsage(msg, "Déplacement vocal"); return; }
  try {
    if (runCmd("suckme", "social") && await handleResumeMessage(msg, s)) { auditPrefixUsage(msg, "RESUME"); return; }
    if (runCmd("guard") && await handleBlacklistMessage(msg, s)) { auditPrefixUsage(msg, "Blacklist"); return; }
    if (runCmd("suckme", "event") && await handleLiveMessage(msg, settings, { apiUrl: API, secret: BOT_SYNC_CREDENTIAL })) { auditPrefixUsage(msg, "Alertes LIVE"); return; }
    if (runCmd("suckme") && await handleDmAllMessage(msg, s)) { auditPrefixUsage(msg, "DM ALL"); return; }
    if (runCmd("suckme") && await handleLogsMessage(msg, s)) { auditPrefixUsage(msg, "Journaux"); return; }
  if (runCmd("suckme") && await handleBlrMessage(msg, s)) { auditPrefixUsage(msg, "BLR"); return; }
  if (runCmd("suckme") && await handleTipeuMessage(msg, s)) { auditPrefixUsage(msg, "TIPEU"); return; }
  if (runCmd("suckme") && await handleGuideMessage(msg, s)) { auditPrefixUsage(msg, "Guide"); return; }
  if (runCmd("suckme") && await handleDogCommand(msg, s)) { auditPrefixUsage(msg, "DOG"); return; }
    if (runCmd("suckme") && await handleLocknameMessage(msg, s)) { auditPrefixUsage(msg, "LOCKNAME"); return; }
    if (runCmd("suckme") && await handleKnowledgeMessage(msg)) { auditPrefixUsage(msg, "PND Knowledge"); return; }
    if (runCmd("suckme", "dispatch") && await handleTicketsMessage(msg, s, { apiUrl: API, secret: BOT_SYNC_CREDENTIAL, record })) { auditPrefixUsage(msg, "Tickets"); return; }
    if (runCmd("suckme") && await handleCustomRolesMessage(msg, s)) { auditPrefixUsage(msg, "SYS+ rôles personnalisés"); return; }
    if (runCmd("suckme") && await handleRoleMessage(msg, s)) return;
    if (runCmd("fdpdlavoc") && await handleRadioMessage(msg)) { auditPrefixUsage(msg, "Radio"); return; }
    if (runCmd("fdpdlavoc") && await handleMusicMessage(msg)) { auditPrefixUsage(msg, "Musique"); return; }
    // voice-commands.js serves both FDPDLAVOC (=pv, =access…) and SUCK ME (=menotte, =wakeup…).
    if (runCmd("fdpdlavoc", "suckme") && await handleVoiceMessage(msg, s)) { auditPrefixUsage(msg, "Commandes vocales"); return; }
    if (runCmd("fisc") && await handleEconomyMessage(msg, s)) { auditPrefixUsage(msg, "Économie PND"); return; }
    if (runCmd("fisc", "investplus") && await handleBusinessInvestmentMessage(msg)) { auditPrefixUsage(msg, "Entreprises et investissements"); return; }
    if (runCmd("suckme") && await handlePndIntelligenceMessage(msg, { apiUrl: API, secret: BOT_SYNC_CREDENTIAL, instructions: s?.ai?.instructions ?? "", settings, ownerIds: getPndPrivilegedIds(process.env.PND_OWNER_DISCORD_ID, process.env.PND_COFOUNDER_DISCORD_IDS) })) { auditPrefixUsage(msg, "PND Intelligence"); return; }
    if (runCmd("suckme") && await handleAutomationRulesMessage(msg)) { auditPrefixUsage(msg, "Règles d'automatisation"); return; }
    if (runCmd("suckme", "event", "dispatch", "social") && await handleOrganizationMessage(msg, { settings, ownerIds: getPndPrivilegedIds(process.env.PND_OWNER_DISCORD_ID, process.env.PND_COFOUNDER_DISCORD_IDS) })) { auditPrefixUsage(msg, "Communauté / PND"); return; }
    if (runCmd("suckme", "social") && await handleSocialMessage(msg)) { auditPrefixUsage(msg, "Social"); return; }
    if (runCmd("fisc") && await handleCardsMessage(msg)) { auditPrefixUsage(msg, "Cartes"); return; }
    if (runCmd("suckme", "fisc", "event", "arcade") && await handleGamesMessage(msg, record)) { auditPrefixUsage(msg, "Jeux"); return; }
    if (runCmd("fisc") && await handleCasinoMessage(msg)) { auditPrefixUsage(msg, "PND Casino"); return; }
    if (runCmd("investplus") && await handleInvestPlusMessage(msg)) { auditPrefixUsage(msg, "Invest +"); return; }
    if (runCmd("suckme") && await handleVoicePresenceMessage(msg)) { auditPrefixUsage(msg, "Historique vocal"); return; }
    if (runCmd("suckme") && await handleAutomationMessage(msg, s, { apiUrl: API, secret: BOT_SYNC_CREDENTIAL, record })) { auditPrefixUsage(msg, "Automatisation"); return; }
  } catch { record("voice_error"); return; }
  if (!s) return;
  const text = msg.content.toLowerCase();
  const isMod = msg.member?.permissions.has(PermissionFlagsBits.ManageMessages);

  try {
    // 1. Filtre anti-insultes
    // GUARD acts on the insult; every bot then stops (no keyword reply to an insult).
    if (s.filter.enabled && !isMod && s.filter.words.some((w) => hasWord(text, w))) {
      if (!serves("guard")) return;
      if (s.filter.deleteMessage) await msg.delete().catch(() => {});
      if (s.filter.warn) await msg.channel.send({ content: fill(s.filter.warn, { user: `<@${msg.author.id}>` }), allowedMentions: noMentions });
      return;
    }
    const aiMemoryCommand = runCmd("suckme") ? msg.content.trim().match(/^=ia\s+memoire\s+(on|off)$/i) : null;
    if (aiMemoryCommand) {
      const enabled = aiMemoryCommand[1].toLowerCase() === "on";
      if (enabled && s.ai?.memoryEnabled !== true) {
        await msg.reply({ content: "La mémoire IA est désactivée par la configuration du serveur. Demande à l'équipe de l'autoriser d'abord.", allowedMentions: noMentions });
        return;
      }
      try {
        setAiMemoryConsent(msg.guild.id, msg.author.id, enabled);
        if (!enabled) await clearAiMemory(msg.guild.id, msg.author.id);
        await msg.reply({ content: enabled ? "✅ Ton consentement mémoire est activé. 12 messages maximum, 30 jours de rétention." : "🛑 Mémoire désactivée pour toi et historique effacé.", allowedMentions: noMentions });
        auditLog(msg.guild, s, enabled ? "🤖 IA — consentement mémoire activé" : "🤖 IA — consentement mémoire retiré", `Membre : <@${msg.author.id}>`);
      } catch {
        await msg.reply({ content: "❌ Impossible de modifier ta mémoire pour le moment.", allowedMentions: noMentions });
      }
      return;
    }
    if (runCmd("suckme") && /^=ia\s+oublier$/i.test(msg.content.trim())) {
      try {
        await clearAiMemory(msg.guild.id, msg.author.id);
        await msg.reply({ content: "🧹 Ta mémoire de conversation IA a été effacée pour ce serveur. Ton consentement n'a pas été modifié.", allowedMentions: noMentions });
        auditLog(msg.guild, s, "🧹 IA — mémoire effacée", `Membre : <@${msg.author.id}>`);
      } catch {
        await msg.reply({ content: "❌ Impossible d'effacer la mémoire pour le moment. Réessaie plus tard.", allowedMentions: noMentions });
      }
      return;
    }
    // SYS+ commands are evaluated before user-defined prefix commands.
    if (runCmd("fwu") && await handleSysPlusMessage(msg, s, { apiUrl: API, secret: BOT_SYNC_CREDENTIAL, record, audit: async (guild, title, description) => auditLog(guild, settings[guild.id], title, description) })) return;
    // Dashboard prefix commands: SUCK ME answers them, with its own prefix.
    const customPrefix = MONOBOT ? BOT_PREFIXES.suckme : OWN_PREFIX;
    if ((RUNTIME.profile === "suckme" || MONOBOT) && customPrefix && String(msg.content).trim().startsWith(customPrefix)) {
      const canonical = `=${String(msg.content).trim().slice(customPrefix.length)}`;
      const command = resolvePrefixCommand(s.prefixCommands ?? [], canonical, msg.member?.permissions.bitfield.toString() ?? "0");
      if (command) {
        await msg.reply({ content: command.content, allowedMentions: { parse: [], repliedUser: false } });
        return;
      }
    }
    // V2 : toute autre commande slash de ce bot fonctionne avec son préfixe (pont générique).
    if (ownCommand && await runPrefixAsSlash(msg, {
      catalogue: [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS],
      ownsCommand: (name) => name === "aide" || (MONOBOT ? BOT_PROFILE_IDS.some((profile) => isBridgedPrefixCommand(profile, name)) : [RUNTIME.profile, ...HOSTED].some((profile) => isBridgedPrefixCommand(profile, name))),
      dispatch: (fake) => { client.emit("interactionCreate", fake); },
      prefix: (MONOBOT || HOSTED.has(prefixed.owner) ? BOT_PREFIXES[prefixed.owner] : OWN_PREFIX) ?? "=",
    }).catch(() => false)) { auditPrefixUsage(msg, "Commande slash en préfixe"); return; }
    // AI mentions and keywords: FWU answers alone, never to another bot's command.
    if (!serves("fwu") || prefixed) return;
    // 3. IA quand on mentionne le bot
    if (s.ai.enabled && msg.mentions.users.has(client.user.id)) {
      const prompt = msg.content.replace(/<@!?\d+>/g, "").trim().slice(0, 1500);
      if (!prompt) return;
      const aiKey = `${msg.guild.id}:${msg.author.id}`;
      const now = Date.now();
      const attempts = (aiRecent.get(aiKey) ?? []).filter((time) => now - time < 60_000);
      if (attempts.length >= 5) {
        await msg.reply({ content: "Tu as atteint la limite de 5 demandes IA par minute. Réessaie un peu plus tard.", allowedMentions: noMentions });
        return;
      }
      attempts.push(now);
      aiRecent.set(aiKey, attempts);
      if (aiRecent.size > 5_000) {
        for (const [key, values] of aiRecent) {
          const active = values.filter((time) => now - time < 60_000);
          if (active.length) aiRecent.set(key, active); else aiRecent.delete(key);
        }
      }
      await msg.channel.sendTyping();
      let reply;
      try {
        const res = await fetch(API, {
          method: "POST",
          headers: { ...AUTH, "Content-Type": "application/json" },
          signal: AbortSignal.timeout(30_000),
          body: JSON.stringify({
            action: "ai-reply",
            prompt,
            instructions: s.ai.instructions ?? "",
            author: msg.member?.displayName ?? msg.author.username,
            guildId: msg.guild.id,
            userId: msg.author.id,
            memoryEnabled: canUseAiMemory(s.ai.memoryEnabled === true, hasAiMemoryConsent(msg.guild.id, msg.author.id)),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (typeof data.reply === "string" && data.reply.trim()) recordAiUsage("chat");
        reply = typeof data.reply === "string" && data.reply.trim()
          ? data.reply.trim()
          : describePndAiFailure(res.status, data, "chat");
      } catch (error) {
        reply = error?.name === "TimeoutError" || error?.name === "AbortError"
          ? "La réponse IA prend trop de temps. Réessaie dans un instant."
          : "Le service IA est momentanément inaccessible. Réessaie plus tard.";
      }
      if (reply.length > 1900) reply = `${reply.slice(0, 1890)}…`;
      await msg.reply({ content: reply, allowedMentions: { parse: [], repliedUser: true } });
      auditLog(msg.guild, s, "🤖 IA — demande traitée", `Membre : <@${msg.author.id}>\nCanal : <#${msg.channel.id}>\nMémoire : ${canUseAiMemory(s.ai.memoryEnabled === true, hasAiMemoryConsent(msg.guild.id, msg.author.id)) ? "consentie" : "désactivée"}`);
      return;
    }
    // 4. Mots-clés
    for (const k of s.keywords) {
      if (k.exact ? text.trim() === k.trigger : hasWord(text, k.trigger)) {
        await msg.reply({ content: k.response, allowedMentions: { parse: [] } });
        return;
      }
    }
  } catch {
    record("message_error");
  }
}

const ghostPing = (before, after = null) => {
  const guild = before?.guild;
  if (!serves("guard") || !guild || !guildAllowed(guild.id, ALLOWED_GUILDS) || isLogsHub(guild.id)) return;
  void handleGhostPing(before, after, { record, sendLog: async (text) => auditLog(guild, settings[guild.id], "👻 Mention fantôme", text, 0xf59e0b) }).catch(() => record("ghost_ping_error"));
};
client.on("messageDelete", (message) => {
  const guild = message.guild;
  ghostPing(message);
  // Bot principal : /snipe (mémoire seulement, 10 min).
  if (serves("fwu") && guild && guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id)) { try { rememberDeleted(message); } catch { /* sans effet */ } }
  if (serves("suckme") && guild && guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id)) {
    void handleCountingDelete(message).catch(() => record("counting_error"));
  }
  if (!serves("fwu") || !guild || !guildAllowed(guild.id, ALLOWED_GUILDS) || message.author?.bot) return;
  auditLog(guild, settings[guild.id], "🗑️ Message supprimé", `Auteur : ${message.author ? `<@${message.author.id}>` : "inconnu"}\nSalon : <#${message.channelId}>\nContenu non enregistré pour préserver la confidentialité.` , 0xef4444);
});
client.on("messageDeleteBulk", (messages) => {
  const first = messages.first();
  const guild = first?.guild;
  if (!serves("fwu") || !guild || !guildAllowed(guild.id, ALLOWED_GUILDS)) return;
  auditLog(guild, settings[guild.id], "🧹 Suppression groupée de messages", `Salon : <#${first.channelId}>\nNombre de messages : **${messages.size}**\nAucun contenu n'est enregistré.`, 0xef4444);
});

client.on("messageReactionAdd", async (reaction, user) => {
  try {
    const guildId = reaction.message.guildId ?? reaction.message.guild?.id;
    if (guildId && (!guildAllowed(guildId, ALLOWED_GUILDS) || isLogsHub(guildId))) return;
    if (guildId && serves("suckme")) void handleStarboardReaction(reaction, user).catch(() => record("starboard_error"));
    if (guildId && serves("suckme")) void handleFlagReaction(reaction, user, { apiUrl: API, secret: BOT_SYNC_CREDENTIAL }).catch(() => record("flag_translate_error"));
    if (!serves("guard")) return;
    await handleReactionVerificationReaction(reaction, user);
  } catch {
    record("verification_reaction_error");
  }
});
client.on("messageReactionRemove", (reaction, user) => {
  const guildId = reaction.message?.guildId ?? reaction.message?.guild?.id;
  if (!guildId || !guildAllowed(guildId, ALLOWED_GUILDS) || isLogsHub(guildId) || !serves("suckme")) return;
  void handleStarboardReaction(reaction, user).catch(() => record("starboard_error"));
});

client.on("inviteCreate", (invite) => {
  if (!serves("fwu") || !guildAllowed(invite.guild?.id, ALLOWED_GUILDS) || isLogsHub(invite.guild.id)) return;
  recordInviteLifecycle(invite, "create");
  auditLog(invite.guild, settings[invite.guild.id], "🔗 Invitation créée", `Code : \`${invite.code}\`\nCréateur : ${invite.inviter ? `<@${invite.inviter.id}>` : "inconnu"}\nSalon : ${invite.channel ? `<#${invite.channel.id}>` : "inconnu"}`);
});
client.on("inviteDelete", (invite) => {
  if (!serves("fwu") || !guildAllowed(invite.guild?.id, ALLOWED_GUILDS) || isLogsHub(invite.guild.id)) return;
  recordInviteLifecycle(invite, "delete");
  auditLog(invite.guild, settings[invite.guild.id], "🗑️ Invitation supprimée", `Code : \`${invite.code}\``);
});

/** Split mode only: let GUARD act first, then check the newcomer is still welcome. */
async function guildGuardCleared(member, guildSettings) {
  if (!guildSettings?.guildGuard?.enabled || member.user?.bot) return true;
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  const fresh = await member.guild.members.fetch({ user: member.id, force: true }).catch((error) => (error?.code === 10007 ? null : member));
  if (!fresh) return false;
  const quarantineRoleId = guildSettings.guildGuard.quarantineRoleId;
  return !(quarantineRoleId && fresh.roles?.cache?.has?.(quarantineRoleId));
}

client.on("guildMemberAdd", async (member) => {
  if (!guildAllowed(member.guild.id, ALLOWED_GUILDS)) return;
  // Retour d'un membre BLR parti : état BLR remis depuis la base.
  if (serves("suckme") && !isLogsHub(member.guild.id)) void handleBlrMemberAdd(member, { record }).catch(() => record("blr_error"));
  const s = settings[member.guild.id];
  const allDomains = gate.servesAll();
  // WET is the network-level sanction registry; confirmed linked accounts are enforced first.
  if (serves("guard") && await enforceWetOnJoin(member, record)) {
    auditLog(member.guild, s, "⛔ WET — compte détecté à son arrivée (bannissement tenté)", `Compte : <@${member.id}>\nID : \`${member.id}\` · vérifier l'événement wet_reban_error en cas d'échec`, 0x991b1b);
    return;
  }
  // Blacklisted accounts are banned again before anything else (GUARD owns ban and the blacklist;
  // FWU takes this protection over while GUARD is offline).
  if (serves("guard") && await enforceBlacklistOnJoin(member, record)) {
    auditLog(member.guild, s, "⛔ Blacklist — compte rebanni à son arrivée", `Compte : <@${member.id}>\nID : \`${member.id}\``, 0xef4444);
    return;
  }
  if (!allDomains && !serves("guard") && isBlacklisted(member.guild.id, member.id)) return;
  if (serves("fwu")) recordAnalyticsMetric(member.guild.id, "joins");
  if (serves("suckme")) {
    void previewGuildAutomationRules(member.guild, "member_join", `${member.id}:${member.joinedTimestamp ?? Date.now()}`, buildAutomationEventFromMember(member), client, record);
    void enforceProtectedNickname(member, s).catch(() => record("lockname_reconcile_error"));
  }
  if (serves("fwu")) {
    const invite = await resolveMemberInvite(member.guild);
    try { recordMemberInvite(member.guild.id, member.id, invite); } catch { /* la fiche membre affichera « inconnu » */ }
    const inviteLabel = invite.source === "invite" ? `\nInvitation : ${invite.code} · créée par ${invite.inviterId ? `<@${invite.inviterId}>` : "créateur inconnu"}` : invite.source === "vanity" ? "\nInvitation : URL personnalisée du serveur" : "\nInvitation : attribution inconnue";
    auditLog(member.guild, s, "👋 Arrivée d’un membre", `Membre : <@${member.id}>\nID : \`${member.id}\`${inviteLabel}`, 0x22c55e);
  }
  // GUARD : ressemblance avec un compte banni (alerte au staff, jamais de sanction automatique).
  if (serves("guard") && !isLogsHub(member.guild.id)) void checkAltOnJoin(member, { record, sendLog: (embed) => sendCentralLog(member.guild, s, embed, [s?.moderation?.logChannelId], [], [], { category: "moderation" }) }).catch(() => record("alt_check_error"));
  if (serves("guard") && await handleGuildGuardJoin(member, s?.guildGuard ? { ...s.guildGuard, logs: s.logs } : s?.guildGuard, record)) return;
  // Split mode: GUARD decides in another process. Wait for it, then skip the
  // welcome/automation if GuildGuard kicked or quarantined the newcomer.
  if (!allDomains && !serves("guard") && !(await guildGuardCleared(member, s))) return;
  if (serves("suckme")) await handleAutomationJoin(member, s, record).catch(() => record("automation_error"));
  if (!serves("fwu")) return;
  // Réglage Discord (/accueil) puis site ; envoyé dès l'arrivée, règlement accepté ou non.
  const w = welcomeFor(member.guild.id, s);
  if (!w?.enabled || !w.channelId) return;
  const channel = await member.guild.channels.fetch(w.channelId).catch(() => null);
  if (!channel?.isTextBased()) {
    record("welcome_channel_unavailable");
    return;
  }
  const payload = buildWelcomePayload(member, w);
  if (payload) await channel.send(payload).catch(() => record("welcome_error"));
});

client.on("guildMemberRemove", async (member) => {
  if (!guildAllowed(member.guild.id, ALLOWED_GUILDS)) return;
  if (serves("suckme")) void previewGuildAutomationRules(member.guild, "member_leave", `${member.id}:${Date.now()}`, buildAutomationEventFromMember(member), client, record);
  if (serves("suckme")) void handleTier0Kick(member, { audit: (guild, title, description, color) => auditLog(guild, settings[guild.id], title, description, color), record }).catch(() => record("tier0_error"));
  if (serves("suckme")) void handleNativeKick(member, { audit: (guild, title, description, color) => auditLog(guild, settings[guild.id], title, description, color), record }).catch(() => record("native_quota_error"));
  if (!serves("fwu")) return;
  recordAnalyticsMetric(member.guild.id, "leaves");
  const guildSettings = settings[member.guild.id];
  auditLog(member.guild, guildSettings, "🚪 Départ d’un membre", `Membre : <@${member.id}>\nID : \`${member.id}\``, 0xef4444);
  const departure = buildDeparturePayload(member, welcomeFor(member.guild.id, guildSettings));
  if (!departure) return;
  const channel = await member.guild.channels.fetch(departure.channelId).catch(() => null);
  if (!channel?.isTextBased()) { record("departure_channel_unavailable"); return; }
  await channel.send(departure.payload).catch(() => record("departure_message_error"));
});

client.on("guildMemberUpdate", (oldMember, newMember) => {
  if (!guildAllowed(newMember.guild.id, ALLOWED_GUILDS)) return;
  // BLR : un rôle donné par un autre bot ou à la main est retiré aussitôt (SUCK ME seul agit).
  if (serves("suckme") && !isLogsHub(newMember.guild.id)) void handleBlrMemberUpdate(oldMember, newMember, { settings: settings[newMember.guild.id], record }).catch(() => record("blr_error"));
  const logs = serves("fwu");
  const suckme = serves("suckme");
  const oldTimeout = oldMember.communicationDisabledUntilTimestamp ?? null;
  const newTimeout = newMember.communicationDisabledUntilTimestamp ?? null;
  if (logs && oldTimeout !== newTimeout) {
    if (newTimeout && newTimeout > Date.now()) auditLog(newMember.guild, settings[newMember.guild.id], "⏳ Exclusion temporaire appliquée", `Membre : <@${newMember.id}>\nFin : <t:${Math.floor(newTimeout / 1000)}:R>`, 0xf59e0b);
    else if (oldTimeout && oldTimeout > Date.now()) auditLog(newMember.guild, settings[newMember.guild.id], "⏳ Exclusion temporaire levée", `Membre : <@${newMember.id}>`, 0x22c55e);
  }
  if (serves("suckme")) {
    void handleTier0MemberUpdate(oldMember, newMember, { audit: (guild, title, description, color) => auditLog(guild, settings[guild.id], title, description, color), record })
      .catch(() => record("tier0_error"));
    // Rangs et dérangs : seul le bot décide ; un changement de rôle au clic droit du staff est annulé.
    if (!isLogsHub(newMember.guild.id)) {
      void handleManualRoleUpdate(oldMember, newMember, { audit: (guild, title, description, color) => auditLog(guild, settings[guild.id], title, description, color), record })
        .catch(() => record("manual_role_error"));
      // Exclusion temporaire au clic droit : même quota que la commande du bot.
      void handleNativeTimeout(oldMember, newMember, { audit: (guild, title, description, color) => auditLog(guild, settings[guild.id], title, description, color), record, applyDeps: { staffRoleIds: nativeStaffRoleIds } })
        .catch(() => record("native_quota_error"));
    }
  }
  const nicknameChanged = oldMember.nickname !== newMember.nickname;
  const rolesChanged = oldMember.roles.cache.size !== newMember.roles.cache.size
    || oldMember.roles.cache.some((role) => !newMember.roles.cache.has(role.id));
  if (!nicknameChanged && !rolesChanged) return;
  if (logs && rolesChanged) {
    const added = newMember.roles.cache.filter((role) => !oldMember.roles.cache.has(role.id)).map((role) => role.name);
    const removed = oldMember.roles.cache.filter((role) => !newMember.roles.cache.has(role.id)).map((role) => role.name);
    auditLog(newMember.guild, settings[newMember.guild.id], "🎭 Modification des rôles", `Membre : <@${newMember.id}>\nAjoutés : ${added.join(", ") || "Aucun"}\nRetirés : ${removed.join(", ") || "Aucun"}`);
  }
  if (nicknameChanged && logs) auditLog(newMember.guild, settings[newMember.guild.id], "✏️ Pseudonyme modifié", `Membre : <@${newMember.id}>\nAvant : ${oldMember.nickname || oldMember.user.username}\nAprès : ${newMember.nickname || newMember.user.username}`);
  if (!suckme) return;
  if (nicknameChanged) {
    void enforceProtectedNickname(newMember, settings[newMember.guild.id]).then((restored) => { if (restored) record("lockname_restored"); }).catch(() => record("lockname_restore_error"));
  }
  enforceLeashNickname(newMember, { onConflict: () => record("dog_conflict_paused") })
    .then((restored) => { if (restored) record("dog_nickname_restored"); })
    .catch(() => record("dog_enforcement_error"));
});

db.exec("CREATE TABLE IF NOT EXISTS native_automod_installs (guild_id TEXT PRIMARY KEY, installed_at INTEGER NOT NULL)");
async function installNativeAutomodOnce() {
  const { ensureNativeAutomod } = await import("./guard/native-automod.js");
  for (const guild of client.guilds.cache.values()) {
    if (!guardWatch(guild) || db.prepare("SELECT 1 FROM native_automod_installs WHERE guild_id = ?").get(guild.id)) continue;
    try {
      const staffRoles = [...guild.roles.cache.values()].filter((r) => r.id !== guild.id && r.permissions.has(PermissionFlagsBits.ManageMessages)).map((r) => r.id);
      const result = await ensureNativeAutomod(guild, { exemptRoleIds: staffRoles, reason: "Protection native posée par GUARD" });
      db.prepare("INSERT OR REPLACE INTO native_automod_installs(guild_id, installed_at) VALUES (?, ?)").run(guild.id, Date.now());
      record("native_automod_installed");
      if (result.created.length) auditLog(guild, settings[guild.id], "🛡️ AutoMod natif installé", `Règles appliquées par Discord, même si les bots tombent : ${result.created.join(", ")}.\nLe staff est exempté. Modifiables dans Paramètres du serveur → AutoMod.`, 0x22c55e);
    } catch { record("native_automod_error"); }
  }
}

// Permissions du bot : alerte quand ce bot perd (ou retrouve) une permission dont il a besoin.
const permissionWatch = createPermissionWatch();
function checkOwnPermissions() {
  if (!client?.isReady?.()) return;
  for (const guild of client.guilds.cache.values()) {
    if (!guildAllowed(guild.id, ALLOWED_GUILDS) || isLogsHub(guild.id) || !guild.members.me) continue;
    const change = permissionWatch.check(guild.id, missingPermissions(guild.members.me.permissions, RUNTIME.profile));
    if (!change || (!change.lost.length && !change.regained.length)) continue;
    if (change.lost.length) record("bot_permission_lost");
    auditLog(guild, settings[guild.id], change.lost.length ? `⚠️ ${BOT_LABEL} : permission manquante` : `✅ ${BOT_LABEL} : permissions rétablies`,
      [change.lost.length ? `Manquant : ${change.lost.map(permissionLabel).join(", ")}. Certaines protections ne marchent plus : rends ces permissions à mon rôle.` : null,
        change.regained.length ? `Rétabli : ${change.regained.map(permissionLabel).join(", ")}.` : null].filter(Boolean).join("\n"), change.lost.length ? 0xef4444 : 0x22c55e);
  }
}
setInterval(guardedJob("permission_check_error", checkOwnPermissions, (code) => record(code)), 10 * 60_000).unref?.();
// Accès vocaux temporaires (/access durée, décision 122) : retirés à l'échéance, chaque minute.
setInterval(guardedJob("voice_access_expiry_error", () => (client?.isReady?.() ? sweepVoiceAccessExpiries(client) : undefined), (code) => record(code)), 60_000).unref?.();
// Santé du VPS (bot principal seulement, un seul message pour tout le VPS).
const vpsHealthWatch = createHealthWatch();
let lastVpsHealth = null;
function checkVpsHealth() {
  if (!IS_FWU || !client?.isReady?.()) return;
  const health = readVpsHealth(process.env.HER_DB_PATH ? pathDirname(process.env.HER_DB_PATH) : process.cwd());
  lastVpsHealth = health;
  const change = vpsHealthWatch(healthProblems(health));
  if (!change) return;
  record(change.recovered ? "vps_health_ok" : "vps_health_warning");
  const guild = relayGuilds()[0];
  if (guild) auditLog(guild, settings[guild.id], change.recovered ? "✅ VPS : tout est revenu à la normale" : "⚠️ VPS : ressources presque épuisées", change.recovered ? "Disque, mémoire et processeur sont de nouveau dans les limites." : change.problems.join("\n"), change.recovered ? 0x22c55e : 0xef4444);
}
const guardedVpsHealth = guardedJob("vps_health_error", checkVpsHealth, (code) => record(code));
setInterval(guardedVpsHealth, 10 * 60_000).unref?.();
setTimeout(guardedVpsHealth, 2 * 60_000).unref?.();
setTimeout(checkOwnPermissions, 90_000).unref?.();

// Relais : quand ce bot couvre GUARD ou SUCK ME tombés, le staff est prévenu et, pour GUARD,
// la vérification des arrivées est durcie jusqu'à son retour (PND_DEGRADED_MODE=off pour ne pas toucher au niveau).
const relayWatcher = createRelayWatcher();
const RELAY_NAMES = { guard: "GUARD", suckme: "SUCK ME" };
const DEGRADED_MODE_ON = String(process.env.PND_DEGRADED_MODE ?? "").trim().toLowerCase() !== "off";
db.exec("CREATE TABLE IF NOT EXISTS relay_degraded (guild_id TEXT PRIMARY KEY, previous_level INTEGER NOT NULL, since INTEGER NOT NULL)");
function relayGuilds() {
  return client.isReady() ? [...client.guilds.cache.values()].filter((guild) => guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id)) : [];
}
async function setDegradedMode(on) {
  if (!DEGRADED_MODE_ON) return;
  for (const guild of relayGuilds()) {
    const saved = db.prepare("SELECT previous_level FROM relay_degraded WHERE guild_id = ?").get(guild.id)?.previous_level;
    const plan = on ? degradedPlan(guild.verificationLevel, saved) : restorePlan(guild.verificationLevel, saved);
    try {
      if (plan.change) await guild.setVerificationLevel(plan.to, on ? "GUARD hors ligne : vérification renforcée" : "GUARD revenu : niveau d'origine");
      if (on && plan.change) db.prepare("INSERT OR REPLACE INTO relay_degraded(guild_id, previous_level, since) VALUES (?, ?, ?)").run(guild.id, plan.previous, Date.now());
      if (!on) db.prepare("DELETE FROM relay_degraded WHERE guild_id = ?").run(guild.id);
      if (plan.change) record(on ? "degraded_mode_on" : "degraded_mode_off");
    } catch { record("degraded_mode_error"); }
  }
}
function watchRelays() {
  if (!client?.isReady?.()) return;
  const { started, stopped } = relayWatcher.update(gate.relayedDomains());
  for (const domain of started) {
    record("relay_takeover");
    for (const guild of relayGuilds()) auditLog(guild, settings[guild.id], `🛟 Relais : ${RELAY_NAMES[domain]} hors ligne`,
      `${BOT_LABEL} assure maintenant ses protections automatiques. Ses commandes ne répondent plus jusqu'à son retour.${domain === "guard" && DEGRADED_MODE_ON ? "\nVérification des arrivées renforcée en attendant." : ""}`, 0xf59e0b);
    if (domain === "guard") void setDegradedMode(true);
  }
  for (const domain of stopped) {
    record("relay_released");
    for (const guild of relayGuilds()) auditLog(guild, settings[guild.id], `✅ Relais terminé : ${RELAY_NAMES[domain]} est revenu`, `${RELAY_NAMES[domain]} a repris ses protections.`, 0x22c55e);
    if (domain === "guard") void setDegradedMode(false);
  }
}

// Anti-largage vocal : plusieurs membres déconnectés du même salon en quelques secondes
// (attaque réseau sur le serveur vocal) → changement de région du salon, alerte au staff.
const VOICE_DROP_GUARD_ON = String(process.env.PND_VOICE_DROP_GUARD ?? "").trim().toLowerCase() !== "off";
const voiceDropGuard = createVoiceDropGuard();
async function handleVoiceDrop(oldState, newState) {
  if (newState.channelId && newState.channelId !== oldState.channelId) voiceDropGuard.join(newState.guild.id, newState.channelId, newState.id);
  if (!oldState.channelId || newState.channelId) return;
  const channel = oldState.channel;
  if (!channel) return;
  const hit = voiceDropGuard.disconnect(oldState.guild.id, channel.id, oldState.id, channel.members.size);
  if (!hit) return;
  const region = nextRegion(channel.rtcRegion ?? null);
  let changed = false;
  try { await channel.setRTCRegion(region, "Anti-largage vocal : déconnexion massive"); changed = true; record("voice_drop_guard"); }
  catch { record("voice_drop_guard_error"); }
  const suspects = hit.suspects.slice(0, 10).map((id) => `<@${id}>`).join(", ") || "aucun";
  auditLog(oldState.guild, settings[oldState.guild.id], "🛡️ Anti-largage vocal",
    `${hit.dropped.length} membres déconnectés de <#${channel.id}> en quelques secondes.\n`
    + (changed ? `Région du salon changée (${region ?? "automatique"}) : tout le monde passe sur un autre serveur vocal.` : "Impossible de changer la région : le bot a-t-il « Gérer les salons » sur ce salon ?")
    + `\nArrivés dans les 2 min avant : ${suspects}.`, 0xf59e0b);
}

client.on("voiceStateUpdate", (oldState, newState) => {
  const guildIdForVoice = newState.guild?.id ?? oldState.guild?.id;
  if (!guildAllowed(guildIdForVoice, ALLOWED_GUILDS) || isLogsHub(guildIdForVoice)) return;
  if (serves("fwu") && (
    oldState.channelId !== newState.channelId
    || oldState.selfMute !== newState.selfMute
    || oldState.serverMute !== newState.serverMute
    || oldState.selfDeaf !== newState.selfDeaf
    || oldState.serverDeaf !== newState.serverDeaf
  )) {
    try { resetWeeklyVoicePresence(guildIdForVoice, newState.id); }
    catch { record("weekly_voice_reset_error"); }
  }
  if (serves("guard") && VOICE_DROP_GUARD_ON) void handleVoiceDrop(oldState, newState).catch(() => record("voice_drop_guard_error"));
  if (serves("fdpdlavoc")) void handleWaitingVoiceState(oldState, newState).catch(() => record("support_waiting_error"));
  const suckme = serves("suckme");
  if (suckme) void handleExileVoiceState(oldState, newState).catch(() => record("malus_error"));
  if (suckme) {
  void trackVoiceStateUpdate(oldState, newState, client).catch(() => record("voice_audit_error"));
  // Rôle 0 % intouchable : micro/casque coupés annulés aussitôt, déplacement forcé ramené (Anti-Move forcé).
  const tier0Audit = (guild, title, description, color) => auditLog(guild, settings[guild.id], title, description, color);
  void handleTier0VoiceState(oldState, newState, { audit: tier0Audit, record })
    .catch(() => { record("tier0_error"); return { isProtected: false }; })
    .then(({ isProtected }) => handleAntiMoveVoiceState(oldState, newState, settings[guildIdForVoice], { force: isProtected }))
    .then((restored) => { if (restored) record("anti_move_restored"); })
    .catch(() => record("anti_move_error"));
  // Micro, casque, déconnexion et déplacement au clic droit : mêmes quotas que les commandes.
  void handleNativeVoiceModeration(oldState, newState, { audit: tier0Audit, record, applyDeps: { staffRoleIds: nativeStaffRoleIds } })
    .catch(() => record("native_quota_error"));
  if (!oldState.channelId && newState.channelId) {
    const details = buildAutomationEventFromMember(newState.member);
    details.channelId = newState.channelId;
    void previewGuildAutomationRules(newState.guild, "voice_join", `voice:${newState.id}:${Date.now()}:join`, details, client, record);
  } else if (oldState.channelId && !newState.channelId) {
    const details = buildAutomationEventFromMember(oldState.member);
    details.channelId = oldState.channelId;
    void previewGuildAutomationRules(oldState.guild ?? newState.guild, "voice_leave", `voice:${newState.id}:${Date.now()}:leave`, details, client, record);
  }
  handleLeashVoiceState(oldState, newState, { onBlocked: (reason) => record(`dog_voice_${reason}`) })
    .then((moved) => { if (moved) record("dog_voice_returned"); })
    .catch(() => record("dog_voice_error"));
  void handleMenotteVoiceState(oldState, newState)
    .then((moved) => { if (moved) record("menotte_voice_returned"); })
    .catch(() => record("menotte_voice_error"));
  }
  if (!serves("fdpdlavoc")) return;
  // Vocal privé : départ de la personne qui l'a rendu privé → permissions d'avant après 45 s.
  try { handlePrivateVoiceOwnerState(oldState, newState, { unlock: unlockPrivateVoiceChannel, record }); } catch { record("pv_reset_error"); }
  const guildId = newState.guild?.id ?? oldState.guild?.id;
  const guildSettings = settings[guildId];
  const logTempVoice = (code) => {
    record(code);
    const guild = newState.guild ?? oldState.guild;
    // Toujours relayé vers le serveur de logs (avant : seulement avec un salon local configuré).
    if (!guild) return;
    const labels = { temp_voice_created: "Salon vocal temporaire créé", temp_voice_deleted: "Salon vocal temporaire supprimé", temp_voice_transferred: "Propriété transférée (propriétaire parti)", temp_voice_error: "Erreur Join-to-Create" };
    void sendCentralLog(guild, guildSettings, systemLogEmbed({
      category: "voice",
      title: `🎙️ Join-to-Create — ${labels[code] ?? code}`,
      description: `Événement : \`${code}\`\nMembre : <@${newState.id}>`,
      color: code === "temp_voice_error" ? 0xef4444 : 0xe21d2f,
    })).catch(() => {});
  };
  void handleVoiceV2State(oldState, newState, guildSettings, logTempVoice)
    .catch(() => logTempVoice("temp_voice_error"));
});

client.on("channelCreate", (channel) => {
  if (!serves("fwu") || !channel.guild || !guildAllowed(channel.guild.id, ALLOWED_GUILDS)) return;
  auditLog(channel.guild, settings[channel.guild.id], "➕ Salon créé", `Salon : **${channel.name}**\nID : \`${channel.id}\`\nType : \`${channel.type}\``);
});
const serializeChannelOverwrites = (channel) => [...(channel.permissionOverwrites?.cache?.values?.() ?? [])]
  .map((o) => ({ id: o.id, type: o.type, allow: o.allow?.bitfield ?? 0n, deny: o.deny?.bitfield ?? 0n }));
client.on("channelUpdate", (oldChannel, newChannel) => {
  if (!serves("fwu") || !newChannel.guild || !guildAllowed(newChannel.guild.id, ALLOWED_GUILDS) || isLogsHub(newChannel.guild.id)) return;
  if (oldChannel.name !== newChannel.name) {
    auditLog(newChannel.guild, settings[newChannel.guild.id], "✏️ Salon renommé", `Salon : <#${newChannel.id}>\nAvant : **${oldChannel.name}**\nAprès : **${newChannel.name}**`);
  }
  const before = serializeChannelOverwrites(oldChannel);
  const after = serializeChannelOverwrites(newChannel);
  const fingerprint = (list) => list.map((o) => `${o.id}:${o.allow}:${o.deny}`).sort().join("|");
  if (fingerprint(before) === fingerprint(after)) return;
  auditLog(newChannel.guild, settings[newChannel.guild.id], "🔐 Permissions d’un salon modifiées", `Salon : <#${newChannel.id}>\nOverwrites : **${before.length}** → **${after.length}**`);
  for (const risk of newlyRiskyOverwrites(before, after, newChannel.guild.id)) {
    record("acl_risk_detected");
    auditLog(newChannel.guild, settings[newChannel.guild.id], "🚨 ACL risquée sur un salon", `Salon : <#${newChannel.id}>\nBénéficiaire : ${risk.everyone ? "@everyone" : `<@${risk.id}>`}\nNouvelles autorisations : **${labelPermissions(risk.added)}**\nAucune correction automatique : vérification humaine requise.`, 0xdc2626);
  }
});
client.on("channelDelete", (channel) => {
  if (channel.guild && !guildAllowed(channel.guild.id, ALLOWED_GUILDS)) return;
  if (channel.guild && serves("fwu")) auditLog(channel.guild, settings[channel.guild.id], "➖ Salon supprimé", `Nom : **${channel.name ?? "inconnu"}**\nID : \`${channel.id}\``);
  // Local memory cleanup is harmless in every process.
  forgetTempVoice(channel.id);
  forgetVoicePanels(channel.id);
  if (serves("fwu")) handleTicketChannelDelete(channel, record);
  if (channel.guild && serves("investplus")) { try { handleInvestPlusChannelDelete(channel); } catch { record("investplus_job_error"); } }
  try { forgetStatChannel(channel.id); } catch { record("stat_channels_error"); }
  try { removeMediaChannel(channel.id); } catch { record("media_only_error"); }
});
client.on("roleCreate", (role) => {
  if (serves("fwu") && guildAllowed(role.guild.id, ALLOWED_GUILDS)) auditLog(role.guild, settings[role.guild.id], "🎭 Rôle créé", `Rôle : **${role.name}**\nID : \`${role.id}\``);
});
client.on("roleDelete", (role) => {
  if (serves("fwu") && guildAllowed(role.guild.id, ALLOWED_GUILDS)) auditLog(role.guild, settings[role.guild.id], "🎭 Rôle supprimé", `Rôle : **${role.name}**\nID : \`${role.id}\``);
});
client.on("roleUpdate", (oldRole, newRole) => {
  if (!serves("fwu") || !guildAllowed(newRole.guild.id, ALLOWED_GUILDS)) return;
  const changed = oldRole.name !== newRole.name || oldRole.color !== newRole.color
    || oldRole.hoist !== newRole.hoist || oldRole.mentionable !== newRole.mentionable
    || oldRole.permissions.bitfield !== newRole.permissions.bitfield;
  if (!changed) return;
  const granted = newlyGrantedDangerous(oldRole.permissions.bitfield, newRole.permissions.bitfield);
  if (granted.length) {
    record("acl_risk_detected");
    auditLog(newRole.guild, settings[newRole.guild.id], "🚨 Permission dangereuse accordée", `Rôle : ${newRole.id === newRole.guild.id ? "@everyone" : `<@&${newRole.id}>`}\nMembres concernés : **${newRole.id === newRole.guild.id ? newRole.guild.memberCount : newRole.members?.size ?? "?"}**\nNouvelles permissions : **${labelPermissions(granted)}**\nAucune correction automatique : vérification humaine requise.`, 0xdc2626);
  }
  auditLog(newRole.guild, settings[newRole.guild.id], "✏️ Rôle modifié", `Rôle : <@&${newRole.id}>\nNom : **${oldRole.name}** → **${newRole.name}**\nPermissions ou affichage modifiés : ${oldRole.permissions.bitfield !== newRole.permissions.bitfield || oldRole.hoist !== newRole.hoist || oldRole.mentionable !== newRole.mentionable ? "oui" : "non"}`);
});
client.on("guildBanAdd", (ban) => {
  forgetBanList(ban.guild.id);
  if (serves("suckme") && guildAllowed(ban.guild.id, ALLOWED_GUILDS)) {
    void handleTier0Ban(ban, { audit: (guild, title, description, color) => auditLog(guild, settings[guild.id], title, description, color), record }).catch(() => record("tier0_error"));
    void handleNativeBan(ban, { audit: (guild, title, description, color) => auditLog(guild, settings[guild.id], title, description, color), record }).catch(() => record("native_quota_error"));
  }
  if (serves("fwu") && guildAllowed(ban.guild.id, ALLOWED_GUILDS)) auditLog(ban.guild, settings[ban.guild.id], "⛔ Membre banni", `Membre : <@${ban.user.id}>\nID : \`${ban.user.id}\`` , 0xef4444);
});
client.on("guildBanRemove", (ban) => {
  forgetBanList(ban.guild.id);
  if (!serves("fwu") || !guildAllowed(ban.guild.id, ALLOWED_GUILDS)) return;
  const stillBlacklisted = isBlacklisted(ban.guild.id, ban.user.id);
  auditLog(ban.guild, settings[ban.guild.id], "✅ Bannissement retiré", `Membre : <@${ban.user.id}>\nID : \`${ban.user.id}\`${stillBlacklisted ? "\n⚠️ Ce compte est toujours **blacklisté** : il sera rebanni s'il revient. Retire-le avec \`/blacklist remove\` si c'est voulu." : ""}` , 0x22c55e);
});
// Reconnected: renew the lease at once, so a backup bot stops relaying without waiting 20 s.
client.on("shardReady", () => tickDomainLease());
client.on("shardResume", () => tickDomainLease());
client.on("guildDelete", (guild) => { forgetGuildTempVoices(guild.id); if (!IS_FWU) tickDomainLease(); });
client.on("messageUpdate", (oldMessage, newMessage) => {
  const guild = newMessage.guild;
  ghostPing(oldMessage, newMessage);
  if (serves("fwu") && guild && guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id)) { try { rememberEdited(oldMessage, newMessage); } catch { /* sans effet */ } }
  if (!serves("fwu") || !guild || !guildAllowed(guild.id, ALLOWED_GUILDS) || isLogsHub(guild.id) || newMessage.author?.bot) return;
  // Embeds unfurling also emit messageUpdate: only log a real text edit. Content is never copied.
  if (oldMessage.partial || oldMessage.content == null || oldMessage.content === newMessage.content) return;
  auditLog(guild, settings[guild.id], "✏️ Message modifié", `Auteur : <@${newMessage.author?.id ?? "inconnu"}>\nSalon : <#${newMessage.channelId}>\nLien : ${newMessage.url ?? "indisponible"}\nContenu non enregistré pour préserver la confidentialité.`);
});
client.on("guildUpdate", (oldGuild, newGuild) => {
  if (!serves("fwu") || !guildAllowed(newGuild.id, ALLOWED_GUILDS) || isLogsHub(newGuild.id)) return;
  const changes = [];
  if (oldGuild.name !== newGuild.name) changes.push(`Nom : **${oldGuild.name}** → **${newGuild.name}**`);
  if (oldGuild.verificationLevel !== newGuild.verificationLevel) changes.push(`Niveau de vérification : ${oldGuild.verificationLevel} → ${newGuild.verificationLevel}`);
  if (oldGuild.explicitContentFilter !== newGuild.explicitContentFilter) changes.push(`Filtre de contenu : ${oldGuild.explicitContentFilter} → ${newGuild.explicitContentFilter}`);
  if (oldGuild.mfaLevel !== newGuild.mfaLevel) changes.push(`2FA modération : ${oldGuild.mfaLevel} → ${newGuild.mfaLevel}`);
  if (oldGuild.vanityURLCode !== newGuild.vanityURLCode) changes.push("URL personnalisée modifiée");
  if (oldGuild.ownerId !== newGuild.ownerId) changes.push(`Propriété transférée : <@${oldGuild.ownerId}> → <@${newGuild.ownerId}>`);
  if (oldGuild.icon !== newGuild.icon) changes.push("Icône modifiée");
  if (!changes.length) return;
  auditLog(newGuild, settings[newGuild.id], "⚙️ Serveur modifié", changes.join("\n"), oldGuild.ownerId !== newGuild.ownerId ? 0xdc2626 : 0xe21d2f);
});
client.on("threadCreate", (thread, newlyCreated) => {
  if (!serves("fwu") || !newlyCreated || !thread.guild || !guildAllowed(thread.guild.id, ALLOWED_GUILDS) || isLogsHub(thread.guild.id)) return;
  auditLog(thread.guild, settings[thread.guild.id], "🧵 Fil créé", `Fil : <#${thread.id}>\nSalon parent : <#${thread.parentId}>\nCréateur : ${thread.ownerId ? `<@${thread.ownerId}>` : "inconnu"}`);
});
client.on("threadDelete", (thread) => {
  if (!serves("fwu") || !thread.guild || !guildAllowed(thread.guild.id, ALLOWED_GUILDS) || isLogsHub(thread.guild.id)) return;
  auditLog(thread.guild, settings[thread.guild.id], "🧵 Fil supprimé", `Nom : **${thread.name ?? "inconnu"}**\nSalon parent : <#${thread.parentId}>`);
});

async function reconcilePvLocks() {
  try {
    const result = await reconcilePrivateVoiceLocks(client, { isAllowedGuild: (gid) => guildAllowed(gid, ALLOWED_GUILDS) && !isLogsHub(gid) });
    if (result.deleted) record("pv_locks_pruned");
    if (result.relocked) record("pv_locks_restored");
    // Aucun vocal privé abandonné ne reste bloqué après un redémarrage.
    await resetAbandonedPrivateVoices(client, { unlock: unlockPrivateVoiceChannel, isAllowedGuild: (gid) => guildAllowed(gid, ALLOWED_GUILDS) && !isLogsHub(gid), record });
  } catch {
    record("pv_reconcile_error");
  }
}

async function reconcileDogLeashes() {
  try {
    const restored = await reconcileLeashedMembers(client);
    if (restored) record("dog_leashes_restored");
  } catch {
    record("dog_reconcile_error");
  }
}

client.once("clientReady", () => {
  // BLR : vérification de tous les BLR au démarrage (rôles donnés pendant une panne), puis
  // expiration automatique (contrôle chaque minute).
  // GUARD : double authentification non exigée → alerte ; sortie automatique du mode raid.
  if (serves("guard")) {
    // Resume durable /unwet jobs after restarts and retry Discord permission/network failures.
    void processPendingWetUnbans(client, { record }).catch(() => record("wet_unban_recovery_error"));
    void processPendingWetBans(client, { record }).catch(() => record("wet_ban_recovery_error"));
    setInterval(() => {
      void processPendingWetUnbans(client, { record }).catch(() => record("wet_unban_recovery_error"));
      void processPendingWetBans(client, { record }).catch(() => record("wet_ban_recovery_error"));
    }, 60_000).unref?.();
    for (const guild of client.guilds.cache.values()) if (guardWatch(guild)) void checkMfa(guild, { settings: settings[guild.id] }).catch(() => {});
    setInterval(() => { void raidAutoExit(client, { getSettings: (guildId) => settings[guildId] }).catch(() => record("guild_guard_error")); }, 60_000).unref?.();
    // AutoMod natif de Discord, posé une seule fois par serveur (jamais recréé si le staff le supprime).
    // PND_NATIVE_AUTOMOD=off pour ne pas le poser.
    if (String(process.env.PND_NATIVE_AUTOMOD ?? "").trim().toLowerCase() !== "off") setTimeout(() => void installNativeAutomodOnce(), 30_000).unref?.();
  }
  if (serves("suckme")) startGuideRefresh({ client, getSettings: (guildId) => settings[guildId], guildIds: () => ALLOWED_GUILDS.filter((guildId) => !isLogsHub(guildId)), record });
  if (serves("suckme")) {
    const blrGuilds = () => ALLOWED_GUILDS.filter((guildId) => !isLogsHub(guildId));
    void sweepBlr(client, { guildIds: blrGuilds(), record }).catch(() => record("blr_error"));
    setInterval(() => { void sweepBlr(client, { guildIds: blrGuilds(), record }).catch(() => record("blr_error")); }, 10 * 60_000).unref?.();
  }
  writeConnectedMarker();
  try { clearGatewayFailures(db, RUNTIME.profile); } catch { /* diagnostic only */ }
  if (!IS_FWU) tickDomainLease();
  // Every FWU bot records its Discord id so GUARD's anti-nuke never targets its siblings.
  try { registerBotIdentity(RUNTIME.profile, client.user.id); } catch { record("bot_identity_error"); }
  // FWU community jobs: voice XP (1 min), reminders (30 s), birthdays (5 min).
  const communityGuilds = () => [...client.guilds.cache.values()].filter((g) => guildAllowed(g.id, ALLOWED_GUILDS) && !isLogsHub(g.id));
  // Statut riche : chaque bot affiche sa propre rotation (réglable dans bots.json).
  startPresence(client, {
    profile: RUNTIME.profile, label: BOT_LABEL, prefix: OWN_PREFIX, guilds: communityGuilds, onError: () => record("presence_error"),
    // Statut qui réagit : mode raid (GUARD), musique en cours (FDPDLAVOC), cagnotte (LE FISC).
    events: () => ({
      maintenance: (globalMaintenanceState() ?? maintenanceState(RUNTIME.profile)) ? ((globalMaintenanceState() ?? maintenanceState(RUNTIME.profile)).message ?? true) : null,
      raidActive: communityGuilds().some((guild) => isRaidActive(guild.id)),
      nowPlaying: serves("fdpdlavoc") ? currentlyPlayingTitle() : null,
      jackpot: serves("fisc") ? communityGuilds().reduce((max, guild) => Math.max(max, Number(jackpotAmount(guild.id) ?? 0)), 0) : null,
    }),
  });
  const descriptionTimer = setInterval(() => { void applyBotDescription(client, RUNTIME.profile).catch(() => record("presence_error")); }, 60_000);
  descriptionTimer.unref?.();
  // One-time automatic configuration (channels, roles, staff ladder) once leases are settled.
  setTimeout(() => {
    void runAutoconfig(communityGuilds(), (domain) => serves(domain) && (IS_FWU ? domain === "fwu" : domain !== "fwu"), { ...communityAutoconfig, ladder: ladderOf, saveLadder }, (guild, line) => {
      console.log(`[autoconfig] ${guild.name} : ${line}`);
      auditLog(guild, settings[guild.id], "⚙️ Configuration automatique", line, 0xe21d2f);
    }).catch(() => record("autoconfig_error"));
  }, 45_000).unref?.();
  setInterval(guardedJob("levels_error", () => (serves("fwu") ? tickVoiceXp(communityGuilds()) : undefined), (code) => record(code)), 60_000).unref?.();
  setInterval(guardedJob("reminders_error", () => (serves("fwu") ? runReminders(client) : undefined), (code) => record(code)), 30_000).unref?.();
  setInterval(() => { if (serves("fwu")) void runBirthdays(communityGuilds()).catch(() => record("birthdays_error")); }, 5 * 60_000).unref?.();
  // SUCK ME: tell the OWNER how the last /maj ended (checked every 2 minutes).
  setInterval(guardedJob("update_announce_error", () => (serves("suckme") ? announceUpdateResult(client) : undefined), (code) => record(code)), 2 * 60_000).unref?.();
  // Politique OWNER (2026-11-30) : aucune mise à jour automatique à 08 h.
  // La commande /maj reste disponible, manuelle et réservée à l'OWNER.
  // SUCK ME animation: question of the day, checked every 5 minutes (Paris time).
  setInterval(() => { if (serves("suckme")) void runQotd(communityGuilds()).catch(() => record("qotd_error")); }, 5 * 60_000).unref?.();
  // LE FISC : récompenses d'invitation (invité resté 7 jours), vérifiées toutes les heures.
  setInterval(() => { if (serves("fisc")) void runInviteRewards(client, { isAllowedGuild: (id) => guildAllowed(id, ALLOWED_GUILDS) && !isLogsHub(id) }).catch(() => record("invite_rewards_error")); }, 60 * 60_000).unref?.();
  // LE FISC : primes sans preneur remboursées après 7 jours.
  setInterval(() => { if (serves("fisc")) { try { expireBounties(); } catch { record("bounty_error"); } } }, 30 * 60_000).unref?.();
  // GUARD : mode nuit planifié (mode lent, verrouillage, anti-raid renforcé), vérifié chaque minute.
  setInterval(() => { if (serves("guard")) void runNightMode(client, { isAllowedGuild: (id) => guildAllowed(id, ALLOWED_GUILDS) && !isLogsHub(id), notify: async (guild, text) => auditLog(guild, settings[guild.id], "🌙 Mode nuit", text) }).catch(() => record("night_mode_error")); }, 60_000).unref?.();
  // SUCK ME : salons compteurs (membres, en vocal, boosts), renommés au plus toutes les 10 minutes.
  setInterval(() => { if (serves("fisc")) void runPndDrops(client, { isAllowedGuild: (id) => guildAllowed(id, ALLOWED_GUILDS) && !isLogsHub(id) }).catch(() => record("drop_error")); }, 60_000).unref?.();
  setInterval(() => { if (serves("suckme")) void runSeniority(client, { isAllowedGuild: (id) => guildAllowed(id, ALLOWED_GUILDS) && !isLogsHub(id), announce: motmAnnounce }).catch(() => record("seniority_error")); }, 60 * 60_000).unref?.();
  setInterval(() => { if (carriesDomain("event")) void runCountdowns(client, { isAllowedGuild: (id) => guildAllowed(id, ALLOWED_GUILDS) && !isLogsHub(id) }).catch(() => record("countdown_error")); }, 60_000).unref?.();
  // /wl temp (décision 109) : la WHITELIST échue est retirée par le bot qui porte /wl.
  setInterval(() => { if (serves("fwu")) void runTemporaryWhitelist(client, { isAllowedGuild: (id) => guildAllowed(id, ALLOWED_GUILDS) && !isLogsHub(id), notify: (guild, title, description) => sendCentralLog(guild, settings[guild.id], systemLogEmbed({ category: "staff", title, description, color: 0xf59e0b })) }).catch(() => record("whitelist_temporary_error")); }, 60_000).unref?.();
  setInterval(() => { if (serves("suckme")) void runTemporarySysPlus(client, { isAllowedGuild: (id) => guildAllowed(id, ALLOWED_GUILDS) && !isLogsHub(id), notify: (guild, title, description, components = []) => sendCentralLog(guild, settings[guild.id], systemLogEmbed({ category: "staff", title, description, color: 0xf59e0b }), [], components) }).catch(() => record("sysplus_temporary_error")); }, 5 * 60_000).unref?.();
  setInterval(() => { if (serves("suckme")) void runStaffRoutine(client, { isAllowedGuild: (id) => guildAllowed(id, ALLOWED_GUILDS) && !isLogsHub(id), getSettings: (id) => settings[id] }).catch(() => record("staff_routine_error")); }, 60 * 60_000).unref?.();
  // Membre du mois : clôture le 1er (heure de Paris), rôles expirés retirés ; contrôle toutes les heures.
  const motmAnnounce = async (guild, channelId, content, winnerId) => {
    const channel = guild.channels.cache.get(channelId) ?? await guild.channels.fetch(channelId).catch(() => null);
    await channel?.send?.({ content, allowedMentions: { users: [winnerId] } });
  };
  setInterval(() => { if (serves("suckme")) void runMemberOfMonth(client, { isAllowedGuild: (id) => guildAllowed(id, ALLOWED_GUILDS) && !isLogsHub(id), announce: motmAnnounce }).catch(() => record("motm_error")); }, 60 * 60_000).unref?.();
  setInterval(() => { if (serves("suckme")) void runStatChannels(client, { isAllowedGuild: (id) => guildAllowed(id, ALLOWED_GUILDS) && !isLogsHub(id) }).catch(() => record("stat_channels_error")); }, 60_000).unref?.();
  // SUCK ME jobs: expired temporary roles and scheduled announcements (every minute).
  setInterval(() => {
    if (!serves("suckme")) return;
    void runTempRoles(client).catch(() => record("suckme_job_error"));
    void runAnnouncements(client).catch(() => record("suckme_job_error"));
    try { runStaffShiftExpiry(); } catch { record("suckme_job_error"); }
    void runMeetingReminders(client).catch(() => record("suckme_job_error"));
  }, 60_000).unref?.();
  // LE FISC: /jeu invitations (2 min), idle players (3 min) and idle hangman games (10 min).
  setInterval(guardedJob("ticket_followup_error", () => (carriesDomain("dispatch") ? runTicketReminders(client, { settingsFor: (id) => settings[id] ?? null, isAllowedGuild: (id) => guildAllowed(id, ALLOWED_GUILDS) && !isLogsHub(id), record }) : undefined), (code) => record(code)), 15 * 60_000).unref?.();
  setInterval(guardedJob("versus_error", () => (serves("fisc") ? runVersusExpiry(client).then(() => announceTournaments(client)) : undefined), (code) => record(code)), 60_000).unref?.();
  // LE FISC jobs: weekly wealth tax and overdue loans (hourly checks).
  setInterval(() => {
    if (!serves("fisc")) return;
    // Independent jobs: a failing wealth tax must not block overdue loan collection (and vice versa).
    try { runWealthTax(communityGuilds().map((g) => g.id)); } catch { record("fisc_job_error"); }
    try { runLoanCollection(); } catch { record("fisc_job_error"); }
    // Équilibre de l'économie (décision 77) : alerte au staff, au plus une fois par jour et par serveur.
    try {
      for (const alert of takeInflationAlerts(communityGuilds().map((g) => g.id))) {
        const guild = client.guilds.cache.get(alert.guildId);
        if (guild) auditLog(guild, settings[guild.id], "📈 Économie — les PND grimpent vite", `${economyText(guild.id)}\n\n${alert.config.enabled ? "Le régulateur freine déjà les gains." : "Active le frein avec `/impots regulateur actif:true` (dans `/menu` de LE FISC)."}`);
      }
    } catch { record("fisc_job_error"); }
  }, 60 * 60_000).unref?.();
  // Invest + jobs: reminders before the due date, then expirations (every 5 minutes).
  setInterval(() => {
    if (!serves("investplus")) return;
    void runInvestPlusJobs(client, { isAllowedGuild: (gid) => guildAllowed(gid, ALLOWED_GUILDS) && !isLogsHub(gid), settingsFor: (gid) => settings[gid] ?? null })
      .catch(() => record("investplus_job_error"));
  }, 5 * 60_000).unref?.();
  // Creator Studio scheduler: publishes due drafts only on allowlisted guilds (MZ stays excluded).
  const studioSender = createClientStudioSender(client, { isAllowedGuild: (gid) => guildAllowed(gid, ALLOWED_GUILDS) && !isLogsHub(gid) });
  // Each scheduled job checks its domain at every tick: exactly one process runs it.
  setInterval(() => {
    if (!serves("suckme")) return;
    try { recoverInterruptedStudioPublishes(); } catch { record("creator_studio_recovery_error"); }
    publishDueDrafts({ sender: studioSender }).catch(() => {});
  }, 60_000).unref?.();
  // Palier 0 : PostgreSQL injoignable sans cache → instantané durable utilisé (au plus un signal / 10 min / serveur).
  const tier0DegradedAt = new Map();
  onTier0Degraded((guildId) => {
    const last = tier0DegradedAt.get(guildId) ?? 0;
    if (Date.now() - last < 600_000) return;
    tier0DegradedAt.set(guildId, Date.now());
    record("tier0_degraded_snapshot");
  });
  for (const guild of client.guilds.cache.values()) {
    if (serves("fwu") && guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id)) {
      void captureGuildInviteSnapshot(guild).then((result) => { if (!result.captured) record("invite_snapshot_unavailable"); }).catch(() => record("invite_snapshot_error"));
    }
    // Rôle 0 % intouchable : repère les membres protégés (utile pour annuler un bannissement).
    if (guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id)) void primeTier0Members(guild).catch(() => record("tier0_error"));
  }
  record("connected");
  if (serves("suckme")) {
    try {
      const recovered = recoverInterruptedAutomationRuns(Date.now());
      if (recovered) record("automation_interrupted_runs_marked_for_review");
    } catch { record("automation_recovery_error"); }
    try {
      const recovered = recoverInterruptedStudioPublishes();
      if (recovered) record("creator_studio_interrupted_publications_marked_for_review");
    } catch { record("creator_studio_recovery_error"); }
  }
  // Analytics counters are buffered in memory per process: every bot flushes its own.
  flushAnalyticsMetrics();
  const analyticsTimer = setInterval(() => flushAnalyticsMetrics(), 60_000);
  analyticsTimer.unref?.();
  if (serves("fwu")) try { if (recoverInterruptedPndIntelligenceActions()) record("pnd_intelligence_interrupted_actions_marked_unknown"); } catch { record("pnd_intelligence_recovery_error"); }
  // Synchronous SQLite call inside a timer: an exception here would be uncaught and stop the process.
  const intelligenceExpiryTimer = setInterval(() => {
    if (!serves("fwu")) return;
    try { expirePendingPndIntelligenceActions(); } catch { record("pnd_intelligence_recovery_error"); }
  }, 60_000);
  intelligenceExpiryTimer.unref?.();
  const guardianRetentionTimer = setInterval(() => {
    if (!serves("guard")) return;
    try { pruneGuardianRiskSignals(); pruneGuardianReviews(); } catch { record("guardian_retention_error"); }
  }, 6 * 60 * 60_000);
  guardianRetentionTimer.unref?.();
  if (serves("guard")) try { pruneGuardianRiskSignals(); pruneGuardianReviews(); } catch { record("guardian_retention_error"); }
  const scheduledAutomationTimer = setInterval(guardedJob("automation_schedule_error", () => {
    if (!serves("suckme")) return;
    return previewScheduledAutomationRules(client, ALLOWED_GUILDS.filter((guildId) => !isLogsHub(guildId)), Date.now(), record);
  }, (code) => record(code)), 60_000);
  scheduledAutomationTimer.unref?.();
  if (serves("suckme")) void previewScheduledAutomationRules(client, ALLOWED_GUILDS.filter((guildId) => !isLogsHub(guildId)), Date.now(), record);
  if (serves("suckme")) try {
    const approximateSessions = reconcileActiveVoiceSessions(client, Date.now(), (guildId) => guildAllowed(guildId, ALLOWED_GUILDS) && !isLogsHub(guildId));
    if (approximateSessions) record("voice_sessions_reconciled");
  } catch {
    record("voice_sessions_reconcile_error");
  }
  if (IS_FWU) {
    const logsGuild = client.guilds.cache.get(LOGS_HUB_GUILD_ID);
    const report = logsGuild ? inspectLogsHub(logsGuild) : { ready: false };
    record(report.ready ? "logs_hub_verified" : "logs_hub_incomplete");
  }
  if (serves("fdpdlavoc")) void reconcileTempVoices(client, record, settings).catch(() => record("temp_voice_reconcile_error"));
  startOrganizationMaintenance(client, ALLOWED_GUILDS.filter((guildId) => !isLogsHub(guildId)), record, () => serves("fwu"));
  startInvestmentMaintenance(client, ALLOWED_GUILDS.filter((guildId) => !isLogsHub(guildId)), record, () => serves("fisc"));
  void enforceGuildAllowlist(client, ALLOWED_GUILDS, record);
  if (IS_FWU) {
    // FWU posts the logs handed over by the dedicated bots (Logs Hub + RESUME).
    let relaying = false;
    let lastRelayWarning = 0;
    const relayTimer = setInterval(() => {
      if (relaying) return;
      relaying = true;
      void (async () => {
        for (const item of takeRelayedLogs(25)) {
          const guild = client.guilds.cache.get(item.guildId);
          if (!guild) { countLostRelayedLogs("serveur_absent"); continue; }
          // Un nouvel essai ne repasse pas par RESUME : il l'a déjà enregistré au premier.
          const delivered = await sendCentralLog(guild, item.hubOnly ? null : settings[guild.id], item.embed, item.hubOnly ? [] : item.fallbackChannelIds, item.components, item.allowedUserIds, { skipObservers: item.attempts > 0 || item.hubOnly === true, archived: true, noQueue: true, category: item.category ?? null, mentionRoleIds: item.mentionRoleIds ?? [] }).catch(() => false);
          if (!delivered) {
            record("central_log_error"); requeueRelayedLog(item);
            const why = lastLogsHubFailure();
            if (why && Date.now() - lastRelayWarning > 60_000) { lastRelayWarning = Date.now(); console.error(`[relais de logs] non livré : ${why.reason}`); }
          }
        }
      })().catch(() => record("log_relay_error")).finally(() => { relaying = false; });
    }, 2_000);
    relayTimer.unref?.();
    const resumeRetentionTimer = setInterval(() => { try { pruneResumeEvents(); } catch { record("resume_retention_error"); } }, 60 * 60_000);
    resumeRetentionTimer.unref?.();
    // Hand-over to FDPDLAVOC: once it holds the voice domain, FWU leaves the voice channels it still occupies.
    const voiceHandoverTimer = setInterval(() => {
      if (serves("fdpdlavoc")) return;
      for (const connection of getVoiceConnections().values()) {
        try { connection.destroy(); record("voice_handed_over"); } catch { record("voice_handover_error"); }
      }
    }, 30_000);
    voiceHandoverTimer.unref?.();
  }

  // Merge the V4 command surface one command at a time. A bulk PUT would wipe
  // commands created from the dashboard (custom commands) or by other tools.
  void registerSlashCommands();
  setInterval(() => {
    if (MONOBOT || !client?.isReady?.()) return;
    const next = currentHostedProfiles(RUNTIME.profile);
    if (!next) return; // base illisible : on garde l'état actuel
    if (next.length === HOSTED.size && next.every((id) => HOSTED.has(id))) return;
    HOSTED = new Set(next);
    console.log(`[flotte] ${BOT_LABEL} héberge : ${next.length ? next.map((id) => BOT_PROFILES[id].label).join(", ") : "aucun bot"}.`);
    void registerSlashCommands();
  }, 5 * 60_000).unref?.();

  void reportStatus();
  if (serves("fisc")) void reportEconomy();
  if (serves("fwu")) void checkLiveAlerts(client, settings, record).catch(() => record("live_alert_feed_error"));
  const liveAlertsTimer = setInterval(() => { if (serves("fwu")) void checkLiveAlerts(client, settings, record).catch(() => record("live_alert_feed_error")); }, 60_000);
  liveAlertsTimer.unref?.();
  const economyTimer = setInterval(() => { if (serves("fisc")) void reportEconomy(); }, 5 * 60_000);
  economyTimer.unref?.();
  if (serves("fwu")) void reportActivity();
  const activityTimer = setInterval(() => { if (serves("fwu")) void reportActivity(); }, 15 * 60_000);
  activityTimer.unref?.();
  const auctionSettlementTimer = setInterval(() => {
    if (!client.isReady() || !serves("fisc")) return;
    void settleExpiredEconomyAuctions(Date.now(), async (transfer) => {
      const guild = await client.guilds.fetch(transfer.guildId);
      return transferEconomyRole(guild, transfer);
    }).then((result) => {
      if (result.sold || result.expired) record("auction_settled");
      if (result.failed) record("auction_settlement_error");
    }).catch(() => record("auction_settlement_error"));
  }, 60_000);
  auctionSettlementTimer.unref?.();
  // GUARD : fin des bans temporaires (reprise par le bot principal si GUARD est arrêté).
  const tempbanTimer = setInterval(() => {
    if (!client.isReady() || !serves("guard")) return;
    void expireTempbans({
      guildFor: (guildId) => (guildAllowed(guildId, ALLOWED_GUILDS) && !isLogsHub(guildId) ? client.guilds.cache.get(guildId) ?? null : null),
      onLifted: (guild, row) => {
        record("tempban_lifted");
        void logEvent(guild, settings[guild.id], { category: "moderation", action: "unban", severity: "notice", targetId: row.user_id, details: `Fin du ban temporaire${row.case_id ? ` (dossier #${row.case_id})` : ""} : débanni automatiquement.`, bot: RUNTIME.profile }).catch(() => {});
      },
      onFailed: (guild, row) => {
        record("tempban_error");
        void logEvent(guild, settings[guild.id], { category: "moderation", action: "unban", severity: "warning", targetId: row.user_id, details: "Ban temporaire arrivé à échéance mais Discord refuse le débannissement après 5 essais : à faire à la main.", bot: RUNTIME.profile }).catch(() => {});
      },
    }).catch(() => record("tempban_error"));
  }, 60_000);
  tempbanTimer.unref?.();
  const runEconomyReconciliation = (minAgeMs) => reconcilePendingEconomy({
    minAgeMs,
    inspectRoles: async (guildId, { sellerId, buyerId, roleId }) => {
      if (!guildAllowed(guildId, ALLOWED_GUILDS)) return null;
      const guild = client.guilds.cache.get(guildId);
      if (!guild) return null;
      const [seller, buyer] = await Promise.all([
        guild.members.fetch({ user: sellerId, force: true }).catch((error) => (error?.code === 10007 ? false : null)),
        guild.members.fetch({ user: buyerId, force: true }).catch((error) => (error?.code === 10007 ? false : null)),
      ]);
      if (seller === null || buyer === null) return null; // transient error: never decide
      return { sellerHas: Boolean(seller && seller.roles.cache.has(roleId)), buyerHas: Boolean(buyer && buyer.roles.cache.has(roleId)) };
    },
    transferRole: async (transfer) => transferEconomyRole(await client.guilds.fetch(transfer.guildId), transfer),
  }).then((result) => {
    if (result.settled || result.reopened) record("economy_pending_reconciled");
    if (result.review) record("economy_pending_review");
  }).catch(() => record("economy_reconcile_error"));
  // At startup nothing can be in flight in this process: reconcile immediately.
  // (Split mode: another process may have been mid-purchase, so keep the 10 min margin.)
  if (serves("fisc")) void runEconomyReconciliation(gate.servesAll() ? 0 : 10 * 60_000);
  const economyReconcileTimer = setInterval(() => { if (serves("fisc")) void runEconomyReconciliation(10 * 60_000); }, 10 * 60_000);
  economyReconcileTimer.unref?.();

  // Inter-bot reactions: one process drains the shared bus so a bonus is never
  // paid twice. The bot serving "fwu" owns it; if it is down the events wait.
  if (serves("fwu")) {
    startCascade();
    const drain = () => void runCascade({
      guildIds: ALLOWED_GUILDS,
      onEffect: (event, line) => console.log(`[cascade] ${event.kind} → ${line}`),
      onPerkExpired: async ({ guildId, userId, kind }) => {
        if (kind !== "couleur") return;
        const guild = client.guilds.cache.get(guildId);
        if (guild) await removeColourRole(guild, userId).catch(() => {});
      },
    }).catch(() => record("cascade_error"));
    drain();
    const cascadeTimer = setInterval(drain, 20_000);
    cascadeTimer.unref?.();
    const pruneTimer = setInterval(() => { try { pruneEvents(); } catch { record("event_prune_error"); } }, 6 * 60 * 60_000);
    pruneTimer.unref?.();
  }
  if (serves("suckme")) {
    void reconcileDogLeashes();
    void expireVoiceMenottes(client, settings).then((count) => { if (count) record("menotte_expired"); }).catch(() => record("menotte_expiration_error"));
    void reconcileVoiceMenottes(client, settings).then((count) => { if (count) record("menottes_restored"); }).catch(() => record("menotte_reconcile_error"));
  }
  const menotteExpiryTimer = setInterval(guardedJob("menotte_expiration_error", () => {
    if (!serves("suckme")) return;
    return expireVoiceMenottes(client, settings).then((count) => { if (count) record("menotte_expired"); });
  }, (code) => record(code)), 30_000);
  menotteExpiryTimer.unref?.();
  if (serves("fdpdlavoc")) void Promise.resolve().then(() => { const count = expireVoiceAccessRequests(); if (count) record("voice_access_requests_expired"); }).catch(() => record("voice_access_expiration_error"));
  const voiceAccessExpiryTimer = setInterval(() => {
    if (!serves("fdpdlavoc")) return;
    try { const count = expireVoiceAccessRequests(); if (count) record("voice_access_requests_expired"); }
    catch { record("voice_access_expiration_error"); }
  }, 30_000);
  voiceAccessExpiryTimer.unref?.();
  if (serves("fdpdlavoc")) void reconcilePvLocks();
  if (serves("suckme")) {
    try { if (recoverInterruptedRankAllJobs()) record("rankall_interrupted_jobs_marked"); } catch { record("rankall_recovery_error"); }
    try { if (recoverInterruptedDmAllJobs()) record("dmall_interrupted_jobs_marked"); } catch { record("dmall_recovery_error"); }
    void primeAntiMoveAuditSnapshots(client).catch(() => record("anti_move_snapshot_error"));
  }
  const transcriptPurgeTimer = setInterval(() => {
    if (!serves("fwu")) return;
    try { if (purgeExpiredTranscripts()) record("ticket_transcripts_purged"); } catch { record("ticket_transcript_purge_error"); }
  }, 60 * 60_000);
  transcriptPurgeTimer.unref?.();
  if (serves("fwu")) try { purgeExpiredTranscripts(); } catch { record("ticket_transcript_purge_error"); }
  const healthTimer = setInterval(checkHealthAlerts, 5 * 60_000);
  healthTimer.unref?.();
  const antiMoveSnapshotTimer = setInterval(guardedJob("anti_move_snapshot_error", () => {
    if (!serves("suckme")) return;
    return primeAntiMoveAuditSnapshots(client);
  }, (code) => record(code)), 30_000);
  antiMoveSnapshotTimer.unref?.();
  const sweepServerTags = () => {
    if (!serves("suckme")) return;
    for (const guild of client.guilds.cache.values()) {
      if (guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id)) void sweepServerTagRoles(guild, { settings: settings[guild.id] }).catch(() => record("server_tag_error"));
    }
  };
  sweepServerTags();
  setInterval(sweepServerTags, 30 * 60_000).unref?.();
  if (serves("suckme")) {
    void reconcileProtectedNicknames(client, settings).then((count) => { if (count) record("lockname_restored"); }).catch(() => record("lockname_reconcile_error"));
    void expireWaoufActions(client, settings).then((count) => { if (count) record("waouf_expired"); }).catch(() => record("waouf_expiration_error"));
  }
  const waoufExpiryTimer = setInterval(() => {
    if (!serves("suckme")) return;
    void expireWaoufActions(client, settings).then((count) => { if (count) record("waouf_expired"); }).catch(() => record("waouf_expiration_error"));
    void expireMalus(client, settings).then((count) => { if (count) record("malus_expired"); }).catch(() => record("malus_error"));
    void expireFrozenChannels(client).catch(() => record("garde_error"));
    if (IS_FWU) void sendSanctionEndReminders(client).catch(() => record("garde_error"));
    if (IS_FWU) void expireTempChannels(client).catch(() => record("fwu_plus_error"));
    if (IS_FWU) void sendMonthlyAiReport(client, parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID)).catch(() => {});
    if (serves("fisc")) for (const guild of client.guilds.cache.values()) if (guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id)) void awardRichestOfMonth(guild, { settings: settings[guild.id] }).catch(() => record("fwu_plus_error"));
  }, 30_000);
  // Bilan SYS+ du dimanche soir, en message privé (une fois par semaine et par serveur).
  const scheduleWeeklyStaffReport = () => setTimeout(() => {
    if (serves("suckme")) void sendWeeklyStaffReports(client, settings, { guildIds: ALLOWED_GUILDS.filter((id) => !isLogsHub(id)) }).catch(() => record("garde_error"));
    if (IS_FWU) for (const guild of client.guilds.cache.values()) if (guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id)) void sendWeeklySummary(guild, { grant: grantPnd }).catch(() => record("fwu_plus_error"));
    scheduleWeeklyStaffReport();
  }, Math.max(60_000, msUntilWeeklyReport())).unref?.();
  scheduleWeeklyStaffReport();
  waoufExpiryTimer.unref?.();
  if (serves("fdpdlavoc")) void startConfiguredRadios(client).then((started) => {
    if (started) record("radio_autostarted");
  }).catch(() => record("radio_autostart_error"));
});
client.on("shardDisconnect", () => { record("disconnected"); void reportStatus(); });
client.on("shardReconnecting", () => { record("reconnecting"); void reportStatus(); });
client.on("shardResume", () => {
  record("connected");
  void reportStatus();
  if (serves("fdpdlavoc")) void reconcilePvLocks();
  if (serves("suckme")) {
    void reconcileDogLeashes();
    void expireVoiceMenottes(client, settings).then((count) => { if (count) record("menotte_expired"); }).catch(() => record("menotte_expiration_error"));
    void reconcileVoiceMenottes(client, settings).catch(() => record("menotte_reconcile_error"));
    void reconcileProtectedNicknames(client, settings).catch(() => record("lockname_reconcile_error"));
    void expireWaoufActions(client, settings).then((count) => { if (count) record("waouf_expired"); }).catch(() => record("waouf_expiration_error"));
  }
  void enforceGuildAllowlist(client, ALLOWED_GUILDS, record);
});
client.on("guildCreate", (guild) => {
  if (!IS_FWU) tickDomainLease();
  void handleGuildCreate(guild, ALLOWED_GUILDS, record);
  if (serves("fwu") && guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id)) {
    void captureGuildInviteSnapshot(guild).then((result) => { if (!result.captured) record("invite_snapshot_unavailable"); }).catch(() => record("invite_snapshot_error"));
  }
});
client.on("error", (error) => { console.error(`[discord] ${String(error?.message ?? error).slice(0, 200)}`); record("gateway_error"); });
client.on("shardError", (error) => { console.error(`[discord shard] ${String(error?.message ?? error).slice(0, 200)}`); record("gateway_error"); });

// Fusionne les commandes de ce bot une par une (jamais de PUT global : les commandes créées
// depuis le tableau de bord ou par d'autres outils sont conservées).
function registerSlashCommands() {
  const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);
  const commandRoute = `/applications/${client.application.id}/commands`;
  return (async () => {
    const existing = await rest.get(commandRoute);
    const byName = new Map(
      (Array.isArray(existing) ? existing : [])
        .filter((command) => typeof command?.name === "string" && typeof command?.id === "string")
        .map((command) => [command.name, command]),
    );
    // Validate the full plan before deleting or changing existing commands. A
    // catalogue over Discord's root limit must keep the last known-good surface
    // intact instead of silently publishing a partial set.
    const plan = MONOBOT
      ? monobotRegistrationPlan({ monobotCommands: monobotModule.MONOBOT_SLASH_COMMANDS, legacyCommands: [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS], retired: RETIRED_SLASH_COMMANDS })
      : slashRegistrationPlan(RUNTIME, SLASH_COMMANDS, EXTRA_SLASH_COMMANDS, 100, hostedList());
    if (plan.skipped.length) {
      record("slash_commands_over_limit");
      console.error(`❌ ${BOT_LABEL} : enregistrement slash annulé ; ${plan.skipped.length} commande(s) dépassent la limite Discord de 100 : ${plan.skipped.join(", ")}`);
      return;
    }
    // /vocal-panel was folded into /voc vocal-panel to make room for the new
    // /anti-moove root command without exceeding Discord's 100-root limit.
    // Retire only this known first-party duplicate; preserve dashboard commands.
    const retiredRootCommands = ["vocal-panel"];
    for (const name of retiredRootCommands) {
      const legacy = byName.get(name);
      if (!legacy) continue;
      await rest.delete(`${commandRoute}/${legacy.id}`);
      byName.delete(name);
    }
    // Each application registers only its own commands (FWU: every domain not
    // delegated yet). Commands moved to a dedicated bot are retired one by one.
    const failed = [];
    for (const name of plan.retire) {
      const moved = byName.get(name);
      if (!moved) continue;
      try {
        await rest.delete(`${commandRoute}/${moved.id}`);
        byName.delete(name);
      } catch { failed.push(`-${name}`); }
    }
    // One refused command (invalid definition, rate limit…) no longer stops the
    // registration of all the commands after it (cause of a missing /tempmute).
    for (const command of plan.register) {
      const current = byName.get(command.name);
      try {
        const body = slashRegistrationBody(command, toDiscordCommand, STAFF_COMMAND_VISIBILITY);
        if (current) await rest.patch(`${commandRoute}/${current.id}`, { body });
        else await rest.post(commandRoute, { body });
      } catch (error) {
        failed.push(command.name);
        console.error(`❌ ${BOT_LABEL} : /${command.name} refusée par Discord (${error?.code ?? error?.status ?? error?.name ?? "erreur"}).`);
      }
    }
    // GUARD : menu clic droit « Signaler au staff » (commande de message, hors catalogue slash).
    if (RUNTIME.profile === "guard" || MONOBOT) {
      const menu = byName.get(REPORT_CONTEXT_COMMAND.name);
      try {
        if (menu) await rest.patch(`${commandRoute}/${menu.id}`, { body: REPORT_CONTEXT_COMMAND });
        else await rest.post(commandRoute, { body: REPORT_CONTEXT_COMMAND });
      } catch { failed.push(REPORT_CONTEXT_COMMAND.name); }
    }
    // Menus clic droit de ce bot (et des bots hébergés) ; ceux des autres bots sont retirés.
    if (!MONOBOT) {
      const carried = contextMenusFor(RUNTIME.profile, hostedList());
      const catalogue = [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS];
      for (const menu of carried) {
        const definition = catalogue.find((entry) => entry.name === menu.command);
        if (!definition) continue;
        const body = contextMenuBody(menu, registeredMemberPermissions(definition, { hideStaff: staffCommandsHidden(process.env) }));
        const current = (Array.isArray(existing) ? existing : []).find((entry) => entry.name === menu.name && entry.type === menu.type);
        try {
          if (current) await rest.patch(`${commandRoute}/${current.id}`, { body });
          else await rest.post(commandRoute, { body });
        } catch { failed.push(menu.name); }
      }
      for (const menu of CONTEXT_MENUS) {
        if (carried.some((entry) => entry.name === menu.name && entry.type === menu.type)) continue;
        const stale = (Array.isArray(existing) ? existing : []).find((entry) => entry.name === menu.name && entry.type === menu.type);
        if (stale) await rest.delete(`${commandRoute}/${stale.id}`).catch(() => failed.push(`-${menu.name}`));
      }
    }
    lastSlashRegistration = { at: Date.now(), registered: plan.register.length - failed.filter((name) => !name.startsWith("-")).length, failed };
    if (failed.length) throw new Error("partial");
    console.log(`✅ ${BOT_LABEL} : ${plan.register.length} commandes slash enregistrées.`);
  })()
    .then(() => record("slash_commands_registered"))
    .catch(() => record("slash_commands_registration_error"));
}

/** Help groups limited to the commands this application registers. */
function commandGroupsForThisBot() {
  const registered = RUNTIME.profile === "fwu"
    ? new Set([...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS].map((command) => command.name))
    : new Set(slashRegistrationPlan(RUNTIME, SLASH_COMMANDS, EXTRA_SLASH_COMMANDS, 100, hostedList()).register.map((command) => command.name));
  const groups = new Map();
  for (const group of slashCommandsByCategory()) groups.set(group.category, group.commands.filter((command) => registered.has(command.name)));
  for (const command of EXTRA_SLASH_COMMANDS) {
    if (!registered.has(command.name)) continue;
    groups.set(command.category, [...(groups.get(command.category) ?? []), command]);
  }
  return [...groups.entries()].filter(([, commands]) => commands.length).map(([category, commands]) => ({ category, commands }));
}

/** Signalement d'un membre → logs de modération, avec les boutons Supprimer / Mute / Ignorer. */
async function reportToStaff(guild, report) {
  await logEvent(guild, settings[guild.id], {
    category: "moderation", action: "message_report", severity: "warning", actorId: report.reporter_id, targetId: report.author_id,
    title: `🚩 Signalement #${report.id}`, link: report.url,
    details: `Auteur : <@${report.author_id}>\nSignalé par : <@${report.reporter_id}>\nSalon : <#${report.channel_id}>${report.reason ? `\nRaison : ${report.reason}` : ""}\n\n> ${String(report.excerpt ?? "").replace(/\n/g, "\n> ")}`,
  }, { components: reportButtons(guild.id, report.id) });
}

let helpCommands = null;
/** Données du panneau d'aide : profils, préfixes réels, commandes de chaque bot. */
function helpContext() {
  if (!helpCommands) {
    const paths = MONOBOT ? monobotSlashPaths(monobotModule.MONOBOT_SLASH_ROUTES) : null;
    helpCommands = commandsByBot([...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS], slashCommandOwner, { slashPathOf: paths ? (name) => paths.get(name) ?? null : null });
  }
  // Jamais « FWU » dans Discord : le bot principal s'affiche « Bot principal ».
  const profiles = Object.fromEntries(Object.entries(BOT_PROFILES).map(([id, profile]) => [id, id === "fwu" ? { ...profile, label: "Bot principal", summary: String(profile.summary ?? "").replace(/FWU\s*/g, "") } : profile]));
  return { profiles, prefixes: BOT_PREFIXES, commands: helpCommands };
}

/** Accès d'un membre (OWNER, SYS+, ADMIN+…) et filtre « peut-il voir cette commande ? ». */
function memberHelpAccess(interaction) {
  const member = interaction?.member;
  const userId = interaction?.user?.id;
  if (!interaction?.guild || !member?.roles?.cache || !member?.permissions?.has) return null;
  const guildSettings = settings[interaction.guildId] ?? {};
  const ownerId = parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID);
  const has = (flag) => { try { return Boolean(member.permissions.has(flag)); } catch { return false; } };
  const access = {
    owner: Boolean(ownerId && userId === ownerId),
    guildOwner: userId === interaction.guild.ownerId,
    sysPlus: isSysPlus(member, guildSettings.sysPlus?.roleId ?? null),
    adminPlus: isAdminPlus(member, guildSettings.sysPlus?.roleId ?? null, guildSettings.adminPlus?.roleId ?? null),
    whitelist: Boolean(guildSettings.sysPlus?.whitelistRoleId && member.roles.cache.has(guildSettings.sysPlus.whitelistRoleId)),
    admin: has(PermissionFlagsBits.Administrator) || has(PermissionFlagsBits.ManageGuild),
    staff: isServerStaff(member, guildSettings),
  };
  const definitions = new Map([...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS].map((definition) => [definition.name, definition]));
  const canSee = (name, description) => {
    const definition = definitions.get(name);
    return (!definition || panelCanSee(definition, member, userId)) && helpAudienceAllows(description ?? definition?.description, access);
  };
  return { member, userId, access, canSee };
}

/** « =help » et « /aide » : seulement les commandes que ce membre peut utiliser (filtre d'affichage). */
function helpContextFor(interaction) {
  const base = helpContext();
  const scope = memberHelpAccess(interaction);
  if (!scope) return base;
  return memberHelpContext(base, (name, command) => scope.canSee(name, command.description));
}

const BOT_HELP_EMOJI = Object.freeze({ fwu: "🛡️", guard: "🚨", fdpdlavoc: "🎧", suckme: "✨", fisc: "💰", investplus: "📈", social: "💬", event: "🎉", dispatch: "📨", arcade: "🎮", authority: "📜" });

/** Fiche =help d'un membre : identité, rôle, quotas, puis ses commandes bot par bot. */
async function personalHelpFor(interaction) {
  const scope = memberHelpAccess(interaction);
  if (!scope) return null;
  const { member, access } = scope;
  let tier = null;
  let quotaText = "⏳ Quotas indisponibles pour le moment.";
  try {
    tier = await memberTier(member);
    quotaText = formatQuotaStatus(await quotaStatusForUser({ guildId: interaction.guildId, userId: interaction.user.id, tier }), tier == null ? "" : (TIER_LABELS[tier] ?? `palier ${tier}`));
  } catch {
    // Jamais de quotas inventés si la base centrale est indisponible.
  }
  const identities = [
    access.owner ? "👑 OWNER" : null,
    access.guildOwner ? "🏠 Propriétaire du serveur" : null,
    access.sysPlus ? "⭐ SYS+" : null,
    access.adminPlus && !access.sysPlus ? "🛠️ ADMIN+" : null,
    access.whitelist ? "📃 WHITELIST" : null,
    access.staff && !access.sysPlus && !access.adminPlus ? "👮 Staff" : null,
  ].filter(Boolean);
  const highest = member.roles?.highest && member.roles.highest.id !== interaction.guildId ? `<@&${member.roles.highest.id}>` : "Aucun rôle";
  const roleCount = Math.max(0, (member.roles?.cache?.size ?? 1) - 1);
  // Le bot qui répond d'abord, puis les autres.
  const profiles = [...ACTIVE_BOT_PROFILE_IDS].filter((id) => BOT_PROFILES[id]).sort((a, b) => (b === RUNTIME.profile) - (a === RUNTIME.profile));
  const sections = profiles.map((profile) => {
    const owned = slashCommandNamesForProfile(profile).filter((name) => !["aide", "status", "menu"].includes(name));
    const visible = owned.filter((name) => scope.canSee(name));
    const shortcuts = new Set(owned);
    const prefix = BOT_PREFIXES[profile] ?? null;
    const form = (name) => invocationOf(name, {
      registered: !MONOBOT && shortcuts.has(name),
      prefix: profile === "fwu" ? (name === "sysp" ? prefix : null) : (isBridgedPrefixCommand(profile, name) ? prefix : null),
    });
    const layout = PANEL_LAYOUTS[profile];
    const placed = new Set();
    const categories = (layout?.categories ?? []).map((category) => {
      const commands = category.commands.filter((name) => visible.includes(name) && !placed.has(name));
      commands.forEach((name) => placed.add(name));
      return { label: category.label, emoji: category.emoji, commands: commands.map(form) };
    });
    const rest = visible.filter((name) => !placed.has(name));
    if (rest.length) categories.push({ label: layout ? "Autres" : "Commandes", emoji: "📋", commands: rest.map(form) });
    // Jamais « FWU » dans Discord : le bot principal s'appelle « Bot principal ».
    return { label: profile === "fwu" ? "Bot principal" : BOT_PROFILES[profile].label, emoji: BOT_HELP_EMOJI[profile], categories };
  }).filter((section) => section.categories.some((category) => category.commands.length));
  return personalHelpPages({
    name: member.displayName ?? interaction.user.username,
    avatarUrl: member.displayAvatarURL?.({ size: 128 }) ?? interaction.user.displayAvatarURL?.({ size: 128 }) ?? null,
    roleText: `${highest}${roleCount > 1 ? ` · ${roleCount} rôles au total` : ""}`,
    accessText: identities.length ? identities.join(" · ") : "Membre",
    tierText: tier == null ? "Aucun palier de modération" : `Palier : **${TIER_LABELS[tier] ?? tier}**`,
    quotaText,
  }, sections);
}

async function handleCoreSlashInteraction(interaction) {
  if (!interaction.isChatInputCommand()) return false;

  const command = interaction.commandName;

  if (command === "status") {
    const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / 1000));
    const uptime = `${Math.floor(seconds / 86400)}j ${Math.floor(seconds / 3600) % 24}h ${Math.floor(seconds / 60) % 60}min`;
    await interaction.reply({
      content: `🟢 **${BOT_LABEL} est en ligne**\nConnexion Discord : ${client.isReady() ? "Connecté" : "Déconnecté"}\nSynchronisation : ${lastSync ? "Opérationnelle" : "En attente"}\nTemps de fonctionnement : ${uptime}\n${formatRelayLossLine()}`,
      ephemeral: true,
    });
    return true;
  }

  if (command === "aide-publier") {
    if (!IS_FWU) {
      await interaction.reply({ content: "⛔ La publication du panneau central est réservée au bot principal.", ephemeral: true, allowedMentions: { parse: [] } });
      return true;
    }
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: "Cette commande doit être utilisée sur un serveur.", ephemeral: true });
      return true;
    }
    const configuredOwner = parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID);
    const isConfiguredOwner = Boolean(configuredOwner && interaction.user.id === configuredOwner);
    const hasGuildAdmin = Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
      || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
      || interaction.user.id === guild.ownerId);
    if (!isConfiguredOwner && !hasGuildAdmin) {
      await interaction.reply({ content: "⛔ Il faut être l'OWNER technique, propriétaire du serveur ou disposer de « Gérer le serveur » pour publier l'aide.", ephemeral: true, allowedMentions: { parse: [] } });
      return true;
    }
    const channel = interaction.options.getChannel("salon", true);
    if (!channel?.isTextBased?.() || typeof channel.send !== "function" || !channel.permissionsFor) {
      await interaction.reply({ content: "Choisis un salon textuel classique ou d'annonces.", ephemeral: true });
      return true;
    }
    const botPermissions = channel.permissionsFor(client.user);
    if (!botPermissions?.has(PermissionFlagsBits.ViewChannel)
      || !botPermissions.has(PermissionFlagsBits.SendMessages)
      || !botPermissions.has(PermissionFlagsBits.EmbedLinks)) {
      await interaction.reply({ content: "Je dois avoir Voir le salon, Envoyer des messages et Intégrer des liens dans ce salon.", ephemeral: true });
      return true;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const result = await publishHelpPanel(guild, channel, helpContext());
      const url = `https://discord.com/channels/${guild.id}/${channel.id}/${result.messageId}`;
      // Centre d'aide en lecture seule (option) : les membres lisent et cliquent, sans écrire.
      let lockLine = "";
      if (interaction.options.getBoolean("lecture_seule", false) === true) {
        const locked = await lockHelpChannel(channel, guild, client.user.id).then(() => true).catch(() => false);
        lockLine = locked ? "\n🔒 Salon en lecture seule : les membres lisent et utilisent les boutons, sans écrire." : "\n⚠️ Lecture seule non appliquée : il me faut « Gérer les salons » et « Gérer les permissions » sur ce salon.";
      }
      await interaction.editReply({ content: `✅ Panneau d'aide ${result.updated ? "actualisé" : "publié"} dans <#${channel.id}>. [Ouvrir le panneau](${url})${lockLine}` });
    } catch (error) {
      console.error("[help-panel] publication failed:", error instanceof Error ? error.message : "unknown error");
      await interaction.editReply({ content: "❌ Publication impossible. Vérifie les permissions du salon et réessaie." });
    }
    return true;
  }

  if (command === "aide-perm") {
    if (!interaction.guild) {
      await interaction.reply({ content: "Cette commande doit être utilisée sur un serveur.", ephemeral: true });
      return true;
    }
    let member = interaction.member;
    if (!member?.roles?.cache || !member?.permissions?.has) {
      member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    }
    if (!member) {
      await interaction.reply({ content: "Impossible de lire tes rôles et permissions actuels. Réessaie dans un instant.", ephemeral: true });
      return true;
    }
    const guildSettings = settings[interaction.guildId] ?? {};
    const ownerId = parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID);
    const isConfiguredOwner = Boolean(ownerId && interaction.user.id === ownerId);
    const isGuildOwner = interaction.user.id === interaction.guild.ownerId;
    const sysPlus = isSysPlus(member, guildSettings.sysPlus?.roleId ?? null);
    const adminPlus = isAdminPlus(member, guildSettings.sysPlus?.roleId ?? null, guildSettings.adminPlus?.roleId ?? null);
    const whitelist = Boolean(guildSettings.sysPlus?.whitelistRoleId && member.roles.cache.has(guildSettings.sysPlus.whitelistRoleId));
    let tier = null;
    let quotaText = "⏳ Quotas indisponibles pour le moment. Les commandes à quota restent protégées si la base est inaccessible.";
    try {
      tier = await memberTier(member);
      quotaText = formatQuotaStatus(await quotaStatusForUser({ guildId: interaction.guildId, userId: interaction.user.id, tier }), tier == null ? "" : (TIER_LABELS[tier] ?? `palier ${tier}`));
    } catch {
      // Ne jamais inventer de quotas si la base centrale est indisponible.
    }
    const nativePermissions = [
      [PermissionFlagsBits.Administrator, "Administrateur"],
      [PermissionFlagsBits.ManageGuild, "Gérer le serveur"],
      [PermissionFlagsBits.ManageChannels, "Gérer les salons"],
      [PermissionFlagsBits.ManageMessages, "Gérer les messages"],
      [PermissionFlagsBits.ModerateMembers, "Modérer les membres"],
      [PermissionFlagsBits.KickMembers, "Expulser"],
      [PermissionFlagsBits.BanMembers, "Bannir"],
    ].filter(([permission]) => member.permissions.has(permission)).map(([, label]) => label);
    const heldRoles = [...member.roles.cache.values()].filter((role) => role.id !== interaction.guildId).slice(0, 12).map((role) => `<@&${role.id}>`);
    const identities = [
      isConfiguredOwner ? "OWNER technique" : null,
      isGuildOwner ? "Propriétaire du serveur" : null,
      sysPlus ? "SYS+" : null,
      adminPlus ? "ADMIN+" : null,
      whitelist ? "WHITELIST" : null,
    ].filter(Boolean);
    const tierLabel = tier == null ? "Aucun palier de modération attribué" : (TIER_LABELS[tier] ?? `Palier ${tier}`);
    const embed = {
      title: "🔐 Tes rôles et permissions",
      description: `Cette fiche ne concerne que ton compte et reflète les droits actuellement détectés sur ce serveur.\n\n**Accès applicatifs** : ${identities.length ? identities.join(" · ") : "Membre"}\n**Palier de modération** : ${tierLabel}\n**Permissions Discord natives** : ${nativePermissions.length ? nativePermissions.join(", ") : "Aucune permission spéciale détectée"}\n**Rôles détenus** : ${heldRoles.length ? heldRoles.join(" ") : "Aucun rôle supplémentaire"}`,
      fields: [
        { name: "Tes quotas", value: quotaText.slice(0, 1024) },
        { name: "À savoir", value: "Les rôles de classement et les rangs temporaires ne donnent pas de droits de modération. SYS+ et ADMIN+ restent soumis à leurs périmètres propres. Pour demander un accès, contacte le staff." },
      ],
      footer: { text: "Les droits sensibles ne sont jamais accordés par le classement d'activité." },
    };
    await interaction.reply({ embeds: [embed], ephemeral: true, allowedMentions: { parse: [] } });
    return true;
  }

  if (command === "aide") {
    // Décision OWNER du 05/12 : fiche personnelle (rôle, quotas, commandes accessibles par bot).
    const pages = interaction.guild ? await personalHelpFor(interaction).catch(() => null) : null;
    if (pages) {
      await interaction.reply({ content: `${IS_FWU ? "🤖 **Commandes du bot principal**" : `🤖 **Commandes de ${BOT_LABEL}**`} · ta fiche personnelle`, ...personalHelpPayload(pages, 0, interaction.user.id), ephemeral: true });
      return true;
    }
    // Hors serveur ou rôles illisibles : ancien panneau, commandes de CE bot.
    await interaction.reply({ content: `${IS_FWU ? "🤖 **Commandes du bot principal**" : `🤖 **Commandes de ${BOT_LABEL}**`}\n📋 \`/menu\` : toutes les commandes de ce bot, rangées par catégorie, avec un formulaire guidé.`, ...helpPayload({ section: RUNTIME.profile }, helpContextFor(interaction)), ephemeral: true });
    return true;
  }

  if (command === "salut") {
    await interaction.reply({ content: `👋 Salut ${interaction.user} ! Ravi de te voir !` });
    return true;
  }

  if (command === "sondage") {
    if (!isServerStaff(interaction.member, settings[interaction.guildId])) {
      await interaction.reply({ content: STAFF_ONLY_MESSAGE, ephemeral: true });
      return true;
    }
    const question = interaction.options.getString("question", true);
    const options = [1, 2, 3, 4, 5]
      .map((n) => interaction.options.getString(`option_${n}`))
      .filter(Boolean);
    const emojis = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];

    const content = `📊 **${question}**\n\n${options.map((option, i) => `${emojis[i]} ${option}`).join("\n")}\n\nVote avec les réactions ci-dessus !`;
    await interaction.reply({ content, allowedMentions: { parse: [] } });

    try {
      const message = await interaction.fetchReply();
      for (let i = 0; i < options.length; i++) {
        await message.react(emojis[i]);
      }
    } catch {
      // Enrich the poll message itself rather than posting a separate notice under it.
      await interaction.editReply({
        content: "⚠️ Sondage publié sans réactions : vérifie ma permission « Ajouter des réactions ».",
      }).catch(() => {});
    }
    return true;
  }

  if (command === "info-serveur") {
    if (!interaction.guild) {
      await interaction.reply({ content: "Cette commande doit être utilisée sur un serveur.", ephemeral: true });
      return true;
    }

    const guild = interaction.guild;
    const owner = await guild.fetchOwner().catch(() => null);

    await interaction.reply({
      content: `📊 **Informations du serveur : ${guild.name}**\n👑 Propriétaire : ${owner?.user.tag ?? "Inconnu"}\n👥 Membres : ${guild.memberCount}\n💬 Salons : ${guild.channels.cache.size}\n🎭 Rôles : ${guild.roles.cache.size}\n📅 Créé le : ${guild.createdAt.toLocaleDateString("fr-FR")}`,
      allowedMentions: { parse: [] },
    });
    return true;
  }

  if (command === "clear") {
    if (!interaction.guild || !interaction.channel || typeof interaction.channel.bulkDelete !== "function") {
      await interaction.reply({ content: "Cette commande doit être utilisée dans un salon textuel d'un serveur.", ephemeral: true });
      return true;
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      await interaction.reply({ content: "🔒 Tu dois avoir la permission Gérer les messages.", ephemeral: true });
      return true;
    }

    const botMember = interaction.guild.members.me;
    if (!botMember?.permissionsIn(interaction.channel).has(PermissionFlagsBits.ManageMessages)) {
      await interaction.reply({ content: "Je n'ai pas la permission Gérer les messages dans ce salon.", ephemeral: true });
      return true;
    }

    const amount = interaction.options.getInteger("nombre", true);
    await interaction.deferReply({ ephemeral: true });

    try {
      let deletedCount = 0;

      if (amount === 1) {
        const messages = await interaction.channel.messages.fetch({ limit: 1 });
        const latest = messages.first();
        if (latest) {
          await latest.delete();
          deletedCount = 1;
        }
      } else {
        const deleted = await interaction.channel.bulkDelete(amount, true);
        deletedCount = deleted.size;
      }

      await interaction.editReply(`🧹 ${deletedCount} message(s) supprimé(s). Les messages datant de plus de 14 jours ne peuvent pas être supprimés en masse.`);
    } catch {
      await interaction.editReply("Impossible de supprimer les messages. Vérifie mes permissions et réessaie.");
    }
    return true;
  }

  return false;
}

/** Dashboard-created slash commands are answered from the shared server table. */
async function handleSavedSlashCommand(interaction) {
  if (!interaction.isChatInputCommand() || interaction.replied || interaction.deferred) return false;
  if (!interaction.guildId) {
    await interaction.reply({
      content: "Les commandes personnalisées sont disponibles uniquement dans un serveur autorisé.",
      ephemeral: true,
      allowedMentions: { parse: [] },
    }).catch(() => {});
    return true;
  }
  let data;
  try {
    const res = await fetch(API, {
      method: "POST",
      headers: { ...AUTH, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        action: "custom-command",
        guildId: interaction.guildId,
        applicationId: client.application.id,
        name: interaction.commandName,
        permissions: interaction.memberPermissions?.bitfield.toString() ?? "0",
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch {
    record("interaction_error");
    return false;
  }
  if (!data?.found) {
    await interaction.reply({
      content: "Commande inconnue. Mets à jour les commandes depuis le panneau de configuration.",
      ephemeral: true,
    }).catch(() => {});
    return true;
  }
  if (!data.allowed) {
    await interaction.reply({ content: "Tu n’as pas la permission d’utiliser cette commande.", ephemeral: true }).catch(() => {});
    return true;
  }
  await interaction.reply({
    content: String(data.content ?? "").slice(0, 2000),
    allowedMentions: { parse: [] },
    ephemeral: !!data.ephemeral,
  }).catch(() => {});
  return true;
}

/** Every answer to a slash command points to slash commands, never to the former "=" ones. */
// Couche de réponses centrale (reply-layer.js) : visibilité, embed, suppression des refus.
function slashifyInteractionReplies(interaction) {
  installReplyLayer(interaction, { bot: RUNTIME.profile, transform: (payload) => menuifyPayload(slashifyPayload(payload), MENU_ONLY_COMMANDS) });
}

/** Permissions par défaut qu'aurait appliquées Discord : l'OWNER voit tout. */
function panelCanSee(definition, member, userId) {
  const bits = registeredMemberPermissions(definition, { hideStaff: staffCommandsHidden(process.env) });
  if (!bits || BigInt(bits) === 0n) return true;
  if (userId && userId === parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID)) return true;
  try { return Boolean(member?.permissions?.has?.(BigInt(bits))); } catch { return false; }
}

function commandPanelContext(interaction) {
  const catalogue = [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS];
  const profiles = MONOBOT ? [...ACTIVE_BOT_PROFILE_IDS] : [RUNTIME.profile, ...hostedList().filter((id) => id !== RUNTIME.profile)];
  const ownedBy = (profile) => slashCommandNamesForProfile(profile).filter((name) => !["aide", "status", "menu"].includes(name));
  const carried = new Set(profiles.flatMap(ownedBy));
  return {
    label: IS_FWU ? "Bot principal" : BOT_LABEL,
    prefix: OWN_PREFIX ?? "=",
    catalogue,
    carried,
    layout: panelLayoutFor(profiles, { layouts: PANEL_LAYOUTS, ownedBy, catalogue }),
    canSee: (definition) => panelCanSee(definition, interaction.member, interaction.user?.id),
    // Récents et favoris propres à ce membre, ce serveur et ce bot.
    shortcuts: interaction.guildId ? {
      list: () => listShortcuts(interaction.guildId, interaction.user.id, RUNTIME.profile),
      record: (path) => recordRecent(interaction.guildId, interaction.user.id, RUNTIME.profile, path),
      toggle: (path) => toggleFavorite(interaction.guildId, interaction.user.id, RUNTIME.profile, path),
      isFavorite: (path) => isPanelFavorite(interaction.guildId, interaction.user.id, RUNTIME.profile, path),
    } : null,
  };
}

client.on("interactionCreate", (rawInteraction) => {
  // Monobot : chemin enregistré → forme historique, avant tout autre traitement.
  let interaction = rawInteraction;
  let monobotRefusal = null;
  if (MONOBOT && (rawInteraction.isChatInputCommand?.() || rawInteraction.isAutocomplete?.())) {
    ({ interaction, refusal: monobotRefusal } = routeMonobotInteraction(rawInteraction, MONOBOT_DEPS));
  }
  unwrapSyntheticGroup(interaction);
  // Désarmé par settle() à la fin du traitement : jamais de deferReply après un refus ou une sortie anticipée.
  const watchdog = armSlowCommandWatchdog(interaction);
  slashifyInteractionReplies(interaction);
  runAsActor(interaction.user?.id, async () => {
    if (monobotRefusal) {
      record("monobot_route_refused");
      if (interaction.isAutocomplete?.()) await interaction.respond([]).catch(() => {});
      else await interaction.reply({ content: monobotRefusal, ephemeral: true }).catch(() => {});
      return;
    }
    // Serveur non autorisé ou serveur de logs : refus privé explicite (plus de sortie silencieuse).
    const logsOwner = slashCommandOwner("logs");
    const gate = gateInteraction(interaction, {
      allowedGuild: (id) => guildAllowed(id, ALLOWED_GUILDS),
      isLogsHub,
      carriesLogsCommand: MONOBOT || logsOwner === RUNTIME.profile || HOSTED.has(logsOwner),
    });
    if (!gate.pass) {
      record(gate.reason);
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
        const current = runToolCommand({ member: interaction.member, sub: "etat", profile: RUNTIME.profile });
        await interaction.update({ content: current, components: [globalMaintenanceActionRow(ownerId, wasActive)], allowedMentions: { parse: [] } }).catch(() => {});
        return;
      }
      const sub = action === "on" ? "maintenance-global-on" : "maintenance-global-off";
      const actionResult = runToolCommand({ member: interaction.member, sub, reason: "Maintenance globale", profile: RUNTIME.profile });
      const succeeded = action === "on"
        ? actionResult.startsWith("🛠️ Maintenance globale activée")
        : actionResult.startsWith("✅ Maintenance globale terminée");
      if (!succeeded) {
        await interaction.update({ content: actionResult, components: [globalMaintenanceActionRow(ownerId, wasActive)], allowedMentions: { parse: [] } }).catch(() => {});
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
      const status = runToolCommand({ member: interaction.member, sub: "etat", profile: RUNTIME.profile });
      const reply = announcementError ? `${status}\n⚠️ L'annonce publique n'a pas pu être envoyée dans ce salon.` : status;
      const panel = { content: reply, components: [globalMaintenanceActionRow(ownerId, active)], allowedMentions: { parse: [] } };
      await (deferred ? interaction.editReply(panel) : interaction.update(panel)).catch(() => {});
      return;
    }
    // Note de ticket (bouton reçu en MP, sans serveur).
    if (await handleTicketRatingButton(interaction).catch(() => true)) return;
    // Menu du bot (/menu) : navigation privée liée à l'auteur ; l'action choisie repasse
    // par ce même chemin (gel, maintenance, hiérarchie, permissions, handlers).
    if (interaction.isChatInputCommand?.() && interaction.commandName === "menu") {
      await openCommandPanel(interaction, commandPanelContext(interaction)).catch(() => record("menu_error"));
      auditSlashUsage(interaction, "Menu");
      return;
    }
    if (interaction.isUserContextMenuCommand?.() || interaction.isMessageContextMenuCommand?.()) {
      const menu = contextMenuByName(interaction.commandName, interaction.isUserContextMenuCommand() ? 2 : 3, RUNTIME.profile, hostedList());
      if (menu) {
        await openPanelAt(interaction, commandPanelContext(interaction), { command: menu.command, group: menu.group ?? null, sub: menu.sub ?? null, preset: { [menu.option]: contextMenuValue(menu, interaction) } })
          .catch(() => record("menu_error"));
        auditSlashUsage(interaction, "Menu clic droit");
        return;
      }
    }
    if (String(interaction.customId ?? "").startsWith("cp:")) {
      await handleCommandPanelInteraction(interaction, {
        dispatch: (fake) => { client.emit("interactionCreate", fake); },
        canRun: (definition, member) => panelCanSee(definition, member, interaction.user?.id),
      }).catch(() => record("menu_error"));
      return;
    }
    // A slash command is handled only by the bot that owns its domain. Buttons
    // and menus always come back to the bot that posted them: no filter needed.
    // Gel d'urgence du staff : commandes du staff refusées (sauf owner), sur les 5 bots.
    // V2 : mode maintenance du bot et commandes coupées par le staff (l'OWNER passe toujours).
    if (interaction.isChatInputCommand?.() && interaction.commandName !== "stabilite") {
      const stop = stabilityRefusal({ profile: RUNTIME.profile, command: interaction.commandName, userId: interaction.user?.id });
      if (stop) { await interaction.reply({ content: stop, ephemeral: true, allowedMentions: { parse: [] } }).catch(() => {}); return; }
    }
    if (interaction.isChatInputCommand?.() && interaction.commandName === "stabilite") {
      const o = interaction.options;
      const sub = o.getSubcommand();
      const reason = o.getString("raison", false);
      const content = runToolCommand({ member: interaction.member, sub, command: o.getString("commande", false), reason, profile: o.getString("bot", false) ?? RUNTIME.profile });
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
        ? [globalMaintenanceActionRow(ownerId, Boolean(globalMaintenanceState()))]
        : [];
      await interaction.reply({ content: reply, components: controls, ephemeral: true, allowedMentions: { parse: [] } }).catch(() => {});
      return;
    }
    if (interaction.isChatInputCommand?.() && interaction.guildId) {
      const definition = SLASH_COMMANDS.find((c) => c.name === interaction.commandName);
      const refusal = await freezeRefusal({ guildId: interaction.guildId, member: interaction.member, commandName: interaction.commandName, category: definition?.category ?? "", settings });
      if (refusal) { await interaction.reply({ content: refusal, ephemeral: true }).catch(() => {}); return; }
      // Capacités SYS+ retirées par l'OWNER (décision 131).
      const capabilityStop = capabilityRefusal({ guildId: interaction.guildId, member: interaction.member, commandName: interaction.commandName, ownerId: parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID) });
      if (capabilityStop) { await interaction.reply({ content: capabilityStop, ephemeral: true }).catch(() => {}); return; }
    }
    if (interaction.isChatInputCommand?.() || interaction.isAutocomplete?.()) {
      const owner = slashCommandOwner(interaction.commandName);
      if (owner && owner !== RUNTIME.profile && !HOSTED.has(owner) && !MONOBOT) {
        if (interaction.isChatInputCommand()) {
          await interaction.reply({ content: `Cette commande est désormais gérée par **${BOT_PROFILES[owner].label}**.`, ephemeral: true }).catch(() => {});
        }
        return;
      }
    }
    // Statistiques d'usage : chaque commande lancée, sans contenu (décision 76).
    if (interaction.isChatInputCommand?.() && interaction.guildId) void logCommandUsage(usageEntry(interaction, RUNTIME.profile));
    // Autocomplete (sanction types, embeds) answers before the hierarchy check: no target is acted upon.
    if (interaction.isAutocomplete?.()) {
      if (STAFF_COMMANDS.has(interaction.commandName)) await handleStaffModerationInteraction(interaction, settings[interaction.guildId], { bot: RUNTIME.profile });
      else if (EMBED_COMMANDS.has(interaction.commandName)) await handleEmbedInteraction(interaction, settings[interaction.guildId], { bot: RUNTIME.profile, audit: auditLog });
      return;
    }
    // Hierarchy: a member can only be targeted by someone ranked above them (OWNER: full access).
    const hierarchyRefusal = await checkInteractionHierarchy(interaction).catch(() => "⛔ Hiérarchie des rôles illisible : action refusée par sécurité.");
    if (hierarchyRefusal) {
      record("hierarchy_refused");
      await interaction.reply({ content: hierarchyRefusal, ephemeral: true, allowedMentions: { parse: [] } }).catch(() => {});
      return;
    }
    // Centre d'aide : « Poser une question » (bouton du panneau public puis modale).
    if (String(interaction.customId ?? "").startsWith(HELP_ASK_PREFIX)
      && await handleHelpAskInteraction(interaction, { apiUrl: API, secret: BOT_SYNC_CREDENTIAL, ...buildAiHelpContext(interaction.guildId) })) return;
    if ((interaction.isButton?.() || interaction.isStringSelectMenu?.()) && await handleHelpComponent(interaction, helpContextFor(interaction))) return;
    const helpPage = interaction.isButton?.() ? parsePersonalHelpButton(interaction.customId) : null;
    if (helpPage) {
      if (helpPage.userId !== interaction.user.id) {
        await interaction.reply({ content: "Cette aide appartient à un autre membre : tape `=help` ou `/aide` pour la tienne.", ephemeral: true }).catch(() => {});
        return;
      }
      // Droits relus à chaque page.
      const pages = await personalHelpFor(interaction).catch(() => null);
      if (pages) await interaction.update(personalHelpPayload(pages, helpPage.page, interaction.user.id)).catch(() => {});
      else await interaction.reply({ content: "Aide indisponible pour le moment.", ephemeral: true }).catch(() => {});
      return;
    }
    if (await handleReportInteraction(interaction, { client, logReport: reportToStaff }).catch(() => { record("report_error"); return true; })) { record("report"); return; }
    if (await handleDossierButton(interaction, { settings: settings[interaction.guildId] })) return;
    if (await handleLogsInteraction(interaction, settings[interaction.guildId])) { auditSlashUsage(interaction, "Journaux"); return; }
    if (await handleBlrInteraction(interaction, settings[interaction.guildId])) { auditSlashUsage(interaction, "BLR"); return; }
    if (await handleTipeuInteraction(interaction, settings[interaction.guildId])) { auditSlashUsage(interaction, "TIPEU"); return; }
    if (await handleServerTagInteraction(interaction, settings[interaction.guildId])) { auditSlashUsage(interaction, "Tag du serveur"); return; }
    if (await handleGuideInteraction(interaction, settings[interaction.guildId])) { auditSlashUsage(interaction, "Guide"); return; }
    if (await handlePresenceInteraction(interaction)) { auditSlashUsage(interaction, "Statut"); return; }
    if (await handleSmashInteraction(interaction, settings[interaction.guildId])) { auditSlashUsage(interaction, "Smash or pass"); return; }
    if (await handleFamilyInteraction(interaction)) { auditSlashUsage(interaction, "Famille"); return; }
    if (await handleTrapPardon(interaction, { client, getSettings: (guildId) => settings[guildId] })) return;
    if (await handleRaidInteraction(interaction, settings[interaction.guildId])) { auditSlashUsage(interaction, "Anti-raid"); return; }
    if (await handleChannelAuditButton(interaction, { isAdmin: (member) => isGuardAdmin(member), audit: async (guild, title, description) => auditLog(guild, settings[guild.id], title, description) })) return;
    if (await handleMassButton(interaction, { settings: settings[interaction.guildId] })) return;
    if (await handleMassInteraction(interaction, settings[interaction.guildId])) { auditSlashUsage(interaction, "Vocal de masse"); return; }
    if (await handleAccessAllInteraction(interaction, settings[interaction.guildId], { bot: RUNTIME.profile, audit: (title, description) => auditLog(interaction.guild, settings[interaction.guildId], title, description) })) { auditSlashUsage(interaction, "Vocal"); return; }
    if (await handleToolsInteraction(interaction, { client, guildAllowed: (id) => guildAllowed(id, ALLOWED_GUILDS) && !isLogsHub(id) })) { auditSlashUsage(interaction, "Outils staff"); return; }
    if (await handleResumeInteraction(interaction, settings[interaction.guildId])) { auditSlashUsage(interaction, "RESUME"); return; }
    if (await handleDmAllInteraction(interaction, settings[interaction.guildId])) return;
    if (await handleUndogAllInteraction(interaction, settings[interaction.guildId])) return;
    if (await handleWetInteraction(interaction, settings[interaction.guildId], [...client.guilds.cache.values()].filter((guild) => guildAllowed(guild.id, ALLOWED_GUILDS) && !isLogsHub(guild.id)))) { auditSlashUsage(interaction, "WET"); return; }
    if (await handleBlacklistInteraction(interaction, settings[interaction.guildId])) return;
    if (await handleWelcomeConfigInteraction(interaction, settings[interaction.guildId])) { auditSlashUsage(interaction, "Accueil"); return; }
    if (await handleAltInteraction(interaction)) { auditSlashUsage(interaction, "Doubles comptes"); return; }
    if (await handleGuardInteraction(interaction, settings[interaction.guildId], { report: guardReport })) { auditSlashUsage(interaction, "GUARD"); return; }
    if (await handleCommunityInteraction(interaction, settings[interaction.guildId])) { auditSlashUsage(interaction, "Communauté"); return; }
    if (await handleFiscInteraction(interaction)) { auditSlashUsage(interaction, "LE FISC"); return; }
    if (await handleHeistInteraction(interaction)) { auditSlashUsage(interaction, "LE FISC"); return; }
    if (await handleBlindtestInteraction(interaction)) { auditSlashUsage(interaction, "Blind test"); return; }
    if (await handleTtsInteraction(interaction, { busy: isBlindTestRunning })) { auditSlashUsage(interaction, "Lecture vocale"); return; }
    if (await handleStatChannelsInteraction(interaction)) { auditSlashUsage(interaction, "Salons compteurs"); return; }
    if (await handleStaffLogInteraction(interaction, { getSettings: (id) => settings[id] }).catch(() => { record("staff_log_error"); return true; })) return;
    if (await handleDoubleValidationButton(interaction, { client, roleIdOf: (id) => settings[id]?.sysPlus?.roleId ?? null }).catch(() => { record("sysplus_temporary_error"); return true; })) return;
    if (await handleTrialConfirm(interaction, { client }).catch(() => { record("sysplus_temporary_error"); return true; })) return;
    if (await handleCharterInteraction(interaction, { getSettings: (id) => settings[id] }).catch(() => { record("charter_error"); return true; })) return;
    if (await handleStaffRoutineInteraction(interaction)) { auditSlashUsage(interaction, "Rapport du staff"); return; }
    if (await handleWaitingButton(interaction)) return;
    if (await handleWaitingInteraction(interaction)) { auditSlashUsage(interaction, "Salle d'attente"); return; }
    if (await handleCountdownInteraction(interaction)) { auditSlashUsage(interaction, "Compte à rebours"); return; }
    if (await handleSeniorityInteraction(interaction)) { auditSlashUsage(interaction, "Ancienneté"); return; }
    if (await handleDropButton(interaction)) return;
    if (await handleDropInteraction(interaction)) { auditSlashUsage(interaction, "Largage PND"); return; }
    if (await handleMemberOfMonthInteraction(interaction)) { auditSlashUsage(interaction, "Membre du mois"); return; }
    if (await handleSnipeInteraction(interaction)) { auditSlashUsage(interaction, "Snipe"); return; }
    if (await handleInviteRewardsInteraction(interaction)) { auditSlashUsage(interaction, "Invitations"); return; }
    if (await handleBountyInteraction(interaction)) { auditSlashUsage(interaction, "LE FISC"); return; }
    if (await handleMediaOnlyInteraction(interaction)) { auditSlashUsage(interaction, "Salons médias"); return; }
    if (await handleNightInteraction(interaction)) { auditSlashUsage(interaction, "Mode nuit"); return; }
    if (await handleVersusInteraction(interaction)) { auditSlashUsage(interaction, "Jeux entre membres"); void announceTournaments(client).catch(() => record("versus_error")); return; }
    if (await handleTournamentInteraction(interaction)) { auditSlashUsage(interaction, "Tournois"); return; }
    if (await handleSelfUpdateInteraction(interaction)) { auditSlashUsage(interaction, "SUCK ME"); return; }
    if (await handleAuthorityInteraction(interaction)) { auditSlashUsage(interaction, "AUTHORITY"); return; }
    if (await handleAgentsInteraction(interaction, settings[interaction.guildId])) { auditSlashUsage(interaction, "Agents"); return; }
    if (await handleUserCardInteraction(interaction)) { auditSlashUsage(interaction, "Fiche membre"); return; }
    if (await handleSuckmeInteraction(interaction, settings[interaction.guildId])) { auditSlashUsage(interaction, "SUCK ME"); return; }
    if (await handleMusicExtrasInteraction(interaction)) { auditSlashUsage(interaction, "Musique & radio"); return; }
    if (await handleLiveInteraction(interaction, settings, { apiUrl: API, secret: BOT_SYNC_CREDENTIAL })) { auditSlashUsage(interaction, "Alertes LIVE"); return; }
    if (interaction.isChatInputCommand?.() && interaction.commandName === "ia" && ["demande", "historique"].includes(interaction.options.getSubcommand(false))) {
      // PND Intelligence (former =pndia): same engine, preview then confirmation button.
      const sub = interaction.options.getSubcommand();
      await runPrefixFromSlash(interaction, sub === "historique" ? "=pndia history" : `=pndia ${interaction.options.getString("texte", true)}`,
        (message) => handlePndIntelligenceMessage(message, { apiUrl: API, secret: BOT_SYNC_CREDENTIAL, instructions: settings[interaction.guildId]?.ai?.instructions ?? "", settings, ownerIds: getPndPrivilegedIds(process.env.PND_OWNER_DISCORD_ID, process.env.PND_COFOUNDER_DISCORD_IDS) }),
        { ephemeral: false });
      auditSlashUsage(interaction, "PND Intelligence");
      return;
    }
    if (await handleAiMemoryInteraction(interaction)) return;
    if (await handlePndIntelligenceInteraction(interaction, { settings, ownerIds: getPndPrivilegedIds(process.env.PND_OWNER_DISCORD_ID, process.env.PND_COFOUNDER_DISCORD_IDS) })) { auditSlashUsage(interaction, "PND Intelligence"); return; }
    if (await handlePackInteraction(interaction, { configuredOwners: process.env.PND_OWNER_DISCORD_ID })) return;
    if (await handleMarketInteraction(interaction, { roleId: settings[interaction.guildId]?.sysPlus?.roleId ?? null, configuredOwners: process.env.PND_OWNER_DISCORD_ID })) return;
    if (await handleWhitelistInteraction(interaction, settings, { audit: (guild, title, description) => auditLog(guild, settings[guild?.id], title, description) })) return;
    if (await handleLocknameInteraction(interaction, settings[interaction.guildId])) { auditSlashUsage(interaction, "LOCKNAME"); return; }
    if (await handleWaoufInteraction(interaction, settings[interaction.guildId], record)) { auditSlashUsage(interaction, "WAOUF"); return; }
    if (await handleMalusInteraction(interaction, settings[interaction.guildId], record)) { auditSlashUsage(interaction, "MALUS"); return; }
    if (await handleGardeInteraction(interaction, settings[interaction.guildId], record)) { auditSlashUsage(interaction, "GARDE"); return; }
    if (await handleFwuPlusInteraction(interaction, settings[interaction.guildId], { grant: grantPnd, record, ai: { apiUrl: API, secret: BOT_SYNC_CREDENTIAL } })) { auditSlashUsage(interaction, "Communauté"); return; }
    if (await handleVoicePlusInteraction(interaction, record)) { auditSlashUsage(interaction, "Vocal"); return; }
    if (await handleSysPlusInteraction(interaction, settings, {
      apiUrl: API,
      secret: BOT_SYNC_CREDENTIAL,
      record,
      // Les handlers SYS+ appellent audit(guild, titre, description) : on ajoute les réglages du serveur.
      audit: (guild, title, description) => auditLog(guild, settings[guild?.id], title, description),
    })) return;
    if (await handlePersonalRolePanel(interaction, settings[interaction.guildId])) return;
    if (interaction.isChatInputCommand?.() && interaction.commandName === "rolepanel" && interaction.options.getSubcommand(false) === "espace") {
      await interaction.deferReply({ ephemeral: true });
      const content = await publishPersonalRolePanel(interaction, settings[interaction.guildId]).catch((error) => `❌ ${error instanceof Error ? error.message : "Publication impossible."}`);
      await interaction.editReply({ content, allowedMentions: { parse: [] } }).catch(() => {});
      return;
    }
    if (await handleCustomRolesInteraction(interaction, settings[interaction.guildId])) return;
    if (await handleRoleInteraction(interaction, settings[interaction.guildId])) return;

    if (await handlePanelSetupInteraction(interaction, settings, {
      apiUrl: API,
      secret: BOT_SYNC_CREDENTIAL,
      record,
      audit: auditLog,
      commandGroups: commandGroupsForThisBot(),
    })) {
      if (interaction.isChatInputCommand?.() || interaction.isButton?.() || interaction.isStringSelectMenu?.()) {
        auditSlashUsage(interaction, "Centre de contrôle");
      }
      return;
    }

    if (await handleCoreSlashInteraction(interaction)) return;
    if (await handleGuildGuardInteraction(interaction, settings[interaction.guildId], {
      apiUrl: API,
      secret: BOT_SYNC_CREDENTIAL,
      record,
    })) return;
    if (await handleStaffModerationInteraction(interaction, settings[interaction.guildId], { bot: RUNTIME.profile })) { auditSlashUsage(interaction, "Modération staff"); return; }
    if (await handleEmbedInteraction(interaction, settings[interaction.guildId], { bot: RUNTIME.profile, audit: auditLog, ai: { apiUrl: API, secret: BOT_SYNC_CREDENTIAL } })) return;
    if (await handleModerationInteraction(interaction, settings[interaction.guildId], { apiUrl: API, secret: BOT_SYNC_CREDENTIAL, bot: RUNTIME.profile })) return;
    if (await handleVoiceV2Interaction(interaction, settings[interaction.guildId], record)) { auditSlashUsage(interaction, "Vocal temporaire"); return; }
    // Commandes et boutons : une commande slash n'arrive qu'à son bot propriétaire (filtre en tête),
    // un bouton revient toujours au bot qui l'a publié. Aucune condition de domaine ici.
    if (await handleShieldInteraction(interaction)) { auditSlashUsage(interaction, "Bouclier"); return; }
    if (await handleQuestInteraction(interaction)) { auditSlashUsage(interaction, "Quêtes"); return; }
    if (await handleClanInteraction(interaction)) { auditSlashUsage(interaction, "Clans & saisons"); return; }
    if (await handleOverviewInteraction(interaction)) { auditSlashUsage(interaction, "Profil membre"); return; }
    if (await handleConfessionInteraction(interaction)) { auditSlashUsage(interaction, "Confessions"); return; }
    if (await handleInvestPlusInteraction(interaction, settings[interaction.guildId])) { auditSlashUsage(interaction, "Invest +"); return; }
    if (await handleAnimationInteraction(interaction)) { auditSlashUsage(interaction, "Animation"); return; }
    if (await handleCasinoInteraction(interaction)) { auditSlashUsage(interaction, "PND Casino"); return; }
    if (await handlePerkInteraction(interaction)) { auditSlashUsage(interaction, "Avantages"); return; }
    if (await handleGamesInteraction(interaction, settings[interaction.guildId], record)) { auditSlashUsage(interaction, "Jeux & événements"); return; }
    if (interaction.isChatInputCommand?.() && interaction.commandName === "ia" && interaction.options.getSubcommand(false) === "question") {
      if (await handleHelpAssistantInteraction(interaction, { apiUrl: API, secret: BOT_SYNC_CREDENTIAL, ...buildAiHelpContext(interaction.guildId) })) {
        auditSlashUsage(interaction, "Assistant d'aide");
        return;
      }
    }
    if (await handleKnowledgeInteraction(interaction)) return;
    if (await handleTicketsInteraction(interaction, settings[interaction.guildId], {
      apiUrl: API,
      secret: BOT_SYNC_CREDENTIAL,
      record,
    })) return;
    if (await handleWebhookInteraction(interaction, settings[interaction.guildId], record)) return;
    if (await handleAutomationInteraction(interaction, settings[interaction.guildId], {
      apiUrl: API,
      secret: BOT_SYNC_CREDENTIAL,
      record,
    })) { auditSlashUsage(interaction, "Automatisation"); return; }
    if (await handleV4SlashInteraction(interaction, settings[interaction.guildId])) {
      const category = ECONOMY_V4_COMMANDS.has(interaction.commandName)
        ? "Économie PND"
        : "Commande V4";
      auditSlashUsage(interaction, category);
      return;
    }
    if (await handleEconomyInteraction(interaction)) { auditSlashUsage(interaction, "Économie PND"); return; }
    if (await handleMusicPick(interaction)) return;
    if (await handleMusicInteraction(interaction)) { auditSlashUsage(interaction, "Musique & radio"); return; }
    await handleVoiceInteraction(interaction, settings[interaction.guildId]);
    await handleSavedSlashCommand(interaction);
  }).catch(async (error) => {
    if (error?.code === "OWNER_PROTECTED" || error?.code === "BLR_PROTECTED") {
      const payload = { content: error.message, ephemeral: true, allowedMentions: { parse: [] } };
      await (interaction.deferred || interaction.replied ? interaction.followUp(payload) : interaction.reply(payload)).catch(() => {});
      return;
    }
    console.error("[bot] interaction_error:", error?.message ?? "Unknown error");
    record("interaction_error");
    await reportInteractionFailure(interaction);
  }).finally(() => watchdog.settle());
});

// Base centrale (quotas, sanctions, journaux) : jamais bloquante au démarrage.
// Seul FWU prévient (Logs Hub de chaque serveur source + MP à l'owner), pour éviter 5 alertes identiques.
async function notifySharedDb(kind) {
  const alert = SHARED_DB_ALERTS[kind];
  if (!alert) return;
  if (!client.isReady()) await new Promise((resolve) => client.once("clientReady", resolve)); // l'alerte peut précéder la connexion
  for (const guild of client.guilds.cache.values()) {
    if (isLogsHub(guild.id) || !guildAllowed(guild.id, ALLOWED_GUILDS)) continue;
    auditLog(guild, settings[guild.id], alert.title, alert.description, alert.color);
  }
  const ownerId = String(process.env.PND_OWNER_DISCORD_ID ?? "").trim();
  if (/^\d{17,20}$/.test(ownerId)) {
    const owner = await client.users.fetch(ownerId).catch(() => null);
    await owner?.send(`${alert.title}\n${alert.description}`).catch(() => {});
  }
}
await startSharedLayer({ record, notify: IS_FWU ? notifySharedDb : null, profile: RUNTIME.profile });
if (IS_FWU) startUsageRetention({ record });
if (IS_FWU) { try { if (recoverAgentMissions() > 0) record("agents_missions_recovered"); } catch { record("agents_recovery_error"); } }
startFreezeRefresh(() => ALLOWED_GUILDS.filter((guildId) => !isLogsHub(guildId)));
if (IS_FWU) startFreezeExpiry({ client, bot: RUNTIME.profile, record, audit: (guild, title, description) => auditLog(guild, settings[guild.id], title, description, 0x38bdf8) });
if (IS_FWU) startNotesRetention({ record });
if (IS_FWU) startLogMaintenance({ client, record, sources: () => activeSourceGuildIds().filter((guildId) => guildAllowed(guildId, ALLOWED_GUILDS)) });
startStaffAbuseAlerts({ client, bot: RUNTIME.profile, getSettings: (guildId) => settings[guildId], record, audit: (guild, title, description) => auditLog(guild, settings[guild.id], title, description, 0xef4444) });
await sync();
setInterval(sync, 20_000);
setInterval(reportStatus, 20_000);
startGamesScheduler(client, record, () => carriesDomain("event"));
startAutomationScheduler(client, record, () => serves("suckme"));
// Silent-crash guard: a failed login or a long disconnection stops the process with an
// error, so PM2 restarts it and counts it instead of showing a dead bot as "online".
// Each failure waits longer before restarting (30 s → 8 min); after 6 failures in a row the
// bot stops for good (exit code ignored by PM2) and the diagnostic shows it in red.
let stoppingOffline = false;
function stopOffline(reason, detail = "") {
  if (stoppingOffline) return;
  stoppingOffline = true;
  const sessionLimit = parseSessionLimit(detail);
  let plan = { failures: 1, stop: false, delayMs: 30_000, exitCode: 1 };
  if (sessionLimit) {
    // Not a crash series: wait for Discord's reset without burning another session start.
    plan = { failures: 0, stop: false, delayMs: sessionLimit.delayMs, exitCode: 1 };
    try { recordGatewayWait(db, RUNTIME.profile, Date.now() + sessionLimit.delayMs, "session_limit"); } catch { /* diagnostic only */ }
    console.error(`⏳ ${BOT_LABEL} : limite quotidienne de connexions Discord atteinte. Attente de ${Math.round(sessionLimit.delayMs / 60_000)} min avant le prochain essai${sessionLimit.resetAt ? ` (reset ${new Date(sessionLimit.resetAt).toISOString()})` : ""}.`);
  } else {
    try { plan = recordGatewayFailure(db, RUNTIME.profile, reason); } catch { /* keep the default pause */ }
  }
  if (!sessionLimit) console.error(`❌ ${BOT_LABEL} : pas de connexion à Discord (${reason}, échec ${plan.failures}). Vérifie le token et les intents « Server Members » et « Message Content ».`);
  if (!sessionLimit) console.error(plan.stop
    ? `⛔ ${BOT_LABEL} s'arrête définitivement après ${plan.failures} échecs. Corrige puis relance : pm2 restart ${process.env.name ?? "<processus>"}`
    : `↻ Nouvel essai dans ${Math.round(plan.delayMs / 1000)} s.`);
  record("gateway_error");
  clearConnectedMarker();
  try { gate.release(); } catch { /* the lease expires on its own */ }
  try { client.destroy(); } catch { /* already closed */ }
  setTimeout(() => process.exit(plan.exitCode), Math.max(1_000, plan.delayMs));
}
clearConnectedMarker();
clearSessionWaitMarker();
// Session budget guard (bot/session-budget.js): every start spends one of Discord's ~1000 daily
// session starts, so a restart loop (crash, memory restart, deploy) is slowed down here, and the
// last few starts are kept in reserve. The startup watchdog only starts once the login really begins.
const loginPlan = await planGatewayLogin({ db, profile: RUNTIME.profile, token: DISCORD_TOKEN, reserve: sessionReserveFromEnv(process.env.PND_SESSION_RESERVE) });
if (loginPlan.waitMs > 0) {
  const minutes = Math.max(1, Math.round(loginPlan.waitMs / 60_000));
  console.error(loginPlan.reason === "session_reserve"
    ? `⏳ ${BOT_LABEL} : plus que ${loginPlan.remaining} connexions Discord disponibles aujourd'hui. Attente de ${minutes} min (réinitialisation Discord) avant de se connecter${RUNTIME.profile === "fwu" ? "" : " ; le bot principal couvre ce domaine en attendant"}.`
    : `⏳ ${BOT_LABEL} : ${loginPlan.recentStarts} démarrages en moins de 6 h (boucle de redémarrage ?). Pause de ${minutes} min avant de se connecter pour ne pas épuiser les connexions Discord.`);
  // Visible sur la page d’état : un bot en pause n’est pas en panne, ne pas le relancer.
  record(loginPlan.reason === "session_reserve" ? "gateway_wait_reserve" : "gateway_wait_restarts");
  writeSessionWaitMarker(Date.now() + loginPlan.waitMs, loginPlan.reason);
  try { recordGatewayWait(db, RUNTIME.profile, Date.now() + loginPlan.waitMs, loginPlan.reason); } catch { /* diagnostic only */ }
  await new Promise((resolve) => setTimeout(resolve, loginPlan.waitMs));
}
clearSessionWaitMarker();
try { clearGatewayWait(db, RUNTIME.profile); } catch { /* diagnostic only */ }
try { recordGatewayStart(db, RUNTIME.profile); } catch { /* diagnostic only */ }
const gatewayWatchdog = createGatewayWatchdog({ isReady: () => client.isReady(), exit: stopOffline });
setInterval(() => gatewayWatchdog.check(), 15_000).unref?.();
client.login(DISCORD_TOKEN).catch((error) => { console.error(`[login] ${BOT_LABEL} : ${String(error?.message ?? error).slice(0, 200)}`); stopOffline(error?.code ?? error?.name ?? "login_failed", String(error?.message ?? "")); });
