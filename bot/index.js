// Bot Discord 24h/24 — à lancer sur ton VPS. Les réglages viennent du site (onglet « Bot 24h/24 »).

import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, GatewayIntentBits, Partials, PermissionFlagsBits } from "discord.js";



import { buildActivitySnapshot } from "./activity-snapshot.js";
import { loadCommandUsage } from "./shared/usage-stats.js";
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
import { isMonobotEnabled } from "./monobot-runtime.js";
import { handleMenotteVoiceState, reconcileVoiceMenottes, expireVoiceMenottes, reconcilePrivateVoiceLocks, unlockPrivateVoiceChannel } from "./voice-commands.js";
import { handleAntiMoveVoiceState } from "./anti-move.js";
import { createVoiceDropGuard, nextRegion } from "./voice-drop-guard.js";
import { createRelayWatcher, degradedPlan, restorePlan } from "./relay-watch.js";
import { handleTier0Kick, handleTier0MemberUpdate, handleTier0VoiceState } from "./tier0-shield.js";
import { handleManualRoleUpdate } from "./manual-role-guard.js";
import { handleNativeKick, handleNativeTimeout, handleNativeVoiceModeration } from "./native-moderation-quota.js";
import { getAdminPlusRoleId } from "./systems/sysplus/role-config.js";
import { buildHealthReport, registerHealthProvider } from "./health-report.js";





import { enforceProtectedNickname, reconcileProtectedNicknames } from "./systems/lockname/commands.js";
import { expireWaoufActions } from "./systems/waouf/commands.js";
import { handleExileVoiceState } from "./systems/malus/voice-games.js";
import { cachedBans, createPermissionWatch, isPhishingExecution, matchBanEvader, missingPermissions, permissionLabel } from "./guard/extra-watch.js";
import { quarantineMember } from "./guard/commands.js";
import { createHealthWatch, healthProblems, readVpsHealth } from "./vps-health.js";
import { checkFlow, recordFlow } from "./guard/flow-watch.js";
import { dirname as pathDirname } from "node:path";
import { handleBoost } from "./features/fwu-plus.js";
import { astreinteMembers } from "./systems/garde/commands.js";
import { enforceLeashNickname, handleLeashVoiceState, reconcileLeashedMembers } from "./dog-commands.js";
import { economySnapshot, grantPnd, recoverBlackjackGames } from "./economy.js";


import { enforceGuildAllowlist, guildAllowed, handleGuildCreate, handleGuildGuardJoin, parseGuildAllowlist } from "./guild-guard.js";
import { handleReactionVerificationReaction } from "./reaction-verification.js";



import { handleVoiceV2State } from "./voice-v2.js";
import { startGamesScheduler } from "./games.js";



import { buildWelcomePayload, buildDeparturePayload } from "./welcome.js";
import { welcomeFor } from "./features/welcome-config.js";
import { getKnowledgePage } from "./pnd-knowledge.js";
import { KNOWLEDGE_TOPICS } from "./pnd-knowledge-policy.js";
import { handleAutomationJoin, startAutomationScheduler } from "./automation.js";
import { sweepVoiceAccessExpiries } from "./voice-access-extras.js";




import { handleCountingDelete, handleStarboardReaction } from "./features/animation-commands.js";










import { recordAnalyticsMetric } from "./analytics-buffer.js";
import { installProcessGuard } from "./process-guard.js";
import { decideRemoteCommand } from "./remote-control.js";
import { autoIncidentNotice, recordGuardIncident } from "./systems/sysplus/auto-incidents.js";
import { setSysPlusAuditObserver } from "./systems/sysplus/audit.js";
import { startFreezeRefresh } from "./staff-freeze-gate.js";
import { startFreezeExpiry } from "./systems/sysplus/freeze-commands.js";
import { startStaffAbuseAlerts } from "./systems/sysplus/abuse-alerts.js";
import { startNotesRetention } from "./systems/sysplus/staff-notes.js";
import { previewGuildAutomationRules, buildAutomationEventFromMember } from "./automation-rules-runtime.js";
import { trackVoiceStateUpdate } from "./voice-audit.js";
import { captureGuildInviteSnapshot, resolveMemberInvite, recordMemberInvite, recordInviteLifecycle } from "./invite-attribution.js";
import { addCentralLogObserver, setCentralLogRelay, systemLogEmbed, sendCentralLog } from "./logs.js";
import { BOT_PROFILES, ACTIVE_BOT_PROFILE_IDS, listDomainLeases, botsConfigPath, LEASE_RENEW_MS, createDomainGate, enqueueRelayedLog, loadBotPrefixes, resolveBotRuntime, slashCommandOwner, currentHostedProfiles, FLEET_HOSTS, botSyncBase } from "./bot-runtime.js";


