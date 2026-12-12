import assert from "node:assert/strict";
import test from "node:test";
import { db } from "./database.js";
import {
  BANWORD_DENIED,
  claimBanwordPreview,
  createBanwordPreview,
  enforceBanwordOnJoin,
  executeBanword,
  handleBanwordInteraction,
  listBanRules,
  matchBanPattern,
  normalizeBanText,
  parseBanPattern,
  planBanword,
  removeBanRule,
  resetBanwordPreviewsForTests,
  saveBanRule,
} from "./banword.js";
import { forgetMemberCache } from "./member-cache.js";
import { setRoleTiersForTests } from "./shared/tiers.js";

const OWNER = "100000000000000001";
const OTHER = "100000000000000002";
const GUILD_OWNER = "100000000000000009";
const BOT = "999999999999999999";
const TIER0_ROLE = "300000000000000000";
process.env.PND_OWNER_DISCORD_ID = OWNER;
const reset = () => { db.exec("DELETE FROM banword_rules"); resetBanwordPreviewsForTests(); };

function member(id, { username = "user", globalName = null, nickname = null, bot = false, roles = [], bannable = true, kickable = true, guild = null } = {}) {
  const actions = [];
  return {
    id, nickname, bannable, kickable, guild, actions,
    user: { id, username, globalName, bot },
    roles: { cache: new Map(roles.map((r) => [r, {}])) },
    ban: async (opts) => { actions.push({ type: "ban", reason: opts?.reason }); },
    kick: async (reason) => { actions.push({ type: "kick", reason }); },
  };
}

test("normalisation : majuscules, accents et lettres stylisées ignorés", () => {
  assert.equal(normalizeBanText("  ÉLÈVE  Spam "), "eleve spam");
  assert.equal(normalizeBanText("𝓢𝓟𝓐𝓜"), "spam");
  assert.throws(() => parseBanPattern("ab"), /au moins 3/);
  assert.throws(() => parseBanPattern("x".repeat(41)), /au plus 40/);
  assert.equal(parseBanPattern("Pub-Discord"), "pub-discord");
});

test("le texte est cherché dans le nom d'utilisateur, le nom affiché et le pseudo du serveur", () => {
  assert.equal(matchBanPattern(member("1", { username: "xSpamBot" }), ["spam"]), "spam");
  assert.equal(matchBanPattern(member("1", { globalName: "Le Spammeur" }), ["spam"]), "spam");
  assert.equal(matchBanPattern(member("1", { nickname: "ＳＰＡＭ" }), ["spam"]), "spam");
  assert.equal(matchBanPattern(member("1", { username: "honnete" }), ["spam"]), null);
});

test("plan : bots, OWNER, propriétaire, palier 0 % et membres au-dessus du bot ne sont jamais touchés", () => {
  const tiers = new Map([[TIER0_ROLE, 0]]);
  const members = [
    member("10", { username: "spam1" }),
    member("11", { username: "spam2", bot: true }),
    member(OWNER, { username: "spamowner" }),
    member(GUILD_OWNER, { username: "spamguild" }),
    member("12", { username: "spamzero", roles: [TIER0_ROLE] }),
    member("13", { username: "spamhigh", bannable: false }),
    member("14", { username: "clean" }),
  ];
  const plan = planBanword(members, { pattern: "spam", guildOwnerId: GUILD_OWNER, ownerId: OWNER, botId: BOT, tiers, canAct: (m) => m.bannable });
  assert.deepEqual(plan.targets.map((m) => m.id), ["10"]);
  assert.equal(plan.protectedCount, 4);
  assert.equal(plan.bots, 1);
});

test("règles : enregistrer, mettre à jour, retirer, isolées par serveur", () => {
  reset();
  saveBanRule({ guildId: "g1", pattern: "spam", action: "ban", actorId: OWNER, now: 1 });
  assert.equal(saveBanRule({ guildId: "g1", pattern: "spam", action: "kick", actorId: OWNER, now: 2 }).updated, true);
  assert.deepEqual(listBanRules("g1").map((r) => [r.pattern, r.action]), [["spam", "kick"]]);
  assert.equal(listBanRules("g2").length, 0);
  assert.equal(removeBanRule("g2", "spam"), false);
  assert.equal(removeBanRule("g1", "SPAM"), true);
  assert.equal(listBanRules("g1").length, 0);
});

