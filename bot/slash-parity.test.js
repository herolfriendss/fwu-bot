import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ACTIVE_BOT_PROFILE_IDS, DEFAULT_PREFIXES, PREFIX_COMMAND_OWNERS, botsConfigPath, loadBotPrefixes, parsePrefixedMessage, validatePrefixes } from "./bot-runtime.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SLASH_FOR_PREFIX, prefixifyPayload, prefixifyText, slashifyPayload, slashifyText } from "./prefix-to-slash.js";
import { runtimeSource } from "./runtime-source.js";

const { SLASH_COMMANDS, EXTRA_SLASH_COMMANDS } = await import("../src/lib/slash-commands.ts");



function pathExists(path) {
  const [root, ...rest] = path.split(" ");
  let node = [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS].find((command) => command.name === root);
  for (const part of rest) node = node?.options?.find((option) => option.name === part && option.type <= 2);
  return Boolean(node);
}

// Commandes qui n'existent qu'en préfixe (unban sur GUARD, mv et dogfix selon les profils).
const PREFIX_ONLY = ["unban", "mv", "dogfix"];

test("every prefix command has a slash equivalent, except the documented prefix-only ones", () => {
  const tokens = Object.values(PREFIX_COMMAND_OWNERS).flat();
  const missing = tokens.filter((token) => !SLASH_FOR_PREFIX[token]);
  assert.deepEqual(missing.sort(), [...PREFIX_ONLY].sort(), "commande préfixe sans équivalent slash déclaré");
  const broken = Object.entries(SLASH_FOR_PREFIX).filter(([, path]) => !pathExists(path)).map(([token, path]) => `${token} → /${path}`);
  assert.deepEqual(broken, [], "chemin slash introuvable dans le catalogue");
});

