// // Mission 04 B-12 : tâches de démarrage (clientReady) extraites de bot/index.js sans changement de comportement.
// // Les valeurs propres au processus arrivent par ctx (accesseurs vivants, mutateurs pour celles réassignées).
import { sendMonthlyAiReport } from "../ai-usage.js";
import { flushAnalyticsMetrics } from "../analytics-buffer.js";
import { primeAntiMoveAuditSnapshots } from "../anti-move.js";
import { runAutoconfig } from "../autoconfig.js";
import { previewScheduledAutomationRules } from "../automation-rules-runtime.js";
import { recoverInterruptedAutomationRuns } from "../automation-rules.js";
import { sweepBlr } from "../blr-commands.js";
import { BOT_PROFILES, countLostRelayedLogs, currentHostedProfiles, requeueRelayedLog, takeRelayedLogs } from "../bot-runtime.js";
import { startInvestmentMaintenance } from "../business-investments-maintenance.js";
import { runCascade, startCascade } from "../cascade.js";
import { jackpotAmount } from "../casino/store.js";
import { createClientStudioSender, publishDueDrafts, recoverInterruptedStudioPublishes } from "../creator-studio.js";
import { db } from "../database.js";
import { recoverInterruptedDmAllJobs } from "../dmall.js";
import { grantPnd, reconcilePendingEconomy, settleExpiredEconomyAuctions, transferEconomyRole } from "../economy.js";
import { pruneEvents } from "../event-bus.js";
import { expireBounties } from "../features/bounty.js";
import { communityAutoconfig, runBirthdays, runReminders, tickVoiceXp } from "../features/community.js";
import { takeInflationAlerts } from "../features/economy-balance.js";
import { runCountdowns } from "../features/event-countdown.js";
import { economyText, runLoanCollection, runWealthTax } from "../features/fisc.js";
import { aliasReportText, claimDueAliasReports, markEventLive } from "../features/pndevent-retirement.js";
import { expirePendingInvoices, runInvoiceCollection, sendExpiryNotices } from "../features/fisc-invoices.js";
import { runAutoBankruptcies, sendBankruptcyNotices } from "../features/fisc-bankruptcy.js";
import { expireTempChannels, sendWeeklySummary } from "../features/fwu-plus.js";
import { runInvestPlusJobs } from "../features/investplus-commands.js";
import { runInviteRewards } from "../features/invite-rewards.js";
import { runMemberOfMonth } from "../features/member-of-month.js";
import { removeColourRole } from "../features/perks.js";
import { runPndDrops } from "../features/pnd-drop.js";
import { runQotd } from "../features/qotd.js";
import { awardRichestOfMonth } from "../features/richest-month.js";
import { announceUpdateResult } from "../features/self-update.js";
import { runSeniority } from "../features/seniority.js";
import { runStatChannels } from "../features/stat-channels.js";
import { ladderOf, runAnnouncements, runMeetingReminders, runStaffShiftExpiry, runTempRoles, saveLadder } from "../features/suckme.js";
import { runTicketReminders } from "../features/ticket-followup.js";
import { announceTournaments } from "../features/tournament.js";
import { runVersusExpiry } from "../features/versus.js";
import { clearGatewayFailures, writeConnectedMarker } from "../gateway-watchdog.js";
import { registerBotIdentity } from "../guard/anti-nuke.js";
import { runNightMode } from "../guard/night-mode.js";
import { checkMfa, isRaidActive, raidAutoExit } from "../guard/raid-protection.js";
import { expireTempbans } from "../guard/tempban.js";
import { pruneGuardianReviews, pruneGuardianRiskSignals } from "../guardian-risk.js";
import { enforceGuildAllowlist, guildAllowed } from "../guild-guard.js";
import { captureGuildInviteSnapshot } from "../invite-attribution.js";
import { checkLiveAlerts } from "../live-alerts.js";
import { logEvent } from "../log-events.js";
import { LOGS_HUB_GUILD_ID, inspectLogsHub, isLogsHub, lastLogsHubFailure } from "../logs-hub.js";
import { sendCentralLog, systemLogEmbed } from "../logs.js";
import { currentlyPlayingTitle, startConfiguredRadios } from "../music/music.js";
import { startOrganizationMaintenance } from "../organization-maintenance.js";
import { startGuideRefresh } from "../permission-guide.js";
import { expirePendingPndIntelligenceActions, recoverInterruptedPndIntelligenceActions } from "../pnd-intelligence.js";
import { parsePndOwnerId } from "../pnd-owner-policy.js";
import { applyBotDescription, startPresence } from "../presence.js";
import { recoverInterruptedRankAllJobs } from "../rankall-runner.js";
import { pruneResumeEvents } from "../resume.js";
import { sweepServerTagRoles } from "../server-tag-role.js";
import { guardedJob } from "../shared/guarded-job.js";
import { globalMaintenanceState, maintenanceState } from "../stability.js";
import { expireFrozenChannels, msUntilWeeklyReport, sendSanctionEndReminders, sendWeeklyStaffReports } from "../systems/garde/commands.js";
import { reconcileProtectedNicknames } from "../systems/lockname/commands.js";
import { expireMalus } from "../systems/malus/commands.js";
import { runStaffRoutine } from "../systems/sysplus/staff-routine.js";
import { runTemporarySysPlus } from "../systems/sysplus/temporary.js";
import { runTemporaryWhitelist } from "../systems/sysplus/whitelist-temporary.js";
import { expireWaoufActions } from "../systems/waouf/commands.js";
import { purgeExpiredTranscripts } from "../ticket-records.js";
import { onTier0Degraded, primeTier0Members } from "../tier0-shield.js";
import { expireVoiceAccessRequests } from "../voice-access-store.js";
import { reconcileActiveVoiceSessions } from "../voice-audit.js";
import { expireVoiceMenottes, reconcileVoiceMenottes } from "../voice-commands.js";
import { reconcileTempVoices } from "../voice-v2.js";
import { processPendingWetBans, processPendingWetUnbans } from "../wet.js";
import { getVoiceConnections } from "@discordjs/voice";

