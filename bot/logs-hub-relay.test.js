// Mission 04, B-13 (décision 145) : contrat du relais vers le Logs Hub. Un journal garde
// l'identité de son serveur source, reste dans les salons de cette source et n'est jamais
// relayé depuis le hub lui-même ni depuis un serveur inconnu.
import assert from "node:assert/strict";
import test from "node:test";
import {
  ACTIVE_SOURCE_GUILD_IDS,
  ALL_LOG_CHANNELS,
  LOGS_HUB_GUILD_ID,
  RESERVED_SOURCE_GUILD_ID,
  lastLogsHubFailure,
  logRolesForCategory,
  LOG_ROLES,
  MZ_LOG_ROLES,
  sendToLogsHub,
} from "./logs-hub.js";

const PND = ACTIVE_SOURCE_GUILD_IDS[0];

function fakeHub({ without = [] } = {}) {
  const roles = [...LOG_ROLES, ...MZ_LOG_ROLES].map((role, index) => ({ id: `role-${index}`, name: role.name }));
  const everyone = { id: "everyone", name: "@everyone" };
  const bot = { id: "bot" };
  const guild = { id: LOGS_HUB_GUILD_ID, roles: { everyone, cache: { find: (predicate) => roles.find(predicate) } }, members: { me: bot } };
  const categories = new Map();
  const categoryFor = (name, source) => {
    if (!categories.has(name)) {
      categories.set(name, {
        name,
        guild,
        permissionOverwrites: { cache: { values: () => [] } },
        permissionsFor(target) {
          const view = new Set(logRolesForCategory(name, source).map((role) => role.name));
          const canView = target.id === "everyone" ? false : target.id === "bot" || view.has(target.name);
          return { has: (permission) => (permission === "ViewChannel" ? canView : target.id === "bot" && ["SendMessages", "EmbedLinks"].includes(permission)) };
        },
      });
    }
    return categories.get(name);
  };
  const sent = [];
  const channels = ALL_LOG_CHANNELS.filter((spec) => !without.includes(spec.name)).map((spec) => ({
    name: spec.name,
    source: spec.source,
    parent: categoryFor(spec.category, spec.source),
    permissionsLocked: true,
    isTextBased: () => true,
    async send(payload) { sent.push({ channel: spec.name, source: spec.source, payload }); },
  }));
  guild.channels = { cache: { find: (predicate) => channels.find(predicate) } };
  return { guild, sent };
}

const clientWith = (hub) => ({ guilds: { cache: new Map([[LOGS_HUB_GUILD_ID, hub.guild]]) } });
const embed = (title, logCategory = null) => ({ title, description: "Détail", ...(logCategory ? { logCategory } : {}) });

test("a source log reaches its own channel and keeps the source server identity", async () => {
  const hub = fakeHub();
  const original = embed("🔨 Membre banni", "moderation");
  const before = structuredClone(original);
  assert.equal(await sendToLogsHub(clientWith(hub), { id: PND, name: "Serveur source" }, original), true);
  assert.equal(hub.sent.length, 1);
  const [{ channel, source, payload }] = hub.sent;
  assert.equal(source, "pnd");
  assert.equal(channel, ALL_LOG_CHANNELS.find((spec) => spec.source === "pnd" && spec.key === "moderation").name);
  assert.equal(payload.embeds[0].footer.text, `PND • Serveur source (${PND})`, "slug, name and ID of the source server");
  assert.ok(payload.embeds[0].timestamp);
  assert.deepEqual(original, before, "the caller's embed is not modified");
  assert.deepEqual(payload.allowedMentions.parse ?? [], [], "no @everyone or role parsing");
});

test("the hub itself and unknown servers are never relayed", async () => {
  const hub = fakeHub();
  assert.equal(await sendToLogsHub(clientWith(hub), { id: LOGS_HUB_GUILD_ID, name: "Hub" }, embed("Test", "security")), false);
  assert.equal(await sendToLogsHub(clientWith(hub), { id: "100000000000000099", name: "Inconnu" }, embed("Test", "security")), false);
  assert.match(lastLogsHubFailure().reason, /aucun salon prévu/);
  assert.equal(hub.sent.length, 0);
});

test("PND and MZ logs stay in their own channel sets, never each other's", async () => {
  const hub = fakeHub();
  for (const key of ["moderation", "security", "members", "staff"]) {
    await sendToLogsHub(clientWith(hub), { id: PND, name: "PND" }, embed("x", key));
    await sendToLogsHub(clientWith(hub), { id: RESERVED_SOURCE_GUILD_ID, name: "MZ" }, embed("x", key));
  }
  const pnd = hub.sent.filter((item) => item.payload.embeds[0].footer.text.startsWith("PND"));
  const mz = hub.sent.filter((item) => item.payload.embeds[0].footer.text.startsWith("MZ"));
  assert.equal(pnd.length, 4);
  assert.equal(mz.length, 4);
  assert.ok(pnd.every((item) => item.source === "pnd" && !item.channel.startsWith("mz-")));
  assert.ok(mz.every((item) => item.source === "mz" && item.channel.startsWith("mz-")));
});

test("a missing optional channel falls back inside the same source, a missing required one fails", async () => {
  const optional = ALL_LOG_CHANNELS.find((spec) => spec.source === "pnd" && spec.optional);
  const hub = fakeHub({ without: [optional.name] });
  assert.equal(await sendToLogsHub(clientWith(hub), { id: PND, name: "PND" }, embed("x", optional.key)), true);
  const fallback = ALL_LOG_CHANNELS.find((spec) => spec.source === "pnd" && spec.key === optional.fallback);
  assert.equal(hub.sent[0].channel, fallback.name);
  assert.equal(hub.sent[0].source, "pnd");

  const required = ALL_LOG_CHANNELS.find((spec) => spec.source === "pnd" && spec.key === "moderation");
  const broken = fakeHub({ without: [required.name] });
  assert.equal(await sendToLogsHub(clientWith(broken), { id: PND, name: "PND" }, embed("x", "moderation")), false);
  assert.equal(broken.sent.length, 0, "never redirected to another source's channel");
});

test("only valid role IDs are mentioned, and only explicitly allowed users", async () => {
  const hub = fakeHub();
  await sendToLogsHub(clientWith(hub), { id: PND, name: "PND" }, embed("x", "security"), "", [], ["200000000000000002"], {
    mentionRoleIds: ["300000000000000003", "@everyone", "not-an-id"],
  });
  const { payload } = hub.sent[0];
  assert.equal(payload.content, "<@&300000000000000003>");
  assert.deepEqual(payload.allowedMentions.roles, ["300000000000000003"]);
  assert.deepEqual(payload.allowedMentions.users, ["200000000000000002"]);
});
