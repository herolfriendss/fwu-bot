import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { GROWTH_DIRECTORIES, LONG_MAX, SHORT_MAX, buildListingDraft, cleanListingText, formatDirectories, formatListing, getListing, parseTags, saveListingDraft, validateListing } from "./growth-scout.js";
import { reviewDeliverable } from "./core-agents.js";

const memory = () => new DatabaseSync(":memory:");

test("la fiche ne contient ni lien, ni mention, ni identifiant, ni nom de produit", () => {
  const draft = buildListingDraft({
    guildName: "Les Nuits <@123456789012345678>",
    memberCount: 420,
    pitch: "Rejoins-nous https://discord.gg/abc et discord.gg/xyz, FWU 112233445566778899 @everyone",
    highlights: ["musique", "inconnu", "jeux"],
    tags: "chill, musique, fwu, a, jeux, jeux",
  });
  const text = `${draft.short}\n${draft.long}`;
  assert.doesNotMatch(text, /https?:|discord\.gg|<@|\d{17,20}|FWU|@everyone/i);
  assert.ok(draft.short.length <= SHORT_MAX && draft.long.length <= LONG_MAX);
  assert.match(draft.long, /Musique et radio/);
  assert.deepEqual(draft.tags, ["chill", "musique", "jeux"]);
  assert.equal(reviewDeliverable(draft).ok, true);
  assert.match(draft.short, /420 membres/);
});

test("nombre de membres inconnu : jamais inventé", () => {
  const draft = buildListingDraft({ guildName: "Serveur", memberCount: null });
  assert.doesNotMatch(`${draft.short}${draft.long}`, /membres\./);
});

test("brouillon → validation OWNER → toute modification repasse en brouillon", () => {
  const db = memory();
  assert.equal(getListing("g1", { db }), null);
  saveListingDraft("g1", "u1", buildListingDraft({ guildName: "A" }), { db, now: 1000 });
  assert.equal(getListing("g1", { db }).status, "brouillon");
  assert.match(formatListing(getListing("g1", { db })), /Brouillon/);
  assert.match(formatDirectories(getListing("g1", { db })), /rien ne doit être soumis/);
  assert.equal(validateListing("g1", "owner", { db, now: 2000 }), true);
  assert.equal(validateListing("g1", "owner", { db, now: 2001 }), false, "déjà validée");
  assert.equal(getListing("g1", { db }).status, "validee");
  assert.match(formatDirectories(getListing("g1", { db })), /Fiche validée/);
  saveListingDraft("g1", "u2", buildListingDraft({ guildName: "A", pitch: "nouveau" }), { db, now: 3000 });
  assert.equal(getListing("g1", { db }).status, "brouillon");
  assert.equal(getListing("g2", { db }), null, "isolation par serveur");
});

test("annuaires figés et aucune capacité d'envoi", async () => {
  assert.ok(GROWTH_DIRECTORIES.length >= 3);
  const mod = await import("./growth-scout.js");
  assert.equal(Object.keys(mod).some((name) => /send|post|publish|dm|contact/i.test(name)), false);
  assert.match(formatDirectories(null), /aucun message privé/);
});

test("étiquettes et nettoyage", () => {
  assert.deepEqual(parseTags("a b c d e f g"), []);
  assert.equal(parseTags("un,deux,trois,quatre,cinq,six").length, 5);
  assert.equal(cleanListingText("  x   y  ", 10), "x y");
});

// --- /agents fiche, fiche-valider, annuaires ---
const { handleAgentsInteraction } = await import("./features/agents-commands.js");
const OWNER = "100000000000000001";
function cmd(sub, { userId = OWNER, options = {} } = {}) {
  const calls = [];
  return {
    calls, guildId: "200000000000000001", guild: { name: "Les Nuits", memberCount: 50 },
    commandName: "agents", user: { id: userId }, member: { roles: { cache: new Map() } },
    isChatInputCommand: () => true,
    options: { getSubcommand: () => sub, getString: (name) => options[name] ?? null },
    reply: async (p) => calls.push(p),
  };
}

test("/agents fiche-valider : refus immédiat pour tout autre que l'OWNER configuré", async () => {
  const db = memory();
  const env = { PND_OWNER_DISCORD_ID: OWNER };
  const i = cmd("fiche-valider", { userId: "300000000000000001" });
  await handleAgentsInteraction(i, {}, { db, env });
  assert.match(i.calls[0].content, /Seul l'OWNER/);
  assert.equal(i.calls[0].ephemeral, true);
});

test("/agents fiche puis fiche-valider par l'OWNER : réponses privées, fiche prête", async () => {
  const db = memory();
  const env = { PND_OWNER_DISCORD_ID: OWNER };
  const make = cmd("fiche", { options: { presentation: "Une communauté chill.", points: "musique,jeux" } });
  await handleAgentsInteraction(make, {}, { db, env });
  assert.match(make.calls[0].content, /Brouillon/);
  assert.equal(make.calls[0].ephemeral, true);
  const ok = cmd("fiche-valider");
  await handleAgentsInteraction(ok, {}, { db, env });
  assert.match(ok.calls[0].content, /Validée par l'OWNER/);
  const dirs = cmd("annuaires");
  await handleAgentsInteraction(dirs, {}, { db, env });
  assert.match(dirs.calls[0].content, /DISBOARD/);
});
