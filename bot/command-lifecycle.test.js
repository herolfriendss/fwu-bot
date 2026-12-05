// T9 — passe qualité par bot : chaque commande qui n'était citée dans aucun test est lancée
// par un membre ordinaire, avec une interaction simulée construite depuis le catalogue.
// Exigence (décision 101) : une réponse complète (réponse, modale, ou accusé suivi d'une
// réponse finale), aucune erreur non rattrapée, aucun chargement sans fin.
import test from "node:test";
import assert from "node:assert/strict";
import { SLASH_COMMANDS, EXTRA_SLASH_COMMANDS } from "../src/lib/slash-commands.ts";

const UNTESTED = [
  "heure", "citation", "archive", "resume-salon", "salon-temp", "sante", "defi", "snipe",
  "tempban", "slowmode", "automod", "bouclier", "panic", "doublecompte", "medias",
  "effet", "blindtest", "lecture", "attente", "swap", "vocal-plus",
  "removerole", "staffhistory", "webhook", "wouaf", "annonce", "pseudo", "rappel", "stats", "compteurs", "charte", "courante",
  "bank", "lottery", "leaderboard", "inventory", "buy", "impots", "pret", "pari", "avantage", "card", "braquage", "prime", "largage",
  "bio", "toprep", "membredumois", "anciennete", "radar", "wrapped", "quete", "decompte", "rapportstaff",
];

const MODULES = [
  ["./features/fisc.js", "handleFiscInteraction"], ["./features/heist.js", "handleHeistInteraction"],
  ["./features/bounty.js", "handleBountyInteraction"], ["./features/pnd-drop.js", "handleDropInteraction"],
  ["./features/perks-commands.js", "handlePerkInteraction"], ["./features/fwu-plus.js", "handleFwuPlusInteraction"],
  ["./features/snipe.js", "handleSnipeInteraction"], ["./guard/raid-commands.js", "handleRaidInteraction"],
  ["./guard/alt-detect.js", "handleAltInteraction"], ["./guard/media-only.js", "handleMediaOnlyInteraction"],
  ["./features/tts.js", "handleTtsInteraction"], ["./features/support-waiting.js", "handleWaitingInteraction"],
  ["./voice-mass.js", "handleMassInteraction"], ["./features/voice-plus.js", "handleVoicePlusInteraction"],
  ["./systems/waouf/commands.js", "handleWaoufInteraction"], ["./features/stat-channels.js", "handleStatChannelsInteraction"],
  ["./systems/sysplus/charter.js", "handleCharterInteraction"], ["./systems/sysplus/staff-log.js", "handleStaffLogInteraction"],
  ["./features/member-of-month.js", "handleMemberOfMonthInteraction"], ["./features/seniority.js", "handleSeniorityInteraction"],
  ["./features/quests-commands.js", "handleQuestInteraction"], ["./features/event-countdown.js", "handleCountdownInteraction"],
  ["./systems/sysplus/staff-routine.js", "handleStaffRoutineInteraction"], ["./features/community.js", "handleCommunityInteraction"],
  ["./guard/commands.js", "handleGuardInteraction"], ["./guard/shield-commands.js", "handleShieldInteraction"],
  ["./features/blindtest.js", "handleBlindtestInteraction"], ["./features/suckme.js", "handleSuckmeInteraction"],
  ["./features/animation-commands.js", "handleAnimationInteraction"], ["./webhooks.js", "handleWebhookInteraction"],
  ["./tickets.js", "handleTicketsInteraction"], ["./role-commands.js", "handleRoleInteraction"],
  ["./music/music.js", "handleMusicExtrasInteraction"],
  ["./v4-commands.js", "handleV4SlashInteraction"], ["./music/music.js", "handleMusicInteraction"],
  ["./staff-moderation.js", "handleStaffModerationInteraction"], ["./moderation.js", "handleModerationInteraction"],
];

const GUILD_ID = "200000000000000001";
const user = (id) => ({ id, bot: false, username: "membre", tag: "membre#0001", displayAvatarURL: () => "", send: async () => ({}) });
const coll = () => { const m = new Map(); m.filter = () => coll(); m.find = () => undefined; m.some = () => false; m.map = () => []; m.toJSON = () => []; return m; };

function fakeMember(id) {
  return {
    id, user: user(id), displayName: "membre", nickname: null, guild: null, voice: { channel: null, channelId: null },
    permissions: { has: () => false, toArray: () => [] },
    roles: { cache: coll(), highest: { position: 0, id: GUILD_ID }, add: async () => {}, remove: async () => {} },
    manageable: false, moderatable: false, bannable: false, kickable: false,
    timeout: async () => {}, setNickname: async () => {}, fetch: async function () { return this; },
  };
}

function fakeGuild(member) {
  const channel = { id: "500000000000000001", name: "salon", type: 0, isTextBased: () => true, send: async () => ({ id: "1" }), permissionsFor: () => ({ has: () => false }), messages: { fetch: async () => coll() } };
  const guild = {
    id: GUILD_ID, name: "Serveur", ownerId: "999999999999999999", memberCount: 10,
    members: { me: { ...fakeMember("888888888888888888"), roles: { highest: { position: 100 }, cache: coll() } }, cache: coll(), fetch: async () => member, fetchMe: async () => member },
    roles: { everyone: { id: GUILD_ID }, cache: coll(), fetch: async () => null, create: async () => ({ id: "1" }) },
    channels: { cache: coll(), fetch: async () => channel, create: async () => channel },
    emojis: { cache: coll() }, bans: { fetch: async () => coll(), create: async () => {} },
    fetchAuditLogs: async () => ({ entries: coll() }),
  };
  member.guild = guild;
  return { guild, channel };
}

