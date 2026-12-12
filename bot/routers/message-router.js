// // Mission 04 B-12 : routeur messageCreate extrait de bot/index.js sans changement de comportement.
// // Les valeurs propres au processus arrivent par ctx (accesseurs vivants).
import { describePndAiFailure } from "../ai-error-messages.js";
import { canUseAiMemory } from "../ai-memory-policy.js";
import { hasAiMemoryConsent, setAiMemoryConsent } from "../ai-memory-preferences.js";
import { recordAiUsage } from "../ai-usage.js";
import { recordAnalyticsMetric } from "../analytics-buffer.js";
import { handleAutomationRulesMessage } from "../automation-rules-commands.js";
import { previewGuildAutomationRules } from "../automation-rules-runtime.js";
import { handleAutomationMessage } from "../automation.js";
import { handleBlacklistMessage } from "../blacklist.js";
import { handleBlrMessage } from "../blr-commands.js";
import { BOT_PROFILE_IDS, SHARED_PREFIX_COMMANDS, isBridgedPrefixCommand, misprefixedCommand, parsePrefixedMessage } from "../bot-runtime.js";
import { handleBusinessInvestmentMessage } from "../business-investments-commands.js";
import { handleCardsMessage } from "../cards.js";
import { handleCasinoMessage } from "../casino.js";
import { handleDmAllMessage } from "../dmall.js";
import { handleDogCommand } from "../dog-commands.js";
import { grantPnd, handleEconomyMessage } from "../economy.js";
import { handleCountingMessage } from "../features/animation-commands.js";
import { handleBlindtestMessage } from "../features/blindtest.js";
import { handleLevelMessage } from "../features/community.js";
import { countChallengeMessage, payChallenge } from "../features/fwu-plus.js";
import { handleInvestPlusMessage } from "../features/investplus-commands.js";
import { noteActivity } from "../features/pnd-drop.js";
import { noteTicketMessage } from "../features/ticket-followup.js";
import { handleModmailDm, onStickyChannelMessage } from "../features/tools-commands.js";
import { handleTtsMessage } from "../features/tts.js";
import { handleGamesMessage } from "../games.js";
import { handleGuardPrefixCommand } from "../guard-commands.js";
import { handleAltMessage } from "../guard/alt-detect.js";
import { handleMediaOnlyMessage } from "../guard/media-only.js";
import { handleRaidPrefix } from "../guard/raid-commands.js";
import { handleTokenLeak, springBlrTrap } from "../guard/raid-protection.js";
import { checkHoneypotMessage } from "../guard/shield-commands.js";
import { handleGuardianReviewMessage, recordGuardianMessageRisk } from "../guardian-risk.js";
import { guildAllowed } from "../guild-guard.js";
import { checkPrefixHierarchy, prefixTargetId } from "../hierarchy-guard.js";
import { logSecurityEvent } from "../security-event-log.js";
import { handleLiveMessage } from "../live-commands.js";
import { handleLogsMessage } from "../logs-commands.js";
import { isLogsHub } from "../logs-hub.js";
import { prefixCommandDomain } from "../monobot-runtime.js";
import { handleMusicMessage, handleRadioMessage } from "../music/music.js";
import { handleOrganizationMessage } from "../organization-commands.js";
import { runAsActor } from "../owner-shield.js";
import { handleGuideMessage } from "../permission-guide.js";
import { handlePndIntelligenceMessage } from "../pnd-intelligence.js";
import { handleKnowledgeMessage } from "../pnd-knowledge.js";
import { getPndPrivilegedIds, parsePndOwnerId } from "../pnd-owner-policy.js";
import { resolvePrefixCommand } from "../prefix-commands.js";
import { runPrefixAsSlash } from "../prefix-slash-bridge.js";
import { handleReactionVerificationCommand } from "../reaction-verification.js";
import { handleResumeMessage } from "../resume.js";
import { handleRoleMessage } from "../role-commands.js";
import { handleSocialMessage } from "../social.js";
import { shouldApplySpamLimit } from "../spam-policy.js";
import { enforceMentionFlood } from "../spam-runtime.js";
import { stabilityRefusal } from "../stability.js";
import { handleStaffMemberHistoryMessage } from "../staff-audit.js";
import { freezeRefusal } from "../staff-freeze-gate.js";
import { handleLocknameMessage } from "../systems/lockname/commands.js";
import { handleMalusMessage } from "../systems/malus/commands.js";
import { handleCibleMessage, handleRansomMessage } from "../systems/malus/economy-malus.js";
import { handlePatateMessage } from "../systems/malus/voice-games.js";
import { capabilityRefusal } from "../systems/sysplus/capabilities.js";
import { handleSysPlusMessage } from "../systems/sysplus/commands.js";
import { handleCustomRolesMessage } from "../systems/sysplus/custom-roles.js";
import { handleWaoufMessage } from "../systems/waouf/commands.js";
import { handleTicketsMessage, isTicketStaff } from "../tickets.js";
import { handleTipeuMessage } from "../tipeu.js";
import { handleVoicePresenceMessage } from "../voice-audit.js";
import { handleVoiceMessage } from "../voice-commands.js";
import { handleMassMessage } from "../voice-mass.js";
import { handleVoiceMoveCommand } from "../voice-move.js";
import { PermissionFlagsBits } from "discord.js";
import { messageActorProof } from "../actor-proof.js";