import { SLASH_FOR_PREFIX, menuifyPayload, prefixifyPayload } from "./prefix-to-slash.js";
import { enableLearnMore, installMessageReplyLayer } from "./reply-layer.js";
import { installMonochromeTheme } from "./monochrome-theme.js";
import { installBlrShield } from "./blr-shield.js";
import { createErrorWatch } from "./stability.js";



import { handleBotAdded, handleRoleDrift, handleWebhookCreated, recordJoinForRaid } from "./guard/raid-protection.js";


import { handlePrivateVoiceOwnerState, resetAbandonedPrivateVoices } from "./voice-private-reset.js";
import { LEARN_MORE_PREFIX } from "./permission-guide.js";
import { handleBlrMemberAdd, handleBlrMemberUpdate } from "./blr-commands.js";
import { syncServerTagRole } from "./server-tag-role.js";
import { logEvent, startLogMaintenance } from "./log-events.js";
import { activeSourceGuildIds } from "./logs-config.js";
import { enforceBlacklistOnJoin, isBlacklisted } from "./blacklist.js";
import { enforceWetOnJoin } from "./wet.js";
import { recordResumeEvent } from "./resume.js";
import { checkAltOnJoin } from "./guard/alt-detect.js";
import { handleGhostPing } from "./guard/ghost-ping.js";
import { rememberDeleted } from "./features/snipe.js";



import { handleFlagReaction } from "./features/flag-translate.js";


import { SHARED_DB_ALERTS, startSharedLayer } from "./shared/index.js";
import { startUsageRetention } from "./shared/retention.js";
import { logCommandUsage } from "./shared/audit.js";
import { setAiMemoryConsent } from "./ai-memory-preferences.js";





import { parsePndOwnerId } from "./pnd-owner-policy.js";



import { prefixTargetId } from "./hierarchy-guard.js";
import { createAntiNuke, fwuBotIds, lockdownFor } from "./guard/anti-nuke.js";
/** Verrou GUARD du serveur (null si coupé) : qui n'a pas le droit d'ajouter bots, webhooks et permissions. */
const guardLockdown = (guild) => { try { return lockdownFor(guild, { ownerId: parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID), selfId: client.user?.id ?? null }); } catch { return null; } };
import { createAutomod } from "./guard/automod.js";


import { resetWeeklyVoicePresence } from "./weekly-leaderboard.js";








import { maybeAutoFreeze } from "./systems/sysplus/auto-freeze.js";



import { handleWaitingVoiceState } from "./features/support-waiting.js";










import { installOwnerShield } from "./owner-shield.js";
import { assertOwnerConfig } from "./owner-config.js";
import { db } from "./database.js";
import { installDiscordCompat } from "./discord-compat.js";
import { clearConnectedMarker, createGatewayWatchdog, listGatewayFailures, parseSessionLimit, recordGatewayFailure } from "./gateway-watchdog.js";
import { clearGatewayWait, clearSessionWaitMarker, listGatewayWaits, planGatewayLogin, recentlyStartedProfiles, recordGatewayStart, recordGatewayWait, sessionReserveFromEnv, writeSessionWaitMarker } from "./session-budget.js";
import { createFleetWatcher, describeFleetChange, installedProfiles, profileState, watchedProfiles } from "./fleet-watch.js";
import { pruneJobs, runJobs } from "./core-queue.js";
import { expireDue as expireAuthorityExceptions } from "./authority.js";