function valueFor(option) {
  if (option.choices?.length) return option.choices[0].value;
  switch (option.type) {
    case 3: return "test";
    case 4: case 10: return Math.max(Number(option.min_value ?? 1), 1);
    case 5: return false;
    case 6: case 9: return user("400000000000000001");
    case 7: return null;
    case 8: return { id: "600000000000000001", name: "rôle", position: 1, permissions: { has: () => false } };
    default: return null;
  }
}

function fakeCommand(definition) {
  const options = definition.options ?? [];
  const group = options.find((o) => o.type === 2) ?? null;
  const sub = group ? group.options?.[0] : options.find((o) => o.type === 1) ?? null;
  const leafOptions = (sub ? sub.options : options)?.filter((o) => o.type !== 1 && o.type !== 2) ?? [];
  const values = Object.fromEntries(leafOptions.filter((o) => o.required).map((o) => [o.name, valueFor(o)]));
  const member = fakeMember("300000000000000001");
  const { guild, channel } = fakeGuild(member);
  const calls = [];
  const get = (name) => (name in values ? values[name] : null);
  const interaction = {
    calls, id: "1", commandName: definition.name, guildId: GUILD_ID, guild, channel, channelId: channel.id,
    user: member.user, member, memberPermissions: member.permissions, client: { user: user("888888888888888888"), guilds: { cache: coll() } },
    deferred: false, replied: false, locale: "fr", createdTimestamp: Date.now(),
    isChatInputCommand: () => true, isAutocomplete: () => false, isButton: () => false, isStringSelectMenu: () => false,
    isModalSubmit: () => false, isMessageComponent: () => false, isRepliable: () => true, inGuild: () => true,
    isUserContextMenuCommand: () => false, isMessageContextMenuCommand: () => false, isAnySelectMenu: () => false,
    options: {
      getSubcommandGroup: () => group?.name ?? null,
      getSubcommand: () => sub?.name ?? null,
      getString: get, getInteger: get, getNumber: get, getBoolean: get, getUser: get, getMember: () => null,
      getChannel: get, getRole: get, getMentionable: get, getAttachment: get, get: (name) => (name in values ? { value: values[name] } : null),
      data: [],
    },
    reply: async (p) => { calls.push("reply"); interaction.replied = true; return p; },
    deferReply: async () => { calls.push("defer"); interaction.deferred = true; },
    editReply: async (p) => { calls.push("edit"); return p; },
    followUp: async (p) => { calls.push("followUp"); return p; },
    showModal: async () => { calls.push("modal"); },
    fetchReply: async () => ({ id: "1", createMessageComponentCollector: () => ({ on: () => {} }) }),
  };
  return interaction;
}

const handlers = [];
for (const [path, name] of MODULES) {
  const mod = await import(path);
  assert.equal(typeof mod[name], "function", `${path} exporte ${name}`);
  handlers.push([name, mod[name]]);
}
// /webhook n'existe que sur SUCK ME : module chargé à part avec ce profil (instance séparée).
{
  const previous = process.env.PND_BOT_PROFILE;
  process.env.PND_BOT_PROFILE = "suckme";
  const mod = await import("./webhooks.js?profil=suckme");
  if (previous === undefined) delete process.env.PND_BOT_PROFILE; else process.env.PND_BOT_PROFILE = previous;
  handlers.push(["handleWebhookInteraction (SUCK ME)", mod.handleWebhookInteraction]);
}
// 3e argument : selon le module, une fonction d'enregistrement ou un objet d'options.
const deps = Object.assign(() => {}, { record: () => {}, grant: async () => {}, bot: "fwu" });

const catalogue = [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS];
const withTimeout = (promise, ms) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error("délai dépassé")), ms).unref())]);

for (const name of UNTESTED) {
  test(`/${name} (membre ordinaire) : une réponse complète, sans erreur ni chargement sans fin`, async () => {
    const definition = catalogue.find((c) => c.name === name);
    assert.ok(definition, `/${name} est au catalogue`);
    const interaction = fakeCommand(definition);
    let handledBy = null;
    for (const [handlerName, handler] of handlers) {
      if (await withTimeout(Promise.resolve(handler(interaction, {}, deps)), 5000)) { handledBy = handlerName; break; }
    }
    assert.ok(handledBy, `/${name} est pris en charge par un module`);
    const calls = interaction.calls;
    const answered = calls.includes("reply") || calls.includes("modal") || (calls.includes("defer") && (calls.includes("edit") || calls.includes("followUp")));
    assert.ok(answered, `/${name} (${handledBy}) répond : ${calls.join(",") || "aucun appel"}`);
    assert.ok(calls.filter((c) => c === "reply" || c === "defer" || c === "modal").length <= 1, `/${name} : une seule réponse initiale (${calls.join(",")})`);
  });
}