test("aperçu : un seul clic, auteur seul, expiration", () => {
  reset();
  const preview = createBanwordPreview({ guildId: "g", actorId: OWNER, pattern: "spam", action: "ban", targetCount: 1, now: 0 });
  assert.equal(claimBanwordPreview(preview.id, OTHER, 1).ok, false);
  assert.equal(claimBanwordPreview(preview.id, OWNER, 1).ok, true);
  assert.equal(claimBanwordPreview(preview.id, OWNER, 1).ok, false, "déjà consommé");
  const late = createBanwordPreview({ guildId: "g", actorId: OWNER, pattern: "spam", action: "ban", targetCount: 1, now: 0 });
  assert.match(claimBanwordPreview(late.id, OWNER, 120_000).reason, /expiré/);
});

test("exécution : ban ou kick avec la raison, échecs comptés", async () => {
  const ok = member("10");
  const gone = member("11");
  gone.ban = async () => { throw new Error("Unknown Member"); };
  const result = await executeBanword({ targets: [ok, gone], action: "ban", reason: "r", stepDelayMs: 0 });
  assert.deepEqual([result.done, result.failed, result.doneIds], [1, 1, ["10"]]);
  assert.deepEqual(ok.actions, [{ type: "ban", reason: "r" }]);
  const kicked = member("12");
  await executeBanword({ targets: [kicked], action: "kick", reason: "r2", stepDelayMs: 0 });
  assert.deepEqual(kicked.actions, [{ type: "kick", reason: "r2" }]);
});

test("arrivée : un nom interdit est banni ou expulsé, un nom propre et le palier 0 % passent", async () => {
  reset();
  setRoleTiersForTests("gj", [[TIER0_ROLE, 0]]);
  const guild = { id: "gj", ownerId: GUILD_OWNER, client: { user: { id: BOT } } };
  saveBanRule({ guildId: "gj", pattern: "spam", action: "kick", actorId: OWNER });
  const codes = [];
  const bad = member("20", { globalName: "Spam Shop", guild });
  assert.deepEqual(await enforceBanwordOnJoin(bad, (c) => codes.push(c)), { action: "kick", pattern: "spam" });
  assert.equal(bad.actions[0].type, "kick");
  assert.match(bad.actions[0].reason, /Nom interdit/);
  assert.deepEqual(codes, ["banword_join_applied"]);
  assert.equal(await enforceBanwordOnJoin(member("21", { username: "clean", guild })), null);
  const zero = member("22", { username: "spamzero", roles: [TIER0_ROLE], guild });
  assert.equal(await enforceBanwordOnJoin(zero), null);
  assert.equal(zero.actions.length, 0);
  assert.equal(await enforceBanwordOnJoin(member("23", { username: "spam", bot: true, guild })), null);
  assert.equal(await enforceBanwordOnJoin(member("24", { username: "spam", guild: { ...guild, id: "autre" } })), null, "règles isolées par serveur");
});

function slash(userId, sub, values = {}, guild) {
  const replies = [];
  return {
    replies,
    commandName: "banmot",
    user: { id: userId },
    guild,
    isChatInputCommand: () => true,
    options: { getSubcommand: () => sub, getString: (name) => values[name] ?? null },
    reply: async (payload) => { replies.push(payload); },
    deferReply: async () => {},
    editReply: async (payload) => { replies.push(payload); },
  };
}

function button(userId, customId, guild) {
  const replies = [];
  return {
    replies, customId, guild,
    user: { id: userId },
    isChatInputCommand: () => false,
    isButton: () => true,
    reply: async (payload) => { replies.push(payload); },
    update: async (payload) => { replies.push(payload); },
    deferUpdate: async () => {},
    editReply: async (payload) => { replies.push(payload); },
  };
}

function fakeGuild(members) {
  const guild = { id: "gi", name: "Serveur", ownerId: GUILD_OWNER, client: { user: { id: BOT } } };
  const cache = new Map(members.map((m) => [m.id, m]));
  guild.members = { cache, fetch: async () => cache };
  return guild;
}