test("each bot reads its own prefix and commands answer only on their owning bot", () => {
  const prefixes = loadBotPrefixes({});
  const example = JSON.parse(readFileSync(new URL("./config/bots.example.json", import.meta.url), "utf8"));
  const validatedExample = validatePrefixes(example.prefixes);
  assert.deepEqual(validatedExample, DEFAULT_PREFIXES, "le fichier d'exemple valide aussi les préfixes réservés");
  assert.deepEqual(prefixes, Object.fromEntries(ACTIVE_BOT_PROFILE_IDS.map((id) => [id, DEFAULT_PREFIXES[id]])));
  assert.equal(parsePrefixedMessage("$abo", prefixes).owner, "investplus");
  assert.equal(parsePrefixedMessage("$100 pour moi", prefixes), null, "un montant ne forme pas une commande");
  assert.deepEqual(parsePrefixedMessage("+ban 123456789012345678 spam", prefixes), { owner: "guard", prefix: "+", word: "ban", canonical: "=ban 123456789012345678 spam" });
  assert.equal(parsePrefixedMessage(";mv <@123456789012345678>", prefixes).owner, "fdpdlavoc");
  assert.equal(parsePrefixedMessage("~dice", prefixes).owner, "arcade");
  assert.equal(parsePrefixedMessage("-dice", prefixes), null, "dice appartient à ARCADE (~)");
  assert.equal(parsePrefixedMessage("?afk on", prefixes).owner, "social");
  assert.equal(parsePrefixedMessage("!giveaway", prefixes).owner, "event");
  assert.equal(parsePrefixedMessage("&ticket", prefixes).owner, "dispatch");
  assert.equal(parsePrefixedMessage("*aide", prefixes).owner, "fwu");
  assert.equal(parsePrefixedMessage("*ban 1", prefixes), null, "* ne donne pas accès aux commandes de domaine PRIME");
  assert.equal(parsePrefixedMessage("=ban 1", prefixes), null, "ban appartient à GUARD (+)");
  assert.equal(parsePrefixedMessage("+play", prefixes), null);
  assert.equal(parsePrefixedMessage("-_-", prefixes), null, "un smiley ne forme pas une commande");
  assert.equal(parsePrefixedMessage("; salut", prefixes), null);
  assert.equal(parsePrefixedMessage("?aide", prefixes).owner, "social", "SOCIAL a son aide");
  assert.equal(parsePrefixedMessage("award", prefixes), null, "un mot courant ne forme pas une commande");
  assert.equal(parsePrefixedMessage("aide", prefixes), null);
  assert.throws(() => validatePrefixes({ ...DEFAULT_PREFIXES, fwu: "/" }), /Préfixe invalide/);
  assert.throws(() => validatePrefixes({ ...DEFAULT_PREFIXES, fisc: "+" }), /conflit/);
  assert.throws(() => validatePrefixes({ ...DEFAULT_PREFIXES, fisc: "ff" }), /une seule lettre minuscule/);
  assert.throws(() => validatePrefixes({ ...DEFAULT_PREFIXES, guard: "A" }), /une seule lettre minuscule/);
  assert.throws(() => validatePrefixes({ ...DEFAULT_PREFIXES, guard: "/" }), /une seule lettre minuscule/);
  assert.deepEqual(validatePrefixes({ ...DEFAULT_PREFIXES, guard: "q" }).guard, "q");
  const source = runtimeSource();
  // Le domaine d'une commande préfixée vient de prefixCommandDomain (profil courant ; monobot : préfixe tapé).
  assert.match(source, /const commandDomain = prefixCommandDomain\(\{ monobot: MONOBOT, profile: RUNTIME\.profile, prefixedOwner: prefixed\?\.owner \?\? null, hosted: hostedList\(\) \}\);/);
  assert.match(source, /const runCmd = \(\.\.\.domains\) => ownCommand && domains\.includes\(commandDomain\);/);
  assert.match(source, /const owner = slashCommandOwner\(command\.name\);/);
  assert.match(source, /slashRegistrationPlan\(RUNTIME, SLASH_COMMANDS, EXTRA_SLASH_COMMANDS, 100, hostedList\(\)\)/);
  assert.doesNotMatch(source, /PND_PREFIX_COMMANDS/);
});
test("slash registration refuses an over-limit plan before retiring or mutating commands", () => {
  const source = runtimeSource();
  const guard = source.indexOf("if (plan.skipped.length)");
  const retirement = source.indexOf("for (const name of plan.retire)");
  const update = source.indexOf("for (const command of plan.register)");
  assert.ok(guard >= 0 && retirement > guard && update > guard);
  assert.match(source.slice(guard, retirement), /record\("slash_commands_over_limit"\)[\s\S]*?return;/);
});
test("the 5 bots read one shared prefix file (PND_DATA_DIR/bots.json)", () => {
  const shared = mkdtempSync(join(tmpdir(), "fwu-prefixes-"));
  assert.match(botsConfigPath({ PND_DATA_DIR: shared }), /config\/bots\.json$/, "sans fichier partagé : bot/config/bots.json");
  writeFileSync(join(shared, "bots.json"), JSON.stringify({ prefixes: { ...DEFAULT_PREFIXES, guard: "q" } }));
  assert.equal(botsConfigPath({ PND_DATA_DIR: shared }), join(shared, "bots.json"));
  assert.equal(loadBotPrefixes({ PND_DATA_DIR: shared }).guard, "q");
  writeFileSync(join(shared, "bots.json"), "{ cassé");
  assert.throws(() => loadBotPrefixes({ PND_DATA_DIR: shared }), /JSON valide/);
  assert.equal(botsConfigPath({ PND_BOTS_CONFIG: "/x/y.json", PND_DATA_DIR: shared }), "/x/y.json");
});

test("replies of a prefix command show the bot's own prefix", () => {
  assert.equal(prefixifyText("Utilise `=mv @membre`.", "v"), "Utilise `vmv @membre`.");
  assert.equal(prefixifyText("`=ban ID`", "g"), "`gban ID`");
  assert.equal(prefixifyText("`=afk on`", "s"), "`safk on`");
  assert.deepEqual(prefixifyPayload({ content: "`=play x`", embeds: [{ description: "`=skip`" }] }, "v"), { content: "`vplay x`", embeds: [{ description: "`vskip`" }] });
});