import { recoverAgentMissions } from "./core-agents.js";
import { runAuthoritySync } from "./authority-sync.js";
import { buildRuntimeReport } from "./runtime-report.js";
import { registerServerAuditEvents } from "./routers/server-audit-events.js";
import { registerInteractionRouter } from "./routers/interaction-router.js";
import { registerMessageRouter } from "./routers/message-router.js";
import { registerReadyTasks } from "./routers/ready-tasks.js";
import { createSlashLayer } from "./routers/slash-layer.js";
import { createQuotaReportGate, quotaSummary, sanctionSummary } from "./shared/quota-summary.js";
import { enforcePersonalRole, restoreOwnerRole } from "./systems/sysplus/personal-role-panel.js";
import { filterInactiveSourceGuilds, isLogsHub } from "./logs-hub.js";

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
    const sanctionSummaries = withQuotas ? await Promise.all(visibleGuilds.map((guild) => sanctionSummary(guild.id).catch(() => null))) : [];
    const send = (includeQuotas) => fetch(STATUS_API, {
      method: "POST", headers: { ...AUTH, "Content-Type": "application/json" }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify(buildRuntimeReport({
        isFwu: IS_FWU,
        profile: RUNTIME.profile,
        connected: client.isReady(),
        startedAt,
        lastSync,
        events,
        guilds: visibleGuilds,
        quotas: includeQuotas ? summaries : null,
        sanctions: includeQuotas ? sanctionSummaries : null,
      })),
    });
    const included = withQuotas && (summaries.some(Boolean) || sanctionSummaries.some(Boolean));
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

registerMessageRouter(client, {
  get ALLOWED_GUILDS() { return ALLOWED_GUILDS; },
  get API() { return API; },
  get AUTH() { return AUTH; },
  get BOT_PREFIXES() { return BOT_PREFIXES; },
  get BOT_SYNC_CREDENTIAL() { return BOT_SYNC_CREDENTIAL; },
  get EXTRA_SLASH_COMMANDS() { return EXTRA_SLASH_COMMANDS; },
  get HOSTED() { return HOSTED; },
  get IS_FWU() { return IS_FWU; },
  get MONOBOT() { return MONOBOT; },
  get OWN_PREFIX() { return OWN_PREFIX; },
  get RUNTIME() { return RUNTIME; },
  get SLASH_COMMANDS() { return SLASH_COMMANDS; },
  get aiRecent() { return aiRecent; },
  get auditLog() { return auditLog; },
  get auditPrefixUsage() { return auditPrefixUsage; },
  get automod() { return automod; },
  get carriesDomain() { return carriesDomain; },
  get clearAiMemory() { return clearAiMemory; },
  get fill() { return fill; },
  get guardReport() { return guardReport; },
  get hasWord() { return hasWord; },
  get hostedList() { return hostedList; },
  get misprefixHint() { return misprefixHint; },
  get noMentions() { return noMentions; },
  get prefixifyMessageReplies() { return prefixifyMessageReplies; },
  get pruneSpamState() { return pruneSpamState; },
  get recent() { return recent; },
  get record() { return record; },
  get serves() { return serves; },
  get settings() { return settings; },
  get trackGuardianBurst() { return trackGuardianBurst; },
  get typedContent() { return typedContent; },
});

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