/** ctx : accès différés à l'état de bot/index.js (32 noms). */
export function registerMessageRouter(client, ctx) {
// A prefix command runs on behalf of its author, like a slash command: the OWNER shield's
// rank rule (owner-shield.js) then applies to "+ban", "=rank"… exactly as to their slash form.
client.on("messageCreate", (msg) => (
  !msg.author?.bot && msg.guild && parsePrefixedMessage(msg.content, ctx.BOT_PREFIXES)
    ? runAsActor(msg.author.id, () => handleMessageCreate(msg))
    : handleMessageCreate(msg)
));

async function handleMessageCreate(msg) {
  // Modmail: a private message to SUCK ME (or to FWU when it runs alone) goes to the staff.
  if (!msg.guild && !msg.author.bot && (ctx.RUNTIME.profile === "suckme" || (ctx.IS_FWU && ctx.serves("suckme")))) {
    void handleModmailDm(msg, { client, guildAllowed: (id) => guildAllowed(id, ctx.ALLOWED_GUILDS) && !isLogsHub(id) }).catch(() => ctx.record("modmail_error"));
    return;
  }
  if (msg.author.bot || !msg.guild) return;
  // Defense in depth: a guild outside the allowlist is ignored even while the
  // leave request is still in flight.
  if (!guildAllowed(msg.guild.id, ctx.ALLOWED_GUILDS) || isLogsHub(msg.guild.id)) return;
  const s = ctx.settings[msg.guild.id];
  // Suivi des tickets (dates seulement) : un seul processus, celui qui porte les tickets.
  if (ctx.carriesDomain("dispatch")) {
    try { noteTicketMessage({ guildId: msg.guild.id, channelId: msg.channelId, authorId: msg.author.id, isStaff: isTicketStaff(msg.member, s) }); } catch { ctx.record("ticket_followup_error"); }
  }
  // Command routing: a prefix command is answered only by the bot that owns it,
  // read with that bot's own prefix ("+ban" on GUARD, ";mv" on FDPDLAVOC…).
  // The handlers parse the canonical "=" form: the content is rewritten once here.
  // Passive checks (anti-spam, Guardian…) still follow the domain leases.
  const prefixed = parsePrefixedMessage(msg.content, ctx.BOT_PREFIXES);
  // Monobot : le processus unique répond à tous les préfixes de domaine.
  const commandDomain = prefixCommandDomain({ monobot: ctx.MONOBOT, profile: ctx.RUNTIME.profile, prefixedOwner: prefixed?.owner ?? null, hosted: ctx.hostedList() });
  const ownCommand = Boolean(commandDomain);
  // "=pv" alors que pv est sur FDPDLAVOC (";pv") : seul le bot propriétaire répond,
  // avec la bonne forme, sans exécuter la commande (une commande n'existe que sur son bot).
  if (!prefixed) {
    const wrong = misprefixedCommand(msg.content, ctx.BOT_PREFIXES);
    if (wrong && (ctx.MONOBOT || wrong.owner === ctx.RUNTIME.profile || ctx.HOSTED.has(wrong.owner)) && !resolvePrefixCommand(s?.prefixCommands ?? [], `=${String(msg.content).trim().slice(wrong.typedPrefix.length)}`)) {
      const sent = await msg.reply({ content: ctx.misprefixHint(wrong, msg.content), allowedMentions: { parse: [], repliedUser: false } }).catch(() => null);
      if (sent?.delete) setTimeout(() => { sent.delete().catch(() => {}); }, 20_000).unref?.();
      ctx.record("prefix_hint");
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
    ctx.typedContent.set(msg, msg.content);
    msg.content = prefixed.canonical;
    ctx.prefixifyMessageReplies(msg, ctx.MONOBOT || ctx.HOSTED.has(prefixed.owner) ? (ctx.BOT_PREFIXES[prefixed.owner] ?? ctx.OWN_PREFIX) : ctx.OWN_PREFIX);
  }
  const runCmd = (...domains) => ownCommand && domains.includes(commandDomain);
  if (ownCommand) {
    const refusal = await freezeRefusal({ guildId: msg.guild.id, member: msg.member, prefixed: true, settings: ctx.settings });
    if (refusal) { await msg.reply({ content: refusal, allowedMentions: { parse: [] } }).catch(() => {}); return; }
    const capabilityStop = capabilityRefusal({ guildId: msg.guild.id, member: msg.member, commandName: prefixed.word, ownerId: parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID) });
    if (capabilityStop) { await msg.reply({ content: capabilityStop, allowedMentions: { parse: [] } }).catch(() => {}); return; }
    const stop = stabilityRefusal({ profile: ctx.RUNTIME.profile, command: prefixed.word, userId: msg.author.id });
    if (stop) { await msg.reply({ content: stop, allowedMentions: { parse: [] } }).catch(() => {}); return; }
    // Same hierarchy rule as slash commands ("=dog @x", "=wakeup @x"…), fail closed.
    const hierarchyRefusal = await checkPrefixHierarchy(msg, prefixed.canonical).catch(() => "⛔ Hiérarchie des rôles illisible : action refusée par sécurité.");
    if (hierarchyRefusal) {
      ctx.record("hierarchy_refused");
      void logSecurityEvent(msg.guild, ctx.settings?.[msg.guild.id] ?? null, {
        category: "security",
        action: "hierarchy_refused",
        severity: "warning",
        actorId: msg.author?.id,
        targetId: prefixTargetId(prefixed.canonical),
        title: "Hiérarchie : action refusée",
        details: "La commande a été refusée avant toute action : la cible est protégée par la hiérarchie, ou la hiérarchie n'a pas pu être lue.",
        bot: ctx.RUNTIME.profile,
      });
      await msg.reply({ content: hierarchyRefusal, allowedMentions: { parse: [] } }).catch(() => {});
      return;
    }
  }
  if (ctx.serves("fwu")) recordAnalyticsMetric(msg.guild.id, "messages");
  // GUARD trap channel: anyone writing there is handled and the message is gone.
  // V2 GUARD : token de bot posté → supprimé et signalé ; salon piège BLR.
  if (ctx.serves("guard")) {
    if (await handleTokenLeak(msg, { settings: s }).catch(() => false)) { ctx.record("guild_guard_log"); return; }
    const trapped = await springBlrTrap(msg, s).catch(() => null);
    if (trapped) { ctx.record("guild_guard_quarantine"); return; }
  }
  if (ctx.serves("guard")) {
    const caught = await checkHoneypotMessage(msg, s).catch(() => null);
    if (caught) {
      void ctx.guardReport(msg.guild, { title: "🪤 Salon piège", description: caught }).catch(() => {});
      ctx.record("guild_guard_quarantine");
      return;
    }
  }
  // GUARD automod: a removed message stops here (no XP, no other processing).
  if (ctx.serves("guard") && await ctx.automod(msg, s).catch(() => null)) return;
  if (ctx.serves("fwu")) void handleLevelMessage(msg, { isCommand: Boolean(prefixed) }).catch(() => ctx.record("levels_error"));
  if (ctx.serves("guard")) {
  const guardianNow = Date.now();
  const mentionCount = (msg.mentions?.users?.size ?? 0) + (msg.mentions?.roles?.size ?? 0) + (msg.mentions?.everyone ? 1 : 0);
  const linkCount = (String(msg.content ?? "").match(/\bhttps?:\/\/[^\s<>()]+/gi) ?? []).length;
  const guardianRisk = recordGuardianMessageRisk({
    guildId: msg.guild.id,
    userId: msg.author.id,
    messageId: msg.id,
    mentionCount,
    linkCount,
    rapidCount: ctx.trackGuardianBurst(msg.guild.id, msg.author.id, guardianNow),
    now: guardianNow,
  });
  if (guardianRisk.review?.created) {
    const signals = guardianRisk.assessment.signals.map((signal) => `${signal.signal} ×${signal.occurrences}`).join(", ");
    ctx.auditLog(msg.guild, s, "🛡️ Guardian — dossier à examiner", `Membre : <@${msg.author.id}>\nScore indicatif : **${guardianRisk.assessment.score}/100** (${guardianRisk.assessment.severity})\nSignaux : ${signals}\nDossier : **#${guardianRisk.review.id}**\nAucune sanction automatique n'a été appliquée. Utilise \`=guardian-review list\` pour examiner la file.` , 0xf59e0b);
    ctx.record("guardian_review_opened");
  }
  }
  if (runCmd("guard") && await handleGuardianReviewMessage(msg)) return;
  // SUCK ME: keep the staff's sticky message at the bottom of its channel.
  if (ctx.serves("suckme")) onStickyChannelMessage(msg, { botUserId: client.user?.id, onError: () => ctx.record("sticky_error") });
  // GUARD : salon médias uniquement (texte seul supprimé, fil de commentaires sous chaque média).
  if (ctx.serves("fisc")) noteActivity(msg);
  if (ctx.serves("guard")) { try { if (await handleMediaOnlyMessage(msg)) return; } catch { ctx.record("media_only_error"); } }
  // FDPDLAVOC blind test: an answer in the game channel scores and stops (no-op without a running game).
  try { if (await handleBlindtestMessage(msg)) return; } catch { ctx.record("blindtest_error"); }
  // FDPDLAVOC lecture vocale : un message du chat du vocal suivi est lu à voix haute (sans bloquer la suite).
  try { handleTtsMessage(msg); } catch { ctx.record("tts_error"); }
  // SUCK ME animation: a number in the counting channel is handled here and stops.
  if (ctx.serves("suckme")) {
    try { if (await handleCountingMessage(msg)) return; } catch { ctx.record("counting_error"); }
  }
  if (runCmd("suckme") && await handleStaffMemberHistoryMessage(msg, { settings: ctx.settings, ownerIds: getPndPrivilegedIds(process.env.PND_OWNER_DISCORD_ID, process.env.PND_COFOUNDER_DISCORD_IDS) })) { ctx.auditPrefixUsage(msg, "Historique staff"); return; }
  if (ctx.serves("suckme")) void previewGuildAutomationRules(msg.guild, "message_created", msg.id, {
    memberId: msg.author.id,
    memberRoleIds: msg.member?.roles?.cache ? [...msg.member.roles.cache.keys()] : [],
    accountAgeDays: msg.author.createdTimestamp ? Math.max(0, Math.floor((Date.now() - msg.author.createdTimestamp) / 86_400_000)) : null,
    channelId: msg.channelId,
  }, client, ctx.record);
  try {
    if (runCmd("guard") && await handleReactionVerificationCommand(msg)) return;
    if (ctx.serves("suckme") && await handleWaoufMessage(msg, ctx.settings, ctx.record)) return;
    if (ctx.IS_FWU && !msg.author.bot) { const finished = countChallengeMessage(msg.guild.id, msg.author.id); if (finished) void payChallenge(msg.guild, finished, grantPnd).catch(() => ctx.record("fwu_plus_error")); }
    if (ctx.serves("suckme") && await handleRansomMessage(msg)) return;
    if (ctx.serves("suckme")) void handleCibleMessage(msg).catch(() => ctx.record("malus_error"));
    if (ctx.serves("suckme") && await handlePatateMessage(msg)) return;
    if (ctx.serves("suckme") && await handleMalusMessage(msg, ctx.record)) return;
  } catch {
    ctx.record("waouf_error");
    return;
  }
  if (ctx.serves("guard") && s?.spam?.enabled && shouldApplySpamLimit(msg.member, s.sysPlus?.whitelistRoleId)) {
    if (await enforceMentionFlood(msg, s.spam, s.sysPlus?.whitelistRoleId, ctx.record)) return;
    const now = Date.now();
    ctx.pruneSpamState(now);
    const key = `${msg.guild.id}:${msg.author.id}`;
    const list = (ctx.recent.get(key) ?? []).filter((at) => now - at < s.spam.perSeconds * 1000);
    list.push(now);
    ctx.recent.set(key, list);
    if (list.length > s.spam.maxMessages) {
      ctx.recent.delete(key);
      try {
        await msg.member?.timeout(s.spam.timeoutMinutes * 60_000, "Anti-spam automatique");
        await msg.channel.send({ content: `🔇 <@${msg.author.id}> mis en sourdine ${s.spam.timeoutMinutes} min pour spam.`, allowedMentions: ctx.noMentions });
      } catch {
        ctx.record("spam_timeout_error");
      }
      return;
    }
  }
  if (runCmd("guard") && await handleRaidPrefix(msg, s)) { ctx.auditPrefixUsage(msg, "Anti-raid"); return; }
  if (runCmd("fdpdlavoc") && await handleMassMessage(msg, s)) { ctx.auditPrefixUsage(msg, "Vocal de masse"); return; }
  if (runCmd("guard") && await handleAltMessage(msg)) { ctx.auditPrefixUsage(msg, "Doubles comptes"); return; }
  if (runCmd("guard") && await handleGuardPrefixCommand(msg, s, { bot: ctx.RUNTIME.profile, record: ctx.record, audit: (title, description, color) => ctx.auditLog(msg.guild, s, title, description, color) })) { ctx.auditPrefixUsage(msg, "Administration GUARD"); return; }
  if (runCmd("fdpdlavoc") && await handleVoiceMoveCommand(msg, s, { bot: ctx.RUNTIME.profile, record: ctx.record, audit: (title, description, color) => ctx.auditLog(msg.guild, s, title, description, color) })) { ctx.auditPrefixUsage(msg, "Déplacement vocal"); return; }
  try {
    if (runCmd("suckme", "social") && await handleResumeMessage(msg, s)) { ctx.auditPrefixUsage(msg, "RESUME"); return; }
    if (runCmd("guard") && await handleBlacklistMessage(msg, s)) { ctx.auditPrefixUsage(msg, "Blacklist"); return; }
    if (runCmd("suckme", "event") && await handleLiveMessage(msg, ctx.settings, { apiUrl: ctx.API, secret: ctx.BOT_SYNC_CREDENTIAL })) { ctx.auditPrefixUsage(msg, "Alertes LIVE"); return; }
    if (runCmd("suckme") && await handleDmAllMessage(msg, s)) { ctx.auditPrefixUsage(msg, "DM ALL"); return; }
    if (runCmd("suckme") && await handleLogsMessage(msg, s)) { ctx.auditPrefixUsage(msg, "Journaux"); return; }
  if (runCmd("suckme") && await handleBlrMessage(msg, s)) { ctx.auditPrefixUsage(msg, "BLR"); return; }
  if (runCmd("suckme") && await handleTipeuMessage(msg, s)) { ctx.auditPrefixUsage(msg, "TIPEU"); return; }
  if (runCmd("suckme") && await handleGuideMessage(msg, s)) { ctx.auditPrefixUsage(msg, "Guide"); return; }
  if (runCmd("suckme") && await handleDogCommand(msg, s)) { ctx.auditPrefixUsage(msg, "DOG"); return; }
    if (runCmd("suckme") && await handleLocknameMessage(msg, s)) { ctx.auditPrefixUsage(msg, "LOCKNAME"); return; }
    if (runCmd("suckme") && await handleKnowledgeMessage(msg)) { ctx.auditPrefixUsage(msg, "PND Knowledge"); return; }
    if (runCmd("suckme", "dispatch") && await handleTicketsMessage(msg, s, { apiUrl: ctx.API, secret: ctx.BOT_SYNC_CREDENTIAL, record: ctx.record })) { ctx.auditPrefixUsage(msg, "Tickets"); return; }
    if (runCmd("suckme") && await handleCustomRolesMessage(msg, s)) { ctx.auditPrefixUsage(msg, "SYS+ rôles personnalisés"); return; }
    if (runCmd("suckme") && await handleRoleMessage(msg, s)) return;
    if (runCmd("fdpdlavoc") && await handleRadioMessage(msg)) { ctx.auditPrefixUsage(msg, "Radio"); return; }
    if (runCmd("fdpdlavoc") && await handleMusicMessage(msg)) { ctx.auditPrefixUsage(msg, "Musique"); return; }
    // voice-commands.js serves both FDPDLAVOC (=pv, =access…) and SUCK ME (=menotte, =wakeup…).
    if (runCmd("fdpdlavoc", "suckme") && await handleVoiceMessage(msg, s)) { ctx.auditPrefixUsage(msg, "Commandes vocales"); return; }
    if (runCmd("fisc") && await handleEconomyMessage(msg, s)) { ctx.auditPrefixUsage(msg, "Économie PND"); return; }
    if (runCmd("fisc", "investplus") && await handleBusinessInvestmentMessage(msg)) { ctx.auditPrefixUsage(msg, "Entreprises et investissements"); return; }
    if (runCmd("suckme") && await handlePndIntelligenceMessage(msg, { apiUrl: ctx.API, secret: ctx.BOT_SYNC_CREDENTIAL, instructions: s?.ai?.instructions ?? "", settings: ctx.settings, ownerIds: getPndPrivilegedIds(process.env.PND_OWNER_DISCORD_ID, process.env.PND_COFOUNDER_DISCORD_IDS) })) { ctx.auditPrefixUsage(msg, "PND Intelligence"); return; }
    if (runCmd("suckme") && await handleAutomationRulesMessage(msg)) { ctx.auditPrefixUsage(msg, "Règles d'automatisation"); return; }
    if (runCmd("suckme", "event", "dispatch", "social") && await handleOrganizationMessage(msg, { settings: ctx.settings, ownerIds: getPndPrivilegedIds(process.env.PND_OWNER_DISCORD_ID, process.env.PND_COFOUNDER_DISCORD_IDS) })) { ctx.auditPrefixUsage(msg, "Communauté / PND"); return; }
    if (runCmd("suckme", "social") && await handleSocialMessage(msg)) { ctx.auditPrefixUsage(msg, "Social"); return; }
    if (runCmd("fisc") && await handleCardsMessage(msg)) { ctx.auditPrefixUsage(msg, "Cartes"); return; }
    if (runCmd("suckme", "fisc", "event", "arcade") && await handleGamesMessage(msg, ctx.record)) { ctx.auditPrefixUsage(msg, "Jeux"); return; }
    if (runCmd("fisc") && await handleCasinoMessage(msg)) { ctx.auditPrefixUsage(msg, "PND Casino"); return; }
    if (runCmd("investplus") && await handleInvestPlusMessage(msg)) { ctx.auditPrefixUsage(msg, "Invest +"); return; }
    if (runCmd("suckme") && await handleVoicePresenceMessage(msg)) { ctx.auditPrefixUsage(msg, "Historique vocal"); return; }
    if (runCmd("suckme") && await handleAutomationMessage(msg, s, { apiUrl: ctx.API, secret: ctx.BOT_SYNC_CREDENTIAL, record: ctx.record })) { ctx.auditPrefixUsage(msg, "Automatisation"); return; }
  } catch { ctx.record("voice_error"); return; }
  if (!s) return;
  const text = msg.content.toLowerCase();
  const isMod = msg.member?.permissions.has(PermissionFlagsBits.ManageMessages);

  try {
    // 1. Filtre anti-insultes
    // GUARD acts on the insult; every bot then stops (no keyword reply to an insult).
    if (s.filter.enabled && !isMod && s.filter.words.some((w) => ctx.hasWord(text, w))) {
      if (!ctx.serves("guard")) return;
      if (s.filter.deleteMessage) await msg.delete().catch(() => {});
      if (s.filter.warn) await msg.channel.send({ content: ctx.fill(s.filter.warn, { user: `<@${msg.author.id}>` }), allowedMentions: ctx.noMentions });
      return;
    }
    const aiMemoryCommand = runCmd("suckme") ? msg.content.trim().match(/^=ia\s+memoire\s+(on|off)$/i) : null;
    if (aiMemoryCommand) {
      const enabled = aiMemoryCommand[1].toLowerCase() === "on";
      if (enabled && s.ai?.memoryEnabled !== true) {
        await msg.reply({ content: "La mémoire IA est désactivée par la configuration du serveur. Demande à l'équipe de l'autoriser d'abord.", allowedMentions: ctx.noMentions });
        return;
      }
      try {
        setAiMemoryConsent(msg.guild.id, msg.author.id, enabled);
        if (!enabled) await ctx.clearAiMemory(msg.guild.id, msg.author.id, messageActorProof(msg));
        await msg.reply({ content: enabled ? "✅ Ton consentement mémoire est activé. 12 messages maximum, 30 jours de rétention." : "🛑 Mémoire désactivée pour toi et historique effacé.", allowedMentions: ctx.noMentions });
        ctx.auditLog(msg.guild, s, enabled ? "🤖 IA — consentement mémoire activé" : "🤖 IA — consentement mémoire retiré", `Membre : <@${msg.author.id}>`);
      } catch {
        await msg.reply({ content: "❌ Impossible de modifier ta mémoire pour le moment.", allowedMentions: ctx.noMentions });
      }
      return;
    }
    if (runCmd("suckme") && /^=ia\s+oublier$/i.test(msg.content.trim())) {
      try {
        await ctx.clearAiMemory(msg.guild.id, msg.author.id, messageActorProof(msg));
        await msg.reply({ content: "🧹 Ta mémoire de conversation IA a été effacée pour ce serveur. Ton consentement n'a pas été modifié.", allowedMentions: ctx.noMentions });
        ctx.auditLog(msg.guild, s, "🧹 IA — mémoire effacée", `Membre : <@${msg.author.id}>`);
      } catch {
        await msg.reply({ content: "❌ Impossible d'effacer la mémoire pour le moment. Réessaie plus tard.", allowedMentions: ctx.noMentions });
      }
      return;
    }
    // SYS+ commands are evaluated before user-defined prefix commands.
    if (runCmd("fwu") && await handleSysPlusMessage(msg, s, { apiUrl: ctx.API, secret: ctx.BOT_SYNC_CREDENTIAL, record: ctx.record, audit: async (guild, title, description) => ctx.auditLog(guild, ctx.settings[guild.id], title, description) })) return;
    // Dashboard prefix commands: SUCK ME answers them, with its own prefix.
    const customPrefix = ctx.MONOBOT ? ctx.BOT_PREFIXES.suckme : ctx.OWN_PREFIX;
    if ((ctx.RUNTIME.profile === "suckme" || ctx.MONOBOT) && customPrefix && String(msg.content).trim().startsWith(customPrefix)) {
      const canonical = `=${String(msg.content).trim().slice(customPrefix.length)}`;
      const command = resolvePrefixCommand(s.prefixCommands ?? [], canonical, msg.member?.permissions.bitfield.toString() ?? "0");
      if (command) {
        await msg.reply({ content: command.content, allowedMentions: { parse: [], repliedUser: false } });
        return;
      }
    }
    // V2 : toute autre commande slash de ce bot fonctionne avec son préfixe (pont générique).
    if (ownCommand && await runPrefixAsSlash(msg, {
      catalogue: [...ctx.SLASH_COMMANDS, ...ctx.EXTRA_SLASH_COMMANDS],
      ownsCommand: (name) => name === "aide" || (ctx.MONOBOT ? BOT_PROFILE_IDS.some((profile) => isBridgedPrefixCommand(profile, name)) : [ctx.RUNTIME.profile, ...ctx.HOSTED].some((profile) => isBridgedPrefixCommand(profile, name))),
      dispatch: (fake) => { client.emit("interactionCreate", fake); },
      prefix: (ctx.MONOBOT || ctx.HOSTED.has(prefixed.owner) ? ctx.BOT_PREFIXES[prefixed.owner] : ctx.OWN_PREFIX) ?? "=",
    }).catch(() => false)) { ctx.auditPrefixUsage(msg, "Commande slash en préfixe"); return; }
    // AI mentions and keywords: FWU answers alone, never to another bot's command.
    if (!ctx.serves("fwu") || prefixed) return;
    // 3. IA quand on mentionne le bot
    if (s.ai.enabled && msg.mentions.users.has(client.user.id)) {
      const prompt = msg.content.replace(/<@!?\d+>/g, "").trim().slice(0, 1500);
      if (!prompt) return;
      const aiKey = `${msg.guild.id}:${msg.author.id}`;
      const now = Date.now();
      const attempts = (ctx.aiRecent.get(aiKey) ?? []).filter((time) => now - time < 60_000);
      if (attempts.length >= 5) {
        await msg.reply({ content: "Tu as atteint la limite de 5 demandes IA par minute. Réessaie un peu plus tard.", allowedMentions: ctx.noMentions });
        return;
      }
      attempts.push(now);
      ctx.aiRecent.set(aiKey, attempts);
      if (ctx.aiRecent.size > 5_000) {
        for (const [key, values] of ctx.aiRecent) {
          const active = values.filter((time) => now - time < 60_000);
          if (active.length) ctx.aiRecent.set(key, active); else ctx.aiRecent.delete(key);
        }
      }
      await msg.channel.sendTyping();
      let reply;
      try {
        const res = await fetch(ctx.API, {
          method: "POST",
          headers: { ...ctx.AUTH, "Content-Type": "application/json" },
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
      ctx.auditLog(msg.guild, s, "🤖 IA — demande traitée", `Membre : <@${msg.author.id}>\nCanal : <#${msg.channel.id}>\nMémoire : ${canUseAiMemory(s.ai.memoryEnabled === true, hasAiMemoryConsent(msg.guild.id, msg.author.id)) ? "consentie" : "désactivée"}`);
      return;
    }
    // 4. Mots-clés
    for (const k of s.keywords) {
      if (k.exact ? text.trim() === k.trigger : ctx.hasWord(text, k.trigger)) {
        await msg.reply({ content: k.response, allowedMentions: { parse: [] } });
        return;
      }
    }
  } catch {
    ctx.record("message_error");
  }
}
}