/** ctx : accès différés à l'état de bot/index.js (23 noms). */
export function registerReadyTasks(client, ctx) {
client.once("clientReady", () => {
  // BLR : vérification de tous les BLR au démarrage (rôles donnés pendant une panne), puis
  // expiration automatique (contrôle chaque minute).
  // GUARD : double authentification non exigée → alerte ; sortie automatique du mode raid.
  if (ctx.serves("guard")) {
    // Resume durable /unwet jobs after restarts and retry Discord permission/network failures.
    void processPendingWetUnbans(client, { record: ctx.record }).catch(() => ctx.record("wet_unban_recovery_error"));
    void processPendingWetBans(client, { record: ctx.record }).catch(() => ctx.record("wet_ban_recovery_error"));
    setInterval(() => {
      void processPendingWetUnbans(client, { record: ctx.record }).catch(() => ctx.record("wet_unban_recovery_error"));
      void processPendingWetBans(client, { record: ctx.record }).catch(() => ctx.record("wet_ban_recovery_error"));
    }, 60_000).unref?.();
    for (const guild of client.guilds.cache.values()) if (ctx.guardWatch(guild)) void checkMfa(guild, { settings: ctx.settings[guild.id] }).catch(() => {});
    setInterval(() => { void raidAutoExit(client, { getSettings: (guildId) => ctx.settings[guildId] }).catch(() => ctx.record("guild_guard_error")); }, 60_000).unref?.();
    // AutoMod natif de Discord, posé une seule fois par serveur (jamais recréé si le staff le supprime).
    // PND_NATIVE_AUTOMOD=off pour ne pas le poser.
    if (String(process.env.PND_NATIVE_AUTOMOD ?? "").trim().toLowerCase() !== "off") setTimeout(() => void ctx.installNativeAutomodOnce(), 30_000).unref?.();
  }
  if (ctx.serves("suckme")) startGuideRefresh({ client, getSettings: (guildId) => ctx.settings[guildId], guildIds: () => ctx.ALLOWED_GUILDS.filter((guildId) => !isLogsHub(guildId)), record: ctx.record });
  if (ctx.serves("suckme")) {
    const blrGuilds = () => ctx.ALLOWED_GUILDS.filter((guildId) => !isLogsHub(guildId));
    void sweepBlr(client, { guildIds: blrGuilds(), record: ctx.record }).catch(() => ctx.record("blr_error"));
    setInterval(() => { void sweepBlr(client, { guildIds: blrGuilds(), record: ctx.record }).catch(() => ctx.record("blr_error")); }, 10 * 60_000).unref?.();
  }
  writeConnectedMarker();
  try { clearGatewayFailures(db, ctx.RUNTIME.profile); } catch { /* diagnostic only */ }
  if (!ctx.IS_FWU) ctx.tickDomainLease();
  // Every FWU bot records its Discord id so GUARD's anti-nuke never targets its siblings.
  try { registerBotIdentity(ctx.RUNTIME.profile, client.user.id); } catch { ctx.record("bot_identity_error"); }
  // FWU community jobs: voice XP (1 min), reminders (30 s), birthdays (5 min).
  const communityGuilds = () => [...client.guilds.cache.values()].filter((g) => guildAllowed(g.id, ctx.ALLOWED_GUILDS) && !isLogsHub(g.id));
  // Statut riche : chaque bot affiche sa propre rotation (réglable dans bots.json).
  startPresence(client, {
    profile: ctx.RUNTIME.profile, label: ctx.BOT_LABEL, prefix: ctx.OWN_PREFIX, guilds: communityGuilds, onError: () => ctx.record("presence_error"),
    // Statut qui réagit : mode raid (GUARD), musique en cours (FDPDLAVOC), cagnotte (LE FISC).
    events: () => ({
      maintenance: (globalMaintenanceState() ?? maintenanceState(ctx.RUNTIME.profile)) ? ((globalMaintenanceState() ?? maintenanceState(ctx.RUNTIME.profile)).message ?? true) : null,
      raidActive: communityGuilds().some((guild) => isRaidActive(guild.id)),
      nowPlaying: ctx.serves("fdpdlavoc") ? currentlyPlayingTitle() : null,
      jackpot: ctx.serves("fisc") ? communityGuilds().reduce((max, guild) => Math.max(max, Number(jackpotAmount(guild.id) ?? 0)), 0) : null,
    }),
  });
  const descriptionTimer = setInterval(() => { void applyBotDescription(client, ctx.RUNTIME.profile).catch(() => ctx.record("presence_error")); }, 60_000);
  descriptionTimer.unref?.();
  // One-time automatic configuration (channels, roles, staff ladder) once leases are settled.
  setTimeout(() => {
    void runAutoconfig(communityGuilds(), (domain) => ctx.serves(domain) && (ctx.IS_FWU ? domain === "fwu" : domain !== "fwu"), { ...communityAutoconfig, ladder: ladderOf, saveLadder }, (guild, line) => {
      console.log(`[autoconfig] ${guild.name} : ${line}`);
      ctx.auditLog(guild, ctx.settings[guild.id], "⚙️ Configuration automatique", line, 0xe21d2f);
    }).catch(() => ctx.record("autoconfig_error"));
  }, 45_000).unref?.();
  setInterval(guardedJob("levels_error", () => (ctx.serves("fwu") ? tickVoiceXp(communityGuilds()) : undefined), (code) => ctx.record(code)), 60_000).unref?.();
  setInterval(guardedJob("reminders_error", () => (ctx.serves("fwu") ? runReminders(client) : undefined), (code) => ctx.record(code)), 30_000).unref?.();
  setInterval(() => { if (ctx.serves("fwu")) void runBirthdays(communityGuilds()).catch(() => ctx.record("birthdays_error")); }, 5 * 60_000).unref?.();
  // SUCK ME: tell the OWNER how the last /maj ended (checked every 2 minutes).
  setInterval(guardedJob("update_announce_error", () => (ctx.serves("suckme") ? announceUpdateResult(client) : undefined), (code) => ctx.record(code)), 2 * 60_000).unref?.();
  // Politique OWNER (2026-11-30) : aucune mise à jour automatique à 08 h.
  // La commande /maj reste disponible, manuelle et réservée à l'OWNER.
  // SUCK ME animation: question of the day, checked every 5 minutes (Paris time).
  setInterval(() => { if (ctx.serves("suckme")) void runQotd(communityGuilds()).catch(() => ctx.record("qotd_error")); }, 5 * 60_000).unref?.();
  // LE FISC : récompenses d'invitation (invité resté 7 jours), vérifiées toutes les heures.
  setInterval(() => { if (ctx.serves("fisc")) void runInviteRewards(client, { isAllowedGuild: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id) }).catch(() => ctx.record("invite_rewards_error")); }, 60 * 60_000).unref?.();
  // LE FISC : primes sans preneur remboursées après 7 jours.
  setInterval(() => { if (ctx.serves("fisc")) { try { expireBounties(); } catch { ctx.record("bounty_error"); } } }, 30 * 60_000).unref?.();
  // GUARD : mode nuit planifié (mode lent, verrouillage, anti-raid renforcé), vérifié chaque minute.
  setInterval(() => { if (ctx.serves("guard")) void runNightMode(client, { isAllowedGuild: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id), notify: async (guild, text) => ctx.auditLog(guild, ctx.settings[guild.id], "🌙 Mode nuit", text) }).catch(() => ctx.record("night_mode_error")); }, 60_000).unref?.();
  // SUCK ME : salons compteurs (membres, en vocal, boosts), renommés au plus toutes les 10 minutes.
  setInterval(() => { if (ctx.serves("fisc")) void runPndDrops(client, { isAllowedGuild: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id) }).catch(() => ctx.record("drop_error")); }, 60_000).unref?.();
  setInterval(() => { if (ctx.serves("suckme")) void runSeniority(client, { isAllowedGuild: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id), announce: motmAnnounce }).catch(() => ctx.record("seniority_error")); }, 60 * 60_000).unref?.();
  // Alias /pndevent (décision 166) : date de mise en service de /event par serveur, puis bilan au staff après 30 jours.
  const eventAliasJob = () => {
    if (!ctx.carriesDomain("event")) return;
    try {
      const allowed = (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id) && client.guilds.cache.has(id);
      for (const guild of client.guilds.cache.values()) if (allowed(guild.id)) markEventLive(guild.id);
      for (const report of claimDueAliasReports(Date.now(), { isAllowedGuild: allowed })) {
        const guild = client.guilds.cache.get(report.guildId);
        if (guild) ctx.auditLog(guild, ctx.settings[guild.id], "📅 Ancien nom /pndevent", aliasReportText(report));
      }
    } catch { ctx.record("event_error"); }
  };
  eventAliasJob();
  setInterval(eventAliasJob, 60 * 60_000).unref?.();
  setInterval(() => { if (ctx.carriesDomain("event")) void runCountdowns(client, { isAllowedGuild: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id) }).catch(() => ctx.record("countdown_error")); }, 60_000).unref?.();
  // /wl temp (décision 109) : la WHITELIST échue est retirée par le bot qui porte /wl.
  setInterval(() => { if (ctx.serves("fwu")) void runTemporaryWhitelist(client, { isAllowedGuild: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id), notify: (guild, title, description) => sendCentralLog(guild, ctx.settings[guild.id], systemLogEmbed({ category: "staff", title, description, color: 0xf59e0b })) }).catch(() => ctx.record("whitelist_temporary_error")); }, 60_000).unref?.();
  setInterval(() => { if (ctx.serves("suckme")) void runTemporarySysPlus(client, { isAllowedGuild: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id), notify: (guild, title, description, components = []) => sendCentralLog(guild, ctx.settings[guild.id], systemLogEmbed({ category: "staff", title, description, color: 0xf59e0b }), [], components) }).catch(() => ctx.record("sysplus_temporary_error")); }, 5 * 60_000).unref?.();
  setInterval(() => { if (ctx.serves("suckme")) void runStaffRoutine(client, { isAllowedGuild: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id), getSettings: (id) => ctx.settings[id] }).catch(() => ctx.record("staff_routine_error")); }, 60 * 60_000).unref?.();
  // Membre du mois : clôture le 1er (heure de Paris), rôles expirés retirés ; contrôle toutes les heures.
  const motmAnnounce = async (guild, channelId, content, winnerId) => {
    const channel = guild.channels.cache.get(channelId) ?? await guild.channels.fetch(channelId).catch(() => null);
    await channel?.send?.({ content, allowedMentions: { users: [winnerId] } });
  };
  setInterval(() => { if (ctx.serves("suckme")) void runMemberOfMonth(client, { isAllowedGuild: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id), announce: motmAnnounce }).catch(() => ctx.record("motm_error")); }, 60 * 60_000).unref?.();
  setInterval(() => { if (ctx.serves("suckme")) void runStatChannels(client, { isAllowedGuild: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id) }).catch(() => ctx.record("stat_channels_error")); }, 60_000).unref?.();
  // SUCK ME jobs: expired temporary roles and scheduled announcements (every minute).
  setInterval(() => {
    if (!ctx.serves("suckme")) return;
    void runTempRoles(client).catch(() => ctx.record("suckme_job_error"));
    void runAnnouncements(client).catch(() => ctx.record("suckme_job_error"));
    try { runStaffShiftExpiry(); } catch { ctx.record("suckme_job_error"); }
    void runMeetingReminders(client).catch(() => ctx.record("suckme_job_error"));
  }, 60_000).unref?.();
  // LE FISC: /jeu invitations (2 min), idle players (3 min) and idle hangman games (10 min).
  setInterval(guardedJob("ticket_followup_error", () => (ctx.carriesDomain("dispatch") ? runTicketReminders(client, { settingsFor: (id) => ctx.settings[id] ?? null, isAllowedGuild: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id), record: ctx.record }) : undefined), (code) => ctx.record(code)), 15 * 60_000).unref?.();
  setInterval(guardedJob("versus_error", () => (ctx.serves("fisc") ? runVersusExpiry(client).then(() => announceTournaments(client)) : undefined), (code) => ctx.record(code)), 60_000).unref?.();
  // LE FISC jobs: weekly wealth tax and overdue loans (hourly checks).
  setInterval(() => {
    if (!ctx.serves("fisc")) return;
    // Independent jobs: a failing wealth tax must not block overdue loan collection (and vice versa).
    try { runWealthTax(communityGuilds().map((g) => g.id)); } catch { ctx.record("fisc_job_error"); }
    try { runLoanCollection(); } catch { ctx.record("fisc_job_error"); }
    try { runInvoiceCollection(); } catch { ctx.record("fisc_job_error"); }
    // Factures non acceptées depuis 7 jours (décision 166) : expirées sans débit, puis émetteur et destinataire prévenus.
    try { expirePendingInvoices(); } catch { ctx.record("fisc_job_error"); }
    void sendExpiryNotices(client, { isAllowedGuild: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id), record: ctx.record }).catch(() => ctx.record("fisc_job_error"));
    // Faillites automatiques (décision 159), après le recouvrement : créanciers et membre prévenus en privé.
    try {
      for (const done of runAutoBankruptcies(Date.now(), { isAllowedGuild: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id) && client.guilds.cache.has(id) })) {
        const guild = client.guilds.cache.get(done.guildId);
        if (!guild) continue;
        void sendBankruptcyNotices(client, done, guild.name).catch(() => ctx.record("fisc_job_error"));
        ctx.auditLog(guild, ctx.settings[guild.id], "📉 Faillite automatique", `<@${done.userId}> : saisi ${done.seized} PND, dettes effacées ${done.erased} PND${done.compensated ? `, compensé par la caisse ${done.compensated} PND` : ""}.`);
      }
    } catch { ctx.record("fisc_job_error"); }
    // Équilibre de l'économie (décision 77) : alerte au staff, au plus une fois par jour et par serveur.
    try {
      for (const alert of takeInflationAlerts(communityGuilds().map((g) => g.id))) {
        const guild = client.guilds.cache.get(alert.guildId);
        if (guild) ctx.auditLog(guild, ctx.settings[guild.id], "📈 Économie — les PND grimpent vite", `${economyText(guild.id)}\n\n${alert.config.enabled ? "Le régulateur freine déjà les gains." : "Active le frein avec `/impots regulateur actif:true` (dans `/menu` de LE FISC)."}`);
      }
    } catch { ctx.record("fisc_job_error"); }
  }, 60 * 60_000).unref?.();
  // Invest + jobs: reminders before the due date, then expirations (every 5 minutes).
  setInterval(() => {
    if (!ctx.serves("investplus")) return;
    void runInvestPlusJobs(client, { isAllowedGuild: (gid) => guildAllowed(gid, ctx.ALLOWED_GUILDS) && !isLogsHub(gid), settingsFor: (gid) => ctx.settings[gid] ?? null })
      .catch(() => ctx.record("investplus_job_error"));
  }, 5 * 60_000).unref?.();
  // Creator Studio scheduler: publishes due drafts only on allowlisted guilds (MZ stays excluded).
  const studioSender = createClientStudioSender(client, { isAllowedGuild: (gid) => guildAllowed(gid, ctx.ALLOWED_GUILDS) && !isLogsHub(gid) });
  // Each scheduled job checks its domain at every tick: exactly one process runs it.
  setInterval(() => {
    if (!ctx.serves("suckme")) return;
    try { recoverInterruptedStudioPublishes(); } catch { ctx.record("creator_studio_recovery_error"); }
    publishDueDrafts({ sender: studioSender }).catch(() => {});
  }, 60_000).unref?.();
  // Palier 0 : PostgreSQL injoignable sans cache → instantané durable utilisé (au plus un signal / 10 min / serveur).
  const tier0DegradedAt = new Map();
  onTier0Degraded((guildId) => {
    const last = tier0DegradedAt.get(guildId) ?? 0;
    if (Date.now() - last < 600_000) return;
    tier0DegradedAt.set(guildId, Date.now());
    ctx.record("tier0_degraded_snapshot");
  });
  for (const guild of client.guilds.cache.values()) {
    if (ctx.serves("fwu") && guildAllowed(guild.id, ctx.ALLOWED_GUILDS) && !isLogsHub(guild.id)) {
      void captureGuildInviteSnapshot(guild).then((result) => { if (!result.captured) ctx.record("invite_snapshot_unavailable"); }).catch(() => ctx.record("invite_snapshot_error"));
    }
    // Rôle 0 % intouchable : repère les membres protégés (utile pour annuler un bannissement).
    if (guildAllowed(guild.id, ctx.ALLOWED_GUILDS) && !isLogsHub(guild.id)) void primeTier0Members(guild).catch(() => ctx.record("tier0_error"));
  }
  ctx.record("connected");
  if (ctx.serves("suckme")) {
    try {
      const recovered = recoverInterruptedAutomationRuns(Date.now());
      if (recovered) ctx.record("automation_interrupted_runs_marked_for_review");
    } catch { ctx.record("automation_recovery_error"); }
    try {
      const recovered = recoverInterruptedStudioPublishes();
      if (recovered) ctx.record("creator_studio_interrupted_publications_marked_for_review");
    } catch { ctx.record("creator_studio_recovery_error"); }
  }
  // Analytics counters are buffered in memory per process: every bot flushes its own.
  flushAnalyticsMetrics();
  const analyticsTimer = setInterval(() => flushAnalyticsMetrics(), 60_000);
  analyticsTimer.unref?.();
  if (ctx.serves("fwu")) try { if (recoverInterruptedPndIntelligenceActions()) ctx.record("pnd_intelligence_interrupted_actions_marked_unknown"); } catch { ctx.record("pnd_intelligence_recovery_error"); }
  // Synchronous SQLite call inside a timer: an exception here would be uncaught and stop the process.
  const intelligenceExpiryTimer = setInterval(() => {
    if (!ctx.serves("fwu")) return;
    try { expirePendingPndIntelligenceActions(); } catch { ctx.record("pnd_intelligence_recovery_error"); }
  }, 60_000);
  intelligenceExpiryTimer.unref?.();
  const guardianRetentionTimer = setInterval(() => {
    if (!ctx.serves("guard")) return;
    try { pruneGuardianRiskSignals(); pruneGuardianReviews(); } catch { ctx.record("guardian_retention_error"); }
  }, 6 * 60 * 60_000);
  guardianRetentionTimer.unref?.();
  if (ctx.serves("guard")) try { pruneGuardianRiskSignals(); pruneGuardianReviews(); } catch { ctx.record("guardian_retention_error"); }
  const scheduledAutomationTimer = setInterval(guardedJob("automation_schedule_error", () => {
    if (!ctx.serves("suckme")) return;
    return previewScheduledAutomationRules(client, ctx.ALLOWED_GUILDS.filter((guildId) => !isLogsHub(guildId)), Date.now(), ctx.record);
  }, (code) => ctx.record(code)), 60_000);
  scheduledAutomationTimer.unref?.();
  if (ctx.serves("suckme")) void previewScheduledAutomationRules(client, ctx.ALLOWED_GUILDS.filter((guildId) => !isLogsHub(guildId)), Date.now(), ctx.record);
  if (ctx.serves("suckme")) try {
    const approximateSessions = reconcileActiveVoiceSessions(client, Date.now(), (guildId) => guildAllowed(guildId, ctx.ALLOWED_GUILDS) && !isLogsHub(guildId));
    if (approximateSessions) ctx.record("voice_sessions_reconciled");
  } catch {
    ctx.record("voice_sessions_reconcile_error");
  }
  if (ctx.IS_FWU) {
    const logsGuild = client.guilds.cache.get(LOGS_HUB_GUILD_ID);
    const report = logsGuild ? inspectLogsHub(logsGuild) : { ready: false };
    ctx.record(report.ready ? "logs_hub_verified" : "logs_hub_incomplete");
  }
  if (ctx.serves("fdpdlavoc")) void reconcileTempVoices(client, ctx.record, ctx.settings).catch(() => ctx.record("temp_voice_reconcile_error"));
  startOrganizationMaintenance(client, ctx.ALLOWED_GUILDS.filter((guildId) => !isLogsHub(guildId)), ctx.record, () => ctx.serves("fwu"));
  startInvestmentMaintenance(client, ctx.ALLOWED_GUILDS.filter((guildId) => !isLogsHub(guildId)), ctx.record, () => ctx.serves("fisc"));
  void enforceGuildAllowlist(client, ctx.ALLOWED_GUILDS, ctx.record);
  if (ctx.IS_FWU) {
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
          const delivered = await sendCentralLog(guild, item.hubOnly ? null : ctx.settings[guild.id], item.embed, item.hubOnly ? [] : item.fallbackChannelIds, item.components, item.allowedUserIds, { skipObservers: item.attempts > 0 || item.hubOnly === true, archived: true, noQueue: true, category: item.category ?? null, mentionRoleIds: item.mentionRoleIds ?? [], sourceProfile: item.sourceProfile ?? null }).catch(() => false);
          if (!delivered) {
            ctx.record("central_log_error"); requeueRelayedLog(item);
            const why = lastLogsHubFailure();
            if (why && Date.now() - lastRelayWarning > 60_000) { lastRelayWarning = Date.now(); console.error(`[relais de logs] non livré : ${why.reason}`); }
          }
        }
      })().catch(() => ctx.record("log_relay_error")).finally(() => { relaying = false; });
    }, 2_000);
    relayTimer.unref?.();
    const resumeRetentionTimer = setInterval(() => { try { pruneResumeEvents(); } catch { ctx.record("resume_retention_error"); } }, 60 * 60_000);
    resumeRetentionTimer.unref?.();
    // Hand-over to FDPDLAVOC: once it holds the voice domain, FWU leaves the voice channels it still occupies.
    const voiceHandoverTimer = setInterval(() => {
      if (ctx.serves("fdpdlavoc")) return;
      for (const connection of getVoiceConnections().values()) {
        try { connection.destroy(); ctx.record("voice_handed_over"); } catch { ctx.record("voice_handover_error"); }
      }
    }, 30_000);
    voiceHandoverTimer.unref?.();
  }

  // Merge the V4 command surface one command at a time. A bulk PUT would wipe
  // commands created from the dashboard (custom commands) or by other tools.
  void ctx.registerSlashCommands();
  setInterval(() => {
    if (ctx.MONOBOT || !client?.isReady?.()) return;
    const next = currentHostedProfiles(ctx.RUNTIME.profile);
    if (!next) return; // base illisible : on garde l'état actuel
    if (next.length === ctx.HOSTED.size && next.every((id) => ctx.HOSTED.has(id))) return;
    ctx.HOSTED = new Set(next);
    console.log(`[flotte] ${ctx.BOT_LABEL} héberge : ${next.length ? next.map((id) => BOT_PROFILES[id].label).join(", ") : "aucun bot"}.`);
    void ctx.registerSlashCommands();
  }, 5 * 60_000).unref?.();

  void ctx.reportStatus();
  if (ctx.serves("fisc")) void ctx.reportEconomy();
  if (ctx.serves("fwu")) void checkLiveAlerts(client, ctx.settings, ctx.record).catch(() => ctx.record("live_alert_feed_error"));
  const liveAlertsTimer = setInterval(() => { if (ctx.serves("fwu")) void checkLiveAlerts(client, ctx.settings, ctx.record).catch(() => ctx.record("live_alert_feed_error")); }, 60_000);
  liveAlertsTimer.unref?.();
  const economyTimer = setInterval(() => { if (ctx.serves("fisc")) void ctx.reportEconomy(); }, 5 * 60_000);
  economyTimer.unref?.();
  if (ctx.serves("fwu")) { void ctx.reportActivity(); void ctx.reportAdmin?.(); }
  const activityTimer = setInterval(() => { if (ctx.serves("fwu")) { void ctx.reportActivity(); void ctx.reportAdmin?.(); } }, 15 * 60_000);
  activityTimer.unref?.();
  const auctionSettlementTimer = setInterval(() => {
    if (!client.isReady() || !ctx.serves("fisc")) return;
    void settleExpiredEconomyAuctions(Date.now(), async (transfer) => {
      const guild = await client.guilds.fetch(transfer.guildId);
      return transferEconomyRole(guild, transfer);
    }).then((result) => {
      if (result.sold || result.expired) ctx.record("auction_settled");
      if (result.failed) ctx.record("auction_settlement_error");
    }).catch(() => ctx.record("auction_settlement_error"));
  }, 60_000);
  auctionSettlementTimer.unref?.();
  // GUARD : fin des bans temporaires (reprise par le bot principal si GUARD est arrêté).
  const tempbanTimer = setInterval(() => {
    if (!client.isReady() || !ctx.serves("guard")) return;
    void expireTempbans({
      guildFor: (guildId) => (guildAllowed(guildId, ctx.ALLOWED_GUILDS) && !isLogsHub(guildId) ? client.guilds.cache.get(guildId) ?? null : null),
      onLifted: (guild, row) => {
        ctx.record("tempban_lifted");
        void logEvent(guild, ctx.settings[guild.id], { category: "moderation", action: "unban", severity: "notice", targetId: row.user_id, details: `Fin du ban temporaire${row.case_id ? ` (dossier #${row.case_id})` : ""} : débanni automatiquement.`, bot: ctx.RUNTIME.profile }).catch(() => {});
      },
      onFailed: (guild, row) => {
        ctx.record("tempban_error");
        void logEvent(guild, ctx.settings[guild.id], { category: "moderation", action: "unban", severity: "warning", targetId: row.user_id, details: "Ban temporaire arrivé à échéance mais Discord refuse le débannissement après 5 essais : à faire à la main.", bot: ctx.RUNTIME.profile }).catch(() => {});
      },
    }).catch(() => ctx.record("tempban_error"));
  }, 60_000);
  tempbanTimer.unref?.();
  const runEconomyReconciliation = (minAgeMs) => reconcilePendingEconomy({
    minAgeMs,
    inspectRoles: async (guildId, { sellerId, buyerId, roleId }) => {
      if (!guildAllowed(guildId, ctx.ALLOWED_GUILDS)) return null;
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
    if (result.settled || result.reopened) ctx.record("economy_pending_reconciled");
    if (result.review) ctx.record("economy_pending_review");
  }).catch(() => ctx.record("economy_reconcile_error"));
  // At startup nothing can be in flight in this process: reconcile immediately.
  // (Split mode: another process may have been mid-purchase, so keep the 10 min margin.)
  if (ctx.serves("fisc")) void runEconomyReconciliation(ctx.gate.servesAll() ? 0 : 10 * 60_000);
  const economyReconcileTimer = setInterval(() => { if (ctx.serves("fisc")) void runEconomyReconciliation(10 * 60_000); }, 10 * 60_000);
  economyReconcileTimer.unref?.();

  // Inter-bot reactions: one process drains the shared bus so a bonus is never
  // paid twice. The bot serving "fwu" owns it; if it is down the events wait.
  if (ctx.serves("fwu")) {
    startCascade();
    const drain = () => void runCascade({
      guildIds: ctx.ALLOWED_GUILDS,
      onEffect: (event, line) => console.log(`[cascade] ${event.kind} → ${line}`),
      onPerkExpired: async ({ guildId, userId, kind }) => {
        if (kind !== "couleur") return;
        const guild = client.guilds.cache.get(guildId);
        if (guild) await removeColourRole(guild, userId).catch(() => {});
      },
    }).catch(() => ctx.record("cascade_error"));
    drain();
    const cascadeTimer = setInterval(drain, 20_000);
    cascadeTimer.unref?.();
    const pruneTimer = setInterval(() => { try { pruneEvents(); } catch { ctx.record("event_prune_error"); } }, 6 * 60 * 60_000);
    pruneTimer.unref?.();
  }
  if (ctx.serves("suckme")) {
    void ctx.reconcileDogLeashes();
    void expireVoiceMenottes(client, ctx.settings).then((count) => { if (count) ctx.record("menotte_expired"); }).catch(() => ctx.record("menotte_expiration_error"));
    void reconcileVoiceMenottes(client, ctx.settings).then((count) => { if (count) ctx.record("menottes_restored"); }).catch(() => ctx.record("menotte_reconcile_error"));
  }
  const menotteExpiryTimer = setInterval(guardedJob("menotte_expiration_error", () => {
    if (!ctx.serves("suckme")) return;
    return expireVoiceMenottes(client, ctx.settings).then((count) => { if (count) ctx.record("menotte_expired"); });
  }, (code) => ctx.record(code)), 30_000);
  menotteExpiryTimer.unref?.();
  if (ctx.serves("fdpdlavoc")) void Promise.resolve().then(() => { const count = expireVoiceAccessRequests(); if (count) ctx.record("voice_access_requests_expired"); }).catch(() => ctx.record("voice_access_expiration_error"));
  const voiceAccessExpiryTimer = setInterval(() => {
    if (!ctx.serves("fdpdlavoc")) return;
    try { const count = expireVoiceAccessRequests(); if (count) ctx.record("voice_access_requests_expired"); }
    catch { ctx.record("voice_access_expiration_error"); }
  }, 30_000);
  voiceAccessExpiryTimer.unref?.();
  if (ctx.serves("fdpdlavoc")) void ctx.reconcilePvLocks();
  if (ctx.serves("suckme")) {
    try { if (recoverInterruptedRankAllJobs()) ctx.record("rankall_interrupted_jobs_marked"); } catch { ctx.record("rankall_recovery_error"); }
    try { if (recoverInterruptedDmAllJobs()) ctx.record("dmall_interrupted_jobs_marked"); } catch { ctx.record("dmall_recovery_error"); }
    void primeAntiMoveAuditSnapshots(client).catch(() => ctx.record("anti_move_snapshot_error"));
  }
  const transcriptPurgeTimer = setInterval(() => {
    if (!ctx.serves("fwu")) return;
    try { if (purgeExpiredTranscripts()) ctx.record("ticket_transcripts_purged"); } catch { ctx.record("ticket_transcript_purge_error"); }
  }, 60 * 60_000);
  transcriptPurgeTimer.unref?.();
  if (ctx.serves("fwu")) try { purgeExpiredTranscripts(); } catch { ctx.record("ticket_transcript_purge_error"); }
  const healthTimer = setInterval(ctx.checkHealthAlerts, 5 * 60_000);
  healthTimer.unref?.();
  const antiMoveSnapshotTimer = setInterval(guardedJob("anti_move_snapshot_error", () => {
    if (!ctx.serves("suckme")) return;
    return primeAntiMoveAuditSnapshots(client);
  }, (code) => ctx.record(code)), 30_000);
  antiMoveSnapshotTimer.unref?.();
  const sweepServerTags = () => {
    if (!ctx.serves("suckme")) return;
    for (const guild of client.guilds.cache.values()) {
      if (guildAllowed(guild.id, ctx.ALLOWED_GUILDS) && !isLogsHub(guild.id)) void sweepServerTagRoles(guild, { settings: ctx.settings[guild.id] }).catch(() => ctx.record("server_tag_error"));
    }
  };
  sweepServerTags();
  setInterval(sweepServerTags, 30 * 60_000).unref?.();
  if (ctx.serves("suckme")) {
    void reconcileProtectedNicknames(client, ctx.settings).then((count) => { if (count) ctx.record("lockname_restored"); }).catch(() => ctx.record("lockname_reconcile_error"));
    void expireWaoufActions(client, ctx.settings).then((count) => { if (count) ctx.record("waouf_expired"); }).catch(() => ctx.record("waouf_expiration_error"));
  }
  const waoufExpiryTimer = setInterval(() => {
    if (!ctx.serves("suckme")) return;
    void expireWaoufActions(client, ctx.settings).then((count) => { if (count) ctx.record("waouf_expired"); }).catch(() => ctx.record("waouf_expiration_error"));
    void expireMalus(client, ctx.settings).then((count) => { if (count) ctx.record("malus_expired"); }).catch(() => ctx.record("malus_error"));
    void expireFrozenChannels(client).catch(() => ctx.record("garde_error"));
    if (ctx.IS_FWU) void sendSanctionEndReminders(client).catch(() => ctx.record("garde_error"));
    if (ctx.IS_FWU) void expireTempChannels(client).catch(() => ctx.record("fwu_plus_error"));
    if (ctx.IS_FWU) void sendMonthlyAiReport(client, parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID)).catch(() => {});
    if (ctx.serves("fisc")) for (const guild of client.guilds.cache.values()) if (guildAllowed(guild.id, ctx.ALLOWED_GUILDS) && !isLogsHub(guild.id)) void awardRichestOfMonth(guild, { settings: ctx.settings[guild.id] }).catch(() => ctx.record("fwu_plus_error"));
  }, 30_000);
  // Bilan SYS+ du dimanche soir, en message privé (une fois par semaine et par serveur).
  const scheduleWeeklyStaffReport = () => setTimeout(() => {
    if (ctx.serves("suckme")) void sendWeeklyStaffReports(client, ctx.settings, { guildIds: ctx.ALLOWED_GUILDS.filter((id) => !isLogsHub(id)) }).catch(() => ctx.record("garde_error"));
    if (ctx.IS_FWU) for (const guild of client.guilds.cache.values()) if (guildAllowed(guild.id, ctx.ALLOWED_GUILDS) && !isLogsHub(guild.id)) void sendWeeklySummary(guild, { grant: grantPnd }).catch(() => ctx.record("fwu_plus_error"));
    scheduleWeeklyStaffReport();
  }, Math.max(60_000, msUntilWeeklyReport())).unref?.();
  scheduleWeeklyStaffReport();
  waoufExpiryTimer.unref?.();
  if (ctx.serves("fdpdlavoc")) void startConfiguredRadios(client).then((started) => {
    if (started) ctx.record("radio_autostarted");
  }).catch(() => ctx.record("radio_autostart_error"));
});
}