registerServerAuditEvents(client, {
  serves, ALLOWED_GUILDS, IS_FWU, record, tickDomainLease, ghostPing,
  settingsFor: (guildId) => settings[guildId],
  auditLog,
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

registerReadyTasks(client, {
  get ALLOWED_GUILDS() { return ALLOWED_GUILDS; },
  get BOT_LABEL() { return BOT_LABEL; },
  get HOSTED() { return HOSTED; }, set HOSTED(value) { HOSTED = value; },
  get IS_FWU() { return IS_FWU; },
  get MONOBOT() { return MONOBOT; },
  get OWN_PREFIX() { return OWN_PREFIX; },
  get RUNTIME() { return RUNTIME; },
  get auditLog() { return auditLog; },
  get carriesDomain() { return carriesDomain; },
  get checkHealthAlerts() { return checkHealthAlerts; },
  get gate() { return gate; },
  get guardWatch() { return guardWatch; },
  get installNativeAutomodOnce() { return installNativeAutomodOnce; },
  get reconcileDogLeashes() { return reconcileDogLeashes; },
  get reconcilePvLocks() { return reconcilePvLocks; },
  get record() { return record; },
  get registerSlashCommands() { return registerSlashCommands; },
  get reportActivity() { return reportActivity; },
  get reportEconomy() { return reportEconomy; },
  get reportStatus() { return reportStatus; },
  get serves() { return serves; },
  get settings() { return settings; },
  get tickDomainLease() { return tickDomainLease; },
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

const { registerSlashCommands, commandGroupsForThisBot, reportToStaff, helpContextFor, personalHelpFor, handleCoreSlashInteraction, handleSavedSlashCommand, slashifyInteractionReplies, panelCanSee, commandPanelContext } = createSlashLayer(client, {
  get API() { return API; },
  get AUTH() { return AUTH; },
  get BOT_LABEL() { return BOT_LABEL; },
  get BOT_PREFIXES() { return BOT_PREFIXES; },
  get DISCORD_TOKEN() { return DISCORD_TOKEN; },
  get EXTRA_SLASH_COMMANDS() { return EXTRA_SLASH_COMMANDS; },
  get IS_FWU() { return IS_FWU; },
  get MENU_ONLY_COMMANDS() { return MENU_ONLY_COMMANDS; },
  get MONOBOT() { return MONOBOT; },
  get OWN_PREFIX() { return OWN_PREFIX; },
  get RUNTIME() { return RUNTIME; },
  get SLASH_COMMANDS() { return SLASH_COMMANDS; },
  get STAFF_COMMAND_VISIBILITY() { return STAFF_COMMAND_VISIBILITY; },
  get hostedList() { return hostedList; },
  get lastSlashRegistration() { return lastSlashRegistration; }, set lastSlashRegistration(value) { lastSlashRegistration = value; },
  get lastSync() { return lastSync; },
  get monobotModule() { return monobotModule; },
  get record() { return record; },
  get registeredMemberPermissions() { return registeredMemberPermissions; },
  get settings() { return settings; },
  get slashCommandsByCategory() { return slashCommandsByCategory; },
  get startedAt() { return startedAt; },
  get toDiscordCommand() { return toDiscordCommand; },
});

registerInteractionRouter(client, {
  get ALLOWED_GUILDS() { return ALLOWED_GUILDS; },
  get API() { return API; },
  get BOT_SYNC_CREDENTIAL() { return BOT_SYNC_CREDENTIAL; },
  get ECONOMY_V4_COMMANDS() { return ECONOMY_V4_COMMANDS; },
  get HOSTED() { return HOSTED; },
  get MONOBOT() { return MONOBOT; },
  get MONOBOT_DEPS() { return MONOBOT_DEPS; },
  get RUNTIME() { return RUNTIME; },
  get SLASH_COMMANDS() { return SLASH_COMMANDS; },
  get auditLog() { return auditLog; },
  get auditSlashUsage() { return auditSlashUsage; },
  get buildAiHelpContext() { return buildAiHelpContext; },
  get commandGroupsForThisBot() { return commandGroupsForThisBot; },
  get commandPanelContext() { return commandPanelContext; },
  get globalMaintenanceActionRow() { return globalMaintenanceActionRow; },
  get guardReport() { return guardReport; },
  get handleAiMemoryInteraction() { return handleAiMemoryInteraction; },
  get handleCoreSlashInteraction() { return handleCoreSlashInteraction; },
  get handleSavedSlashCommand() { return handleSavedSlashCommand; },
  get helpContextFor() { return helpContextFor; },
  get hostedList() { return hostedList; },
  get panelCanSee() { return panelCanSee; },
  get personalHelpFor() { return personalHelpFor; },
  get record() { return record; },
  get reportToStaff() { return reportToStaff; },
  get settings() { return settings; },
  get slashifyInteractionReplies() { return slashifyInteractionReplies; },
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