test("/banmot : refusé à tout autre que l'OWNER (propriétaire du serveur compris)", async () => {
  reset();
  const guild = fakeGuild([]);
  for (const id of [OTHER, GUILD_OWNER]) {
    const interaction = slash(id, "ajouter", { texte: "spam", action: "ban" }, guild);
    assert.equal(await handleBanwordInteraction(interaction), true);
    assert.equal(interaction.replies[0].content, BANWORD_DENIED);
  }
  const click = button(OTHER, "banmot:confirm:abcdefabcdef", guild);
  await handleBanwordInteraction(click);
  assert.equal(click.replies[0].content, BANWORD_DENIED);
});

test("/banmot ajouter : aperçu sans rien toucher, puis confirmation → action + texte gardé", async () => {
  reset();
  setRoleTiersForTests("gi", []);
  const target = member("30", { username: "spamacc" });
  const clean = member("31", { username: "clean" });
  const guild = fakeGuild([target, clean]);
  forgetMemberCache(guild);
  const interaction = slash(OWNER, "ajouter", { texte: "SPAM", action: "ban" }, guild);
  await handleBanwordInteraction(interaction);
  const preview = interaction.replies.at(-1);
  assert.match(preview.content, /Membres actuels concernés : \*\*1\*\*/);
  assert.equal(target.actions.length, 0, "rien n'est fait avant la confirmation");
  assert.equal(listBanRules("gi").length, 0, "le texte n'est gardé qu'à la confirmation");
  const confirmId = preview.components[0].components[0].data.custom_id;
  process.env.PND_BANWORD_STEP_DELAY_MS = "0";
  const click = button(OWNER, confirmId, guild);
  await handleBanwordInteraction(click);
  assert.equal(target.actions[0]?.type, "ban");
  assert.equal(clean.actions.length, 0);
  assert.deepEqual(listBanRules("gi").map((r) => [r.pattern, r.action]), [["spam", "ban"]]);
  assert.match(click.replies.at(-1).content, /terminé/);
  const again = button(OWNER, confirmId, guild);
  await handleBanwordInteraction(again);
  assert.match(again.replies[0].content, /expiré|déjà été utilisé/, "double clic sans effet");
});

test("/banmot annuler : personne n'est touché et rien n'est gardé", async () => {
  reset();
  const target = member("40", { username: "spamacc" });
  const guild = fakeGuild([target]);
  forgetMemberCache(guild);
  const interaction = slash(OWNER, "ajouter", { texte: "spam", action: "kick" }, guild);
  await handleBanwordInteraction(interaction);
  const abortId = interaction.replies.at(-1).components[0].components[1].data.custom_id;
  const click = button(OWNER, abortId, guild);
  await handleBanwordInteraction(click);
  assert.match(click.replies[0].content, /annulé/);
  assert.equal(target.actions.length, 0);
  assert.equal(listBanRules("gi").length, 0);
});

test("/banmot liste et retirer", async () => {
  reset();
  const guild = fakeGuild([]);
  saveBanRule({ guildId: "gi", pattern: "spam", action: "ban", actorId: OWNER });
  const list = slash(OWNER, "liste", {}, guild);
  await handleBanwordInteraction(list);
  assert.match(list.replies[0].content, /« spam » → bannir/);
  const remove = slash(OWNER, "retirer", { texte: "Spam" }, guild);
  await handleBanwordInteraction(remove);
  assert.match(remove.replies[0].content, /retiré/);
  assert.equal(listBanRules("gi").length, 0);
});

// ---- Panne PostgreSQL : protections du palier 0 jamais perdues, sinon aucune sanction ----
import { DatabaseSync } from "node:sqlite";
import { banwordTiers } from "./banword.js";
import { setTier0SnapshotDbForTests, tier0ExplicitDetailed } from "./tier0-shield.js";

const CONFIGURED = { SHARED_DATABASE_URL_FWU: "postgres://configured.invalid/db" };
const loader = (map, source) => async () => ({ map: new Map(map), source });
const plain = member("40", { username: "spamplain" });
const zeroMember = member("41", { username: "spamzero", roles: [TIER0_ROLE] });
const ownerMember = member(OWNER, { username: "spamowner" });
const planWith = (tiers) => planBanword([plain, zeroMember, ownerMember], { pattern: "spam", guildOwnerId: GUILD_OWNER, ownerId: OWNER, botId: BOT, tiers });