test("help texts written for = are translated into slash commands", () => {
  assert.equal(slashifyText("Utilise `=ticket help`."), "Utilise `/ticket help`.");
  assert.equal(slashifyText("`=unpv` puis `=pv liste`"), "`/voice private retirer` puis `/voice private liste`");
  assert.equal(slashifyText("`=pv`"), "`/voice private activer`");
  assert.equal(slashifyText("`=pv mode detection`"), "`/voice private mode detection`");
  assert.equal(slashifyText("`=pv cohote @membre`"), "`/voice private cohote action:ajouter membre:@membre`");
  assert.equal(slashifyText("`=pv cohote retirer @membre`"), "`/voice private cohote action:retirer membre:@membre`");
  assert.equal(slashifyText("`=pv cohotes`"), "`/voice private cohote action:liste`");
  assert.equal(slashifyText("`=pv revoquer @membre`"), "`/voice private revoquer @membre`");
  assert.equal(slashifyText("`=access @membre`"), "`/voice access grant @membre`");
  assert.equal(slashifyText("`=unaccess @membre`"), "`/voice access revoke @membre`");
  assert.equal(slashifyText("`=rep @membre [raison]`"), "`/rep donner @membre [raison]`");
  assert.equal(slashifyText("`=rephistorique @B`"), "`/rep historique @B`");
  assert.equal(slashifyText("`=pndia crée un rôle`"), "`/ia demande crée un rôle`");
  assert.equal(slashifyText("`=casino roulette 10 rouge`"), "`/casino roulette 10 rouge`");
  assert.equal(slashifyText("`=play daft punk`"), "`/music player play daft punk`");
  assert.equal(slashifyText("`=musicpanel`"), "`/music player panel`");
  assert.equal(slashifyText("`=inconnu`"), "`=inconnu`", "une commande personnalisée reste intacte");
  assert.equal(slashifyText("rien à changer"), "rien à changer");
  const payload = slashifyPayload({ content: "`=afk off`", embeds: [{ description: "`=guardian-review list`", fields: [{ name: "x", value: "`=solde`" }] }] });
  assert.equal(payload.content, "`/afk off`");
  assert.equal(payload.embeds[0].description, "`/guildguard review`");
  assert.equal(slashifyText("`=guardian-review resolve 4 cleared`"), "`/guildguard resolve 4 cleared`");
  assert.equal(payload.embeds[0].fields[0].value, "`/balance`");
});

// V2 — bot par bot, avec son préfixe : chaque commande slash d'un bot à préfixe est joignable
// en préfixe (commande dédiée ou pont générique) et seulement sur ce bot. FWU PRIME : préfixe p pour aide partagée, commandes de domaine uniquement en slash.
test("V2: every slash command of a prefixed bot answers with that bot's prefix, and only there", async () => {
  const { SLASH_COMMAND_OWNERS, BRIDGED_PREFIX_COMMANDS, isBridgedPrefixCommand } = await import("./bot-runtime.js");
  const prefixes = loadBotPrefixes({});
  for (const [bot, names] of Object.entries(SLASH_COMMAND_OWNERS ?? {})) {
    if (bot === "fwu") { assert.deepEqual(BRIDGED_PREFIX_COMMANDS.fwu, []); continue; }
    for (const name of names) {
      const parsed = parsePrefixedMessage(`${prefixes[bot]}${name}`, prefixes);
      assert.equal(parsed?.owner, bot, `${prefixes[bot]}${name} doit répondre sur ${bot}`);
      assert.ok(PREFIX_COMMAND_OWNERS[bot].includes(name) || isBridgedPrefixCommand(bot, name), `${bot} ${name}`);
      for (const [other, prefix] of Object.entries(prefixes)) {
        if (other !== bot && prefix && prefix !== prefixes[bot]) assert.notEqual(parsePrefixedMessage(`${prefix}${name}`, prefixes)?.owner, bot);
      }
    }
  }
});