test("paliers sûrs : base disponible → carte lue et instantané rafraîchi", async () => {
  setTier0SnapshotDbForTests(new DatabaseSync(":memory:"));
  const result = await tier0ExplicitDetailed("gs", { load: loader([[TIER0_ROLE, 0]], "db"), env: CONFIGURED });
  assert.equal(result.source, "db");
  const tiers = await banwordTiers("gs", { loadTier0: async () => result });
  assert.deepEqual(planWith(tiers).targets.map((m) => m.id), ["40"], "seul le membre normal est visé");
});

test("paliers sûrs : base en panne avec cache → cache utilisé", async () => {
  setTier0SnapshotDbForTests(new DatabaseSync(":memory:"));
  const result = await tier0ExplicitDetailed("gs", { load: loader([[TIER0_ROLE, 0]], "cache"), env: CONFIGURED });
  assert.equal(result.source, "cache");
  assert.deepEqual(planWith(await banwordTiers("gs", { loadTier0: async () => result })).targets.map((m) => m.id), ["40"]);
});

test("paliers sûrs : base en panne sans cache → instantané SQLite du palier 0", async () => {
  setTier0SnapshotDbForTests(new DatabaseSync(":memory:"));
  await tier0ExplicitDetailed("gs", { load: loader([[TIER0_ROLE, 0]], "db"), env: CONFIGURED });
  const result = await tier0ExplicitDetailed("gs", { load: async () => { throw new Error("ECONNREFUSED"); }, env: CONFIGURED });
  assert.equal(result.source, "snapshot");
  assert.deepEqual(planWith(await banwordTiers("gs", { loadTier0: async () => result })).targets.map((m) => m.id), ["40"]);
});

test("paliers sûrs : base en panne sans instantané → aucune sanction (fail-closed)", async () => {
  setTier0SnapshotDbForTests(new DatabaseSync(":memory:"));
  const result = await tier0ExplicitDetailed("gs", { load: loader([], "none"), env: CONFIGURED });
  assert.equal(result.source, "none");
  assert.equal(await banwordTiers("gs", { loadTier0: async () => result }), null);
  assert.equal(await banwordTiers("gs", { loadTier0: async () => { throw new Error("boom"); } }), null);
});

test("paliers sûrs : aucune base configurée → aucune association possible, carte vide vérifiée", async () => {
  setTier0SnapshotDbForTests(new DatabaseSync(":memory:"));
  const result = await tier0ExplicitDetailed("gs", { load: loader([], "none"), env: {} });
  assert.equal(result.source, "unconfigured");
  assert.deepEqual(planWith(await banwordTiers("gs", { loadTier0: async () => result })).targets.map((m) => m.id), ["40", "41"], "sans base aucun rôle n'est palier 0, mais l'OWNER reste protégé");
});

test("paliers sûrs : reconnexion → la base refait foi (palier 0 retiré disparaît de l'instantané)", async () => {
  setTier0SnapshotDbForTests(new DatabaseSync(":memory:"));
  await tier0ExplicitDetailed("gs", { load: loader([[TIER0_ROLE, 0]], "db"), env: CONFIGURED });
  assert.equal((await tier0ExplicitDetailed("gs", { load: loader([], "none"), env: CONFIGURED })).source, "snapshot");
  const back = await tier0ExplicitDetailed("gs", { load: loader([[TIER0_ROLE, 10]], "db"), env: CONFIGURED });
  assert.equal(back.source, "db");
  assert.deepEqual(planWith(back.map).targets.map((m) => m.id).sort(), ["40", "41"]);
  assert.equal((await tier0ExplicitDetailed("gs", { load: loader([], "none"), env: CONFIGURED })).source, "none");
  setTier0SnapshotDbForTests(null);
});

test("arrivée : l'OWNER n'est jamais sanctionné, même si son nom contient le texte", async () => {
  reset();
  const guild = { id: "go", ownerId: GUILD_OWNER, client: { user: { id: BOT } } };
  saveBanRule({ guildId: "go", pattern: "spam", action: "ban", actorId: OWNER });
  const owner = member(OWNER, { username: "spamowner", guild });
  assert.equal(await enforceBanwordOnJoin(owner), null);
  assert.equal(owner.actions.length, 0);
});
