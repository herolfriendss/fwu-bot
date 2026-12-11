import { familySlashPath, familyHelpPath } from "./command-families.js";
import assert from "node:assert/strict";
import test from "node:test";
import {
  BOT_PROFILE_IDS,
  BOT_PROFILES,
  RETIRED_MUSIC_SLASH_ROOTS,
  RETIRED_SLASH_COMMANDS,
  SHARED_SLASH_COMMANDS,
  claimDomainLease,
  createDomainGate,
  enqueueRelayedLog,
  formatBotsDiagnostic,
  listDomainLeases,
  parseDelegatedProfiles,
  prefixCommandOwner,
  releaseDomainLease,
  resolveBotRuntime,
  slashCommandNamesForProfile,
  slashCommandOwner,
  slashRegistrationPlan,
  takeRelayedLogs,
  requeueRelayedLog,
  relayedLogLosses,
  formatRelayLossLine,
  pendingRelayedLogs,
} from "./bot-runtime.js";
import { db } from "./database.js";
import { runtimeSource } from "./runtime-source.js";

const { existsSync } = await import("node:fs");
const sharedCatalogue = new URL("../src/lib/slash-commands.ts", import.meta.url);
const { SLASH_COMMANDS, EXTRA_SLASH_COMMANDS } = await import((existsSync(sharedCatalogue) ? sharedCatalogue : new URL("./slash-commands.ts", import.meta.url)).href);

test("every catalogue command has exactly one owner (or is shared by all bots)", () => {
  for (const command of [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS]) {
    const owner = slashCommandOwner(command.name);
    assert.ok(owner || SHARED_SLASH_COMMANDS.includes(command.name), `/${command.name} sans propriétaire`);
  }
  const perProfile = BOT_PROFILE_IDS.map((id) => slashCommandNamesForProfile(id).filter((n) => !SHARED_SLASH_COMMANDS.includes(n)));
  const all = perProfile.flat();
  assert.equal(new Set(all).size, all.length, "commande attribuée à deux bots");
  assert.equal(all.length + SHARED_SLASH_COMMANDS.length, SLASH_COMMANDS.length + EXTRA_SLASH_COMMANDS.length);
});

test("owner decisions of 2026-11-24 are encoded (FWU = staff + embeds, GUARD = ban/kick)", () => {
  for (const name of ["tempmute", "unmute", "warn", "warnings", "sanction", "sanction-type", "quota", "embed", "reglement", "screening"]) assert.equal(slashCommandOwner(name), "fwu", name);
  for (const name of ["ban", "kick", "blacklist", "wet", "unwet", "guildguard", "purge", "clear", "lock", "unlock", "verify"]) assert.equal(slashCommandOwner(name), "guard", name);
  assert.equal(slashCommandOwner("ia"), "suckme");
  // Flotte du 04/12 : SOCIAL, EVENT, DISPATCH, ARCADE et AUTHORITY reprennent leurs domaines.
  for (const name of ["afk", "profil", "rep", "famille"]) assert.equal(slashCommandOwner(name), "social", name);
  for (const name of ["giveaway", "live", "sondage", "event", "anim"]) assert.equal(slashCommandOwner(name), "event", name);
  for (const name of ["ticket", "candidature", "suggestion"]) assert.equal(slashCommandOwner(name), "dispatch", name);
  for (const name of ["dice", "coinflip", "trivia", "jeu"]) assert.equal(slashCommandOwner(name), "arcade", name);
  assert.equal(slashCommandOwner("authority"), "authority");
  for (const name of ["cards", "pack", "trade"]) assert.equal(slashCommandOwner(name), "fisc", name);
  assert.equal(slashCommandOwner("music"), "fdpdlavoc");
  for (const name of ["play", "recherche", "pause", "resume", "skip", "stop", "queue", "nowplaying", "volume", "loop", "shuffle", "clearqueue", "remove", "join", "leave", "musicpanel"]) {
    assert.equal(slashCommandOwner(name), null, `${name} reste disponible sous /music player, mais n'est plus une racine`);
    assert.ok(RETIRED_SLASH_COMMANDS.includes(name), `/${name} sera supprimée au prochain enregistrement`);
  }
  assert.equal(slashCommandOwner("voice"), "fdpdlavoc");
  for (const name of ["access", "unaccess"]) {
    assert.equal(slashCommandOwner(name), "fdpdlavoc", `/${name} rétablie (06/12)`);
    assert.equal(RETIRED_SLASH_COMMANDS.includes(name), false, `/${name} n'est plus supprimée à l'enregistrement`);
  }
  for (const name of ["pv", "unpv"]) assert.equal(slashCommandOwner(name), "fdpdlavoc", `/${name} rétablie (27/11)`);
  assert.equal(slashCommandOwner("voc"), "fdpdlavoc");
  assert.equal(slashCommandOwner("sysp"), "fwu", "SYS+ est centralisé sur FWU PRIME");
  for (const name of ["dog", "menotte", "wakeup", "anti-moove", "rankall", "lockname"]) assert.equal(slashCommandOwner(name), "suckme", name);
  for (const name of ["balance", "pay", "shop", "casino", "business"]) assert.equal(slashCommandOwner(name), "fisc", name);
  // Décision 118 (05/12) : /invest appartient à Invest +.
  assert.equal(slashCommandOwner("invest"), "investplus");
  assert.equal(slashCommandOwner("mute"), null, "/mute est remplacée par /tempmute");
  assert.equal(slashCommandOwner("aide"), null);
});

test("music actions have one canonical slash route and retired roots are removed", () => {
  const music = SLASH_COMMANDS.find((command) => command.name === "music");
  const player = music?.options?.find((option) => option.name === "player");
  const playerActions = new Set(player?.options?.map((option) => option.name));
  const roots = new Set([...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS].map((command) => command.name));
  for (const root of RETIRED_MUSIC_SLASH_ROOTS) {
    assert.ok(RETIRED_SLASH_COMMANDS.includes(root), `/${root} is scheduled for removal`);
    assert.ok(!roots.has(root), `/${root} is not registered as a duplicate root`);
    assert.ok(playerActions.has(root === "musicpanel" ? "panel" : root), `/${root} remains under /music player`);
  }
});

test("every bot registers all its commands (no more skipped /afk) and retires the others' commands", () => {
  for (const id of BOT_PROFILE_IDS) {
    const plan = slashRegistrationPlan({ profile: id, delegated: [] }, SLASH_COMMANDS, EXTRA_SLASH_COMMANDS);
    assert.deepEqual(plan.skipped, [], `${id} : commandes ignorées (limite Discord de 100)`);
    assert.ok(plan.register.length <= 100, id);
    const registered = new Set(plan.register.map((c) => c.name));
    for (const name of plan.retire) assert.ok(!registered.has(name), `${id} enregistre et retire ${name}`);
    assert.ok(plan.retire.includes("mute"), `${id} retire l'ancienne /mute`);
  }
  // Régression du bug AFK : /afk était la 105e commande de FWU, jamais enregistrée.
  const social = slashRegistrationPlan({ profile: "social", delegated: [] }, SLASH_COMMANDS, EXTRA_SLASH_COMMANDS);
  assert.ok(social.register.some((c) => c.name === "afk"));
  // Flotte : tant que SOCIAL n'est pas en ligne, SUCK ME garde ses commandes (rien ne disparaît).
  const suckme = slashRegistrationPlan({ profile: "suckme", delegated: [] }, SLASH_COMMANDS, EXTRA_SLASH_COMMANDS);
  assert.ok(!suckme.register.some((c) => c.name === "afk") && suckme.retire.includes("afk"));
  const hosting = slashRegistrationPlan({ profile: "suckme", delegated: [] }, SLASH_COMMANDS, EXTRA_SLASH_COMMANDS, 100, ["social", "event", "dispatch", "authority"]);
  assert.deepEqual(hosting.skipped, [], "SUCK ME hôte reste sous la limite de 100");
  for (const name of ["afk", "giveaway", "ticket", "authority"]) assert.ok(hosting.register.some((c) => c.name === name) && !hosting.retire.includes(name), name);
  assert.ok(hosting.retire.includes("ban"));
  // Décision OWNER du 05/12 : chaque bot enregistre de nouveau TOUTES ses commandes
  // (plus rien n'est caché dans /menu), plus /aide, /status et /menu.
  for (const id of BOT_PROFILE_IDS) {
    const plan = slashRegistrationPlan({ profile: id, delegated: [] }, SLASH_COMMANDS, EXTRA_SLASH_COMMANDS);
    const names = new Set(plan.register.map((c) => c.name));
    // Familles (décisions 157 et 173) : /dogall est enregistrée comme /dog all,
    // /roletemp comme le groupe /role temp, /blacklist comme /bl list|check|remove.
    const paths = new Set(plan.register.flatMap((c) => (c.options ?? []).flatMap((o) => o.type === 1 ? [`/${c.name} ${o.name}`]
      : o.type === 2 ? [`/${c.name} ${o.name}`, ...(o.options ?? []).map((leaf) => `/${c.name} ${o.name} ${leaf.name}`)] : [])));
    for (const name of slashCommandNamesForProfile(id)) assert.ok(names.has(name) || paths.has(familySlashPath(name)) || paths.has(familyHelpPath(name)) || (familyHelpPath(name) && names.has(familyHelpPath(name).slice(1))), `${id} doit enregistrer /${name}`);
    for (const name of ["aide", "status", "menu"]) assert.ok(names.has(name), `${id} : /${name}`);
  }
  for (const name of ["wakeup", "menotte", "malus", "logs", "lockname", "dog"]) assert.ok(suckme.register.some((c) => c.name === name), `SUCK ME : /${name}`);
  // Familles (décision 157) : /dog et /menotte portent les sous-commandes ; les anciennes racines sont retirées.
  const dogRoot = suckme.register.find((c) => c.name === "dog");
  assert.deepEqual(dogRoot.options.map((o) => [o.type, o.name]), [[1, "add"], [1, "all"], [1, "remove"], [1, "removeall"], [1, "info"]]);
  assert.deepEqual(suckme.register.find((c) => c.name === "menotte").options.map((o) => o.name), ["add", "remove", "info"]);
  for (const name of ["dogall", "undog", "undogall", "doginfo", "unmenotte", "menotteinfo"]) {
    assert.ok(!suckme.register.some((c) => c.name === name) && suckme.retire.includes(name), `ancienne racine /${name} retirée`);
  }
  const guard = slashRegistrationPlan({ profile: "guard", delegated: [] }, SLASH_COMMANDS, EXTRA_SLASH_COMMANDS);
  for (const name of ["antinuke", "casier", "nuit", "purge", "clear", "bl", "wet"]) assert.ok(guard.register.some((c) => c.name === name), `GUARD : /${name}`);
  // Décision 173 : /bl add|remove|list|check remplace /bl, /unbl et /blacklist ; /wet porte ses six actions.
  assert.deepEqual(guard.register.find((c) => c.name === "bl").options.map((o) => o.name), ["add", "remove", "list", "check"]);
  for (const name of ["unbl", "blacklist", "unwet"]) assert.ok(!guard.register.some((c) => c.name === name) && guard.retire.includes(name), `GUARD retire /${name}`);
  const suckRole = suckme.register.find((c) => c.name === "role");
  assert.deepEqual(suckRole.options.map((o) => o.name), ["add", "remove", "list", "history", "all", "temp", "access"]);
  for (const name of ["roleadd", "removerole", "rankall", "roletemp", "rankacces", "untipeu"]) assert.ok(suckme.retire.includes(name), `SUCK ME retire /${name}`);
  // Décision 178 : /rank et /unrank (rangs) restent enregistrées à part.
  for (const name of ["rank", "unrank"]) assert.ok(suckme.register.some((c) => c.name === name) && !suckme.retire.includes(name), `SUCK ME : /${name}`);
  const voc = slashRegistrationPlan({ profile: "fdpdlavoc", delegated: [] }, SLASH_COMMANDS, EXTRA_SLASH_COMMANDS);
  assert.deepEqual(voc.register.find((c) => c.name === "access").options.map((o) => o.name), ["add", "remove", "all", "list", "reset"]);
  for (const name of ["pv", "unpv"]) assert.ok(voc.register.some((c) => c.name === name), `/${name} reste un raccourci`);
  const fwu = slashRegistrationPlan({ profile: "fwu", delegated: ["guard"] }, SLASH_COMMANDS, EXTRA_SLASH_COMMANDS);
  for (const name of ["quota", "embed", "agents", "accueil"]) assert.ok(fwu.register.some((c) => c.name === name), `Bot principal : /${name}`);
  assert.ok(fwu.retire.includes("afk") && fwu.retire.includes("ban") && fwu.retire.includes("play"), "FWU retire les commandes des autres bots");
  assert.ok(hosting.register.some((c) => c.name === "clan") && !hosting.retire.includes("clan"), "SUCK ME hôte de SOCIAL garde /clan");
  // ARCADE hébergé par LE FISC : ses commandes restent déclarées telles quelles (pas de disposition).
  const fiscHost = slashRegistrationPlan({ profile: "fisc", delegated: [] }, SLASH_COMMANDS, EXTRA_SLASH_COMMANDS, 100, ["arcade"]);
  for (const name of ["dice", "coinflip", "trivia", "jeu"]) assert.ok(fiscHost.register.some((c) => c.name === name), name);
});

test("Discord root overflow is visible in the plan instead of appearing complete", () => {
  const plan = slashRegistrationPlan({ profile: "fwu", delegated: [] }, SLASH_COMMANDS, EXTRA_SLASH_COMMANDS, 1);
  assert.equal(plan.register.length, 1);
  assert.ok(plan.skipped.length > 0);
  assert.ok(plan.skipped.every((name) => !plan.register.some((command) => command.name === name)));
});

test("prefix ownership follows the first word only (canonical = form)", () => {
  assert.equal(prefixCommandOwner("=play lofi"), "fdpdlavoc");
  assert.equal(prefixCommandOwner("=P lofi"), "fdpdlavoc");
  assert.equal(prefixCommandOwner("=resume"), "fdpdlavoc");
  assert.equal(prefixCommandOwner("=afk on réunion"), "social");
  assert.equal(prefixCommandOwner("=menotte @x"), "suckme");
  assert.equal(prefixCommandOwner("=mv 123"), "fdpdlavoc");
  assert.equal(prefixCommandOwner("=accessall"), "fdpdlavoc");
  assert.equal(prefixCommandOwner("=ban @x"), "guard");
  assert.equal(prefixCommandOwner("=unban 1"), "guard");
  assert.equal(prefixCommandOwner("=dice"), "arcade");
  assert.equal(prefixCommandOwner("=pv"), "fdpdlavoc");
  assert.equal(prefixCommandOwner("=pay @x 10"), "fisc");
  assert.equal(prefixCommandOwner("=guardian-review list"), "guard");
  assert.equal(prefixCommandOwner("=plays"), null, "pas de correspondance partielle");
  assert.equal(prefixCommandOwner("=playlist"), "fdpdlavoc", "V2 : /playlist répond aussi en préfixe (pont)");
  assert.equal(prefixCommandOwner("bonjour"), null);
  assert.equal(prefixCommandOwner("=macommande"), null, "commandes personnalisées : aucun propriétaire intégré");
});

test("prefix ownership matches the handler that really answers each command", async () => {
  // Snapshot of the smoke harness (npm run smoke with SMOKE_PREFIX_MAP): handler → bot(s).
  const handlerOwner = {
    economy: ["fisc"], casino: ["fisc"], business: ["fisc"],
    music: ["fdpdlavoc"], radio: ["fdpdlavoc"],
    social: ["suckme", "social"], cards: ["fisc"], games: ["suckme", "fisc", "event", "arcade"], organization: ["suckme", "event", "dispatch", "social"], tickets: ["suckme", "dispatch"],
    dog: ["suckme"], lockname: ["suckme"], roles: ["suckme"], "staff-audit": ["suckme"], automation: ["suckme"],
    autorules: ["suckme"], sysplus: ["fwu"],
  };
  const { readFileSync } = await import("node:fs");
  const snapshot = JSON.parse(readFileSync(new URL("./fixtures/prefix-handlers.json", import.meta.url), "utf8"));
  for (const [token, handlers] of Object.entries(snapshot)) {
    const owner = prefixCommandOwner(token);
    assert.ok(owner, `${token} sans propriétaire`);
    for (const handler of handlers) {
      if (handler === "voice") assert.ok(["fdpdlavoc", "suckme"].includes(owner), `${token} (module vocal mixte) → ${owner}`);
      else assert.ok(handlerOwner[handler]?.includes(owner), `${token} traité par ${handler} mais attribué à ${owner}`);
    }
  }
  // Each handler domain label in index.js must match the bot that owns its commands.
  const source = runtimeSource();
  assert.match(source, /runCmd\("suckme", "social"\) && await handleResumeMessage/);
  assert.match(source, /runCmd\("guard"\) && await handleBlacklistMessage/);
  assert.match(source, /runCmd\("suckme", "dispatch"\) && await handleTicketsMessage/);
  assert.match(source, /runCmd\("fisc"\) && await handleCardsMessage/);
  assert.match(source, /runCmd\("suckme", "fisc", "event", "arcade"\) && await handleGamesMessage/);
  assert.match(source, /runCmd\("guard"\) && await handleGuardPrefixCommand/);
  assert.match(source, /runCmd\("fdpdlavoc"\) && await handleVoiceMoveCommand/);
  assert.match(source, /runCmd\("fwu"\) && await handleSysPlusMessage/, "SYS+ est traité par FWU PRIME");
  assert.doesNotMatch(source, /runCmd\("suckme"\) && await handleSysPlusMessage/, "SUCK ME ne peut pas exécuter SYS+");
});

test("runtime resolution: FWU by default, dedicated bots need their own token", () => {
  const legacy = resolveBotRuntime({ DISCORD_TOKEN: "a" });
  assert.equal(legacy.profile, "fwu");
  assert.equal(legacy.token, "a");
  assert.deepEqual(legacy.delegated, []);
  assert.deepEqual(resolveBotRuntime({ DISCORD_TOKEN: "a", PND_FWU_DELEGATED: "guard, fisc" }).delegated, ["guard", "fisc"]);
  assert.throws(() => resolveBotRuntime({ PND_FWU_DELEGATED: "fwu" }));
  assert.throws(() => resolveBotRuntime({ PND_BOT_PROFILE: "core" }), /PND_BOT_PROFILE/);
  for (const profile of BOT_PROFILE_IDS.filter((id) => BOT_PROFILES[id].planned)) {
    assert.throws(() => resolveBotRuntime({ PND_BOT_PROFILE: profile }), /profil réservé/);
  }
  assert.throws(() => resolveBotRuntime({ PND_BOT_PROFILE: "guard", DISCORD_TOKEN: "a" }), /PND_GUARD_TOKEN/);
  assert.throws(() => resolveBotRuntime({ PND_BOT_PROFILE: "guard", DISCORD_TOKEN: "a", PND_GUARD_TOKEN: "a" }), /autre application/);
  const guard = resolveBotRuntime({
    PND_BOT_PROFILE: "GUARD", DISCORD_TOKEN: "a", PND_GUARD_TOKEN: "b",
    V4_ALLOWED_GUILD_IDS: "100000000000000001", PND_GUARD_GUILD_IDS: "200000000000000002",
  });
  assert.equal(guard.profile, "guard");
  assert.equal(guard.token, "b");
  assert.equal(guard.guildAllowlist, "200000000000000002");
  const guardWithoutDedicatedAllowlist = resolveBotRuntime({
    PND_BOT_PROFILE: "GUARD", DISCORD_TOKEN: "a", PND_GUARD_TOKEN: "b",
    V4_ALLOWED_GUILD_IDS: "100000000000000001",
  });
  assert.equal(guardWithoutDedicatedAllowlist.guildAllowlist, "", "no global allowlist fallback for specialised bots");
  assert.deepEqual(parseDelegatedProfiles(""), []);
});

test("domain leases: one holder at a time, FWU takes the domain back when the lease expires", () => {
  db.exec("DELETE FROM bot_domain_leases");
  let clock = 1_000_000;
  const now = () => clock;
  const fwu = createDomainGate({ profile: "fwu", holder: "fwu:1", now, cacheMs: 0 });
  const guard = createDomainGate({ profile: "guard", holder: "guard:1", now, ttlMs: 60_000, cacheMs: 0 });
  const guardTwin = createDomainGate({ profile: "guard", holder: "guard:2", now, ttlMs: 60_000, cacheMs: 0 });
  fwu.tick(); // FWU connected: it holds its own lease

  // Before GUARD starts, FWU handles everything: historical mode.
  assert.equal(fwu.servesAll(), true);
  assert.equal(fwu.serves("guard"), true);
  assert.equal(guard.serves("guard"), false);

  assert.equal(guard.tick(), true);
  assert.equal(guardTwin.tick(), false, "un second GUARD ne traite rien");
  assert.equal(guard.serves("guard"), true);
  assert.equal(guard.serves("fisc"), false);
  assert.equal(guardTwin.serves("guard"), false);
  assert.equal(fwu.serves("guard"), false, "FWU s'efface");
  assert.equal(fwu.serves("fisc"), true);
  assert.equal(fwu.serves("fwu"), true);
  assert.equal(fwu.servesAll(), false);

  // At any instant exactly one process handles each domain.
  for (const domain of BOT_PROFILE_IDS) {
    const handlers = [fwu, guard, guardTwin].filter((gate) => gate.serves(domain));
    assert.equal(handlers.length, 1, domain);
  }

  // GUARD crashes (no renewal): after the TTL, FWU takes over again.
  clock += 61_000;
  assert.equal(fwu.serves("guard"), true);
  assert.equal(guardTwin.tick(), true, "un GUARD relancé reprend le verrou");
  assert.equal(fwu.serves("guard"), false);
  guardTwin.release();
  assert.equal(fwu.serves("guard"), true);
  assert.equal(listDomainLeases(clock).filter((l) => l.live).length, 0);
});


test("an unreadable lease never makes FWU or a backup bot assume a domain", () => {
  db.exec("DELETE FROM bot_domain_leases");
  let clock = 2_000_000;
  let unavailable = true;
  const readLease = () => {
    if (unavailable) throw new Error("SQLite unavailable");
    return null;
  };
  const fwu = createDomainGate({ profile: "fwu", holder: "fwu:unknown", now: () => clock, cacheMs: 0, readLease });
  const backup = createDomainGate({ profile: "suckme", holder: "suckme:unknown", now: () => clock, cacheMs: 0, readLease });
  fwu.tick();
  backup.tick();
  assert.equal(fwu.serves("guard"), false, "FWU does not take over an unknown GUARD lease");
  assert.equal(fwu.servesAll(), false, "unknown leases prevent single-bot fallback mode");
  assert.equal(backup.serves("guard"), false, "a backup does not take over when lease state is unknown");
  unavailable = false;
  fwu.forgetCache();
  backup.forgetCache();
  assert.equal(fwu.serves("guard"), true, "FWU resumes only after absence is confirmed");
  assert.equal(fwu.servesAll(), true);
  backup.release();
});

test("lease helpers are idempotent for the holder", () => {
  db.exec("DELETE FROM bot_domain_leases");
  assert.equal(claimDomainLease("fisc", "a", 10, 100), true);
  assert.equal(claimDomainLease("fisc", "a", 50, 100), true);
  assert.equal(claimDomainLease("fisc", "b", 100, 100), false);
  assert.equal(claimDomainLease("fisc", "b", 151, 100), true);
  releaseDomainLease("fisc", "a");
  assert.equal(listDomainLeases(152)[0].holder, "b");
  releaseDomainLease("fisc", "b");
});

test("relayed logs are delivered once, in order, and bounded in age", () => {
  db.exec("DELETE FROM bot_log_outbox");
  const embed = { title: "⛔ Membre banni", description: "Membre : <@1>", color: 0xef4444, toJSON() { return { title: this.title, description: this.description, color: this.color }; } };
  assert.equal(enqueueRelayedLog({ guildId: "g", sourceProfile: "guard", embed }, 1_000), true);
  assert.equal(enqueueRelayedLog({ guildId: "g", sourceProfile: "fisc", embed: { title: "💰 Achat" } }, 2_000), true);
  assert.equal(enqueueRelayedLog({ guildId: "", sourceProfile: "fisc", embed }), false);
  const first = takeRelayedLogs(1);
  assert.equal(first.length, 1);
  assert.equal(first[0].sourceProfile, "guard");
  assert.deepEqual(first[0].embed, { title: "⛔ Membre banni", description: "Membre : <@1>", color: 0xef4444 });
  assert.equal(takeRelayedLogs(10)[0].embed.title, "💰 Achat");
  assert.deepEqual(takeRelayedLogs(10), []);
  db.exec("DELETE FROM bot_log_relay_losses");
  enqueueRelayedLog({ guildId: "g", sourceProfile: "guard", embed }, 0);
  enqueueRelayedLog({ guildId: "g", sourceProfile: "guard", embed }, 25 * 60 * 60_000);
  assert.equal(takeRelayedLogs(10, 25 * 60 * 60_000).length, 1, "les logs de plus de 24 h sont abandonnés");
  assert.deepEqual(relayedLogLosses().map((r) => [r.reason, r.count]), [["trop_vieux", 1]], "et comptés comme perdus");
});

test("un log relayé non publié est remis en file, avec délai, puis compté perdu au 3e échec", () => {
  db.exec("DELETE FROM bot_log_outbox; DELETE FROM bot_log_relay_losses;");
  const embed = { title: "⛔ Membre banni" };
  enqueueRelayedLog({ guildId: "g", sourceProfile: "guard", embed }, 1_000);
  const [first] = takeRelayedLogs(10, 1_000);
  assert.equal(first.attempts, 0);
  assert.equal(requeueRelayedLog(first, 2_000), true);
  assert.deepEqual(takeRelayedLogs(10, 2_000), [], "pas de nouvel essai immédiat");
  const [second] = takeRelayedLogs(10, 2_000 + 30_000);
  assert.equal(second.attempts, 1);
  assert.equal(second.embed.title, "⛔ Membre banni");
  assert.equal(second.createdAt, 1_000, "l'heure d'origine est gardée");
  assert.equal(requeueRelayedLog(second, 40_000), true);
  assert.deepEqual(takeRelayedLogs(10, 40_000 + 59_000), []);
  const [third] = takeRelayedLogs(10, 40_000 + 60_000);
  assert.equal(third.attempts, 2);
  assert.equal(requeueRelayedLog(third, 200_000), false);
  assert.equal(pendingRelayedLogs(), 0);
  assert.match(formatRelayLossLine(), /Logs relayés perdus : 1 \(1 non publiés après 3 essais\)/);
  db.exec("DELETE FROM bot_log_relay_losses");
  assert.match(formatRelayLossLine(), /perdus : 0/);
});

test("bots diagnostic shows who handles each domain", () => {
  db.exec("DELETE FROM bot_domain_leases; DELETE FROM bot_log_outbox;");
  claimDomainLease("guard", "guard:1", 1_000_000, 60_000);
  const text = formatBotsDiagnostic(1_010_000);
  assert.match(text, /🟢 \*\*GUARD\*\* — en ligne/);
  assert.match(text, /⚪ \*\*LE FISC\*\* — non démarré ou arrêté : \*\*le bot principal reprend les événements de ce domaine\*\*/);
  assert.doesNotMatch(text, /FWU/, "aucun nom de produit dans Discord");
  assert.match(text, /⚪ \*\*Invest \+\*\* \(facultatif\) — non démarré : aucun domaine Invest \+ actif/);
  assert.match(text, /⚪ \*\*SOCIAL\*\* — non démarré : ses commandes restent sur \*\*SUCK ME\*\* en attendant/);
  assert.match(text, /⚪ \*\*ARCADE\*\* — non démarré : ses commandes restent sur \*\*LE FISC\*\* en attendant/);
  assert.match(text, /Logs relayés en attente : 0/);
  assert.match(formatBotsDiagnostic(2_000_000), /⚪ \*\*GUARD\*\*.*dernier signe/);
  db.exec("DELETE FROM bot_domain_leases");
});

test("bots diagnostic shows connection failures and definitive stops", async () => {
  const { recordGatewayFailure, clearGatewayFailures } = await import("./gateway-watchdog.js");
  for (let i = 0; i < 6; i++) recordGatewayFailure(db, "guard", "TokenInvalid", 1_000_000);
  recordGatewayFailure(db, "fisc", "startup_timeout", 1_000_000);
  const text = formatBotsDiagnostic(1_010_000);
  assert.match(text, /🔴 \*\*GUARD\*\* — arrêté après 6 échecs de connexion à Discord \(TokenInvalid\)/);
  assert.match(text, /🟠 \*\*LE FISC\*\* — 1 échec\(s\) de connexion/);
  clearGatewayFailures(db, "guard"); clearGatewayFailures(db, "fisc");
  assert.doesNotMatch(formatBotsDiagnostic(1_010_000), /échec/);
});

test("every dedicated profile, including optional Invest+, can claim only its own domain", () => {
  db.exec("DELETE FROM bot_domain_leases");
  let clock = 5_000_000;
  const now = () => clock;
  const fwu = createDomainGate({ profile: "fwu", holder: "fwu:matrix", now, cacheMs: 0 });
  fwu.tick();

  for (const profile of BOT_PROFILE_IDS.filter((id) => id !== "fwu" && !BOT_PROFILES[id].planned)) {
    const gate = createDomainGate({
      profile,
      holder: `${profile}:matrix`,
      now,
      ttlMs: 60_000,
      cacheMs: 0,
    });

    assert.equal(fwu.serves(profile), true, `FWU doit reprendre ${profile} avant le démarrage`);
    assert.equal(gate.serves(profile), false, `${profile} ne doit rien traiter avant son verrou`);
    assert.equal(gate.tick(), true, `${profile} doit pouvoir prendre son domaine`);
    assert.equal(gate.serves(profile), true);
    assert.equal(fwu.serves(profile), false, `FWU doit céder ${profile}`);

    for (const other of BOT_PROFILE_IDS.filter((id) => id !== profile && id !== "fwu")) {
      assert.equal(gate.serves(other), false, `${profile} ne doit jamais traiter ${other}`);
    }

    gate.release();
    assert.equal(fwu.serves(profile), true, `FWU doit reprendre ${profile} après libération`);
    assert.equal(gate.serves(profile), false);
    clock += 1_000;
  }

  db.exec("DELETE FROM bot_domain_leases");
});

test("every dedicated application resolves its own unique token, including optional Invest+", () => {
  const seenTokens = new Set(["main-token"]);
  for (const profile of BOT_PROFILE_IDS.filter((id) => id !== "fwu" && !BOT_PROFILES[id].planned)) {
    const token = `token-${profile}`;
    assert.equal(seenTokens.has(token), false);
    seenTokens.add(token);
    const runtime = resolveBotRuntime({
      DISCORD_TOKEN: "main-token",
      PND_BOT_PROFILE: profile,
      [BOT_PROFILES[profile].tokenEnv]: token,
    });
    assert.equal(runtime.profile, profile);
    assert.equal(runtime.token, token);
  }

  assert.throws(() => resolveBotRuntime({
    DISCORD_TOKEN: "main-token",
    PND_BOT_PROFILE: "investplus",
  }), /PND_INVESTPLUS_TOKEN/);
});

test("préfixes : symboles d'avant, uniques pour chaque application (décision 05/12)", async () => {
  const { DEFAULT_PREFIXES, validatePrefixes, BOT_PROFILE_IDS } = await import("./bot-runtime.js");
  assert.deepEqual(DEFAULT_PREFIXES, { fwu: "*", guard: "+", fdpdlavoc: ";", suckme: "=", fisc: "-", investplus: "$", social: "?", event: "!", dispatch: "&", arcade: "~", authority: "^" });
  assert.equal(new Set(Object.values(DEFAULT_PREFIXES)).size, BOT_PROFILE_IDS.length);
  assert.deepEqual(validatePrefixes(DEFAULT_PREFIXES), DEFAULT_PREFIXES);
  assert.equal(validatePrefixes({ ...DEFAULT_PREFIXES, guard: "g" }).guard, "g", "une lettre reste acceptée");
  assert.throws(() => validatePrefixes({ ...DEFAULT_PREFIXES, guard: "!!" }), /Préfixes en conflit/, "« !! » commence comme « ! » (EVENT)");
  assert.equal(validatePrefixes({ ...DEFAULT_PREFIXES, guard: "++" }).guard, "++");
  assert.throws(() => validatePrefixes({ ...DEFAULT_PREFIXES, guard: "/" }), /Préfixe invalide/);
  assert.throws(() => validatePrefixes({ ...DEFAULT_PREFIXES, guard: "vv" }), /Préfixe invalide/);
  assert.throws(() => validatePrefixes({ ...DEFAULT_PREFIXES, guard: "=" }), /Préfixes en conflit/);
});

test("mauvais préfixe : le bot propriétaire est trouvé, la commande n'est pas exécutée", async () => {
  const { misprefixedCommand, parsePrefixedMessage, DEFAULT_PREFIXES } = await import("./bot-runtime.js");
  assert.deepEqual(misprefixedCommand("=pv", DEFAULT_PREFIXES), { owner: "fdpdlavoc", typedPrefix: "=", word: "pv", correct: ";pv" });
  assert.equal(misprefixedCommand("+dog @x", DEFAULT_PREFIXES).correct, "=dog");
  assert.equal(misprefixedCommand(";pv", DEFAULT_PREFIXES), null, "bonne forme : pas d'indication");
  assert.equal(misprefixedCommand("=bonjour", DEFAULT_PREFIXES), null, "mot inconnu : silence");
  assert.equal(misprefixedCommand("- liste de courses", DEFAULT_PREFIXES), null);
  for (const [text, owner] of [["+aide", "guard"], [";aide", "fdpdlavoc"], ["=aide", "suckme"], ["=help", "suckme"], ["-aide", "fisc"], ["$aide", "investplus"], ["*aide", "fwu"]]) {
    assert.equal(parsePrefixedMessage(text, DEFAULT_PREFIXES)?.owner, owner, text);
  }
  assert.equal(parsePrefixedMessage(";moveall #a", DEFAULT_PREFIXES)?.owner, "fdpdlavoc");
});

test("chain relay: SUCK ME covers GUARD only when GUARD and FWU are both gone, and the reverse", () => {
  db.exec("DELETE FROM bot_domain_leases");
  let clock = 9_000_000;
  const now = () => clock;
  const fwu = createDomainGate({ profile: "fwu", holder: "fwu:c", now, cacheMs: 0 });
  const guard = createDomainGate({ profile: "guard", holder: "guard:c", now, cacheMs: 0 });
  const suckme = createDomainGate({ profile: "suckme", holder: "suckme:c", now, cacheMs: 0 });
  const fisc = createDomainGate({ profile: "fisc", holder: "fisc:c", now, cacheMs: 0 });
  fwu.tick(); suckme.tick(); fisc.tick();
  assert.equal(fwu.serves("guard"), true, "GUARD absent, FWU vivant : FWU relaie");
  assert.equal(suckme.serves("guard"), false);
  clock += 61_000; suckme.tick(); fisc.tick(); // FWU stops renewing (disconnected)
  assert.equal(suckme.serves("guard"), true, "FWU et GUARD absents : SUCK ME relaie");
  assert.deepEqual(suckme.relayedDomains(), ["guard"]);
  assert.equal(fisc.serves("guard"), false, "seul le relais désigné prend le relais");
  assert.equal(fisc.serves("suckme"), false);
  guard.tick();
  assert.equal(suckme.serves("guard"), false, "GUARD revenu : SUCK ME s'efface");
  assert.equal(guard.serves("suckme"), false, "SUCK ME vivant : GUARD ne le couvre pas");
  suckme.release();
  assert.equal(guard.serves("suckme"), true, "SUCK ME et FWU absents : GUARD couvre le bouclier tier 0");
  for (const domain of ["guard", "suckme"]) {
    // FWU is disconnected here: it receives no Discord event, only the live bots count.
    assert.equal([guard, suckme, fisc].filter((g) => g.serves(domain)).length, 1, `un seul traitant pour ${domain}`);
  }
  db.exec("DELETE FROM bot_domain_leases");
});

test("un bots.json ancien ou invalide n'empêche jamais un bot de démarrer", async () => {
  const { tolerantPrefixes, upgradeLegacyPrefixes, DEFAULT_PREFIXES } = await import("./bot-runtime.js");
  const warnings = [];
  const warn = (text) => warnings.push(text);
  // Ancien fichier à symboles (FWU sans préfixe) : les symboles sont gardés, FWU reprend « * ».
  assert.deepEqual(tolerantPrefixes({ fwu: null, guard: "+", fdpdlavoc: ";", suckme: "=", fisc: "-", investplus: "$" }, warn), DEFAULT_PREFIXES);
  assert.match(warnings[0], /FWU PRIME/);
  // Les anciennes lettres par défaut reprennent les symboles ; une lettre choisie à la main est gardée.
  const letters = { fwu: "p", guard: "g", fdpdlavoc: "v", suckme: "s", fisc: "f", investplus: "i", social: "c", event: "e", dispatch: "d", arcade: "a", authority: "h" };
  assert.deepEqual(tolerantPrefixes(upgradeLegacyPrefixes(letters), () => assert.fail("pas d'alerte")), DEFAULT_PREFIXES);
  assert.equal(tolerantPrefixes(upgradeLegacyPrefixes({ ...letters, guard: "x" }), warn).guard, "x");
  // Conflit après réparation : tous les préfixes par défaut.
  assert.deepEqual(tolerantPrefixes({ ...DEFAULT_PREFIXES, fwu: null, guard: "*" }, warn), DEFAULT_PREFIXES);
  assert.deepEqual(tolerantPrefixes(DEFAULT_PREFIXES, () => assert.fail("pas d'alerte")), DEFAULT_PREFIXES);
});

test("BOT_SYNC_URL : site local accepté, sinon SITE_URL", async () => {
  const { botSyncBase } = await import("./bot-runtime.js");
  assert.equal(botSyncBase({ SITE_URL: "https://site.example/", BOT_SYNC_URL: "http://127.0.0.1:3000" }), "http://127.0.0.1:3000");
  assert.equal(botSyncBase({ SITE_URL: "https://site.example/" }), "https://site.example");
  assert.equal(botSyncBase({ SITE_URL: "https://site.example", BOT_SYNC_URL: "http://evil.example" }), "https://site.example", "HTTP distant refusé");
  assert.equal(botSyncBase({ SITE_URL: "https://site.example", BOT_SYNC_URL: "https://user:pw@other.example" }), "https://site.example");
  assert.equal(botSyncBase({ SITE_URL: "https://site.example", BOT_SYNC_URL: "pas une url" }), "https://site.example");
});

test("flotte : SUCK ME et LE FISC hébergent les nouveaux bots tant qu'ils ne sont pas en ligne", async () => {
  const { currentHostedProfiles, FLEET_HOSTS } = await import("./bot-runtime.js");
  const { prefixCommandDomain } = await import("./monobot-runtime.js");
  assert.deepEqual(currentHostedProfiles("suckme", 0, () => null), ["social", "event", "dispatch", "authority"]);
  assert.deepEqual(currentHostedProfiles("fisc", 0, () => null), ["arcade"]);
  assert.deepEqual(currentHostedProfiles("guard", 0, () => null), []);
  assert.deepEqual(currentHostedProfiles("suckme", 0, (id) => (id === "event" ? { holder: "event:1" } : null)), ["social", "dispatch", "authority"], "EVENT en ligne reprend ses commandes");
  assert.equal(currentHostedProfiles("suckme", 0, () => { throw new Error("base"); }), null, "base illisible : état inchangé");
  for (const host of Object.values(FLEET_HOSTS)) assert.ok(["suckme", "fisc"].includes(host));
  assert.equal(prefixCommandDomain({ monobot: false, profile: "suckme", prefixedOwner: "event", hosted: ["event"] }), "event");
  assert.equal(prefixCommandDomain({ monobot: false, profile: "suckme", prefixedOwner: "event", hosted: [] }), null);
  assert.equal(prefixCommandDomain({ monobot: false, profile: "fisc", prefixedOwner: "guard", hosted: ["arcade"] }), null, "jamais le domaine d'un bot non hébergé");
  // L'hôte réenregistre ses commandes quand l'état change.
  const { readFileSync } = await import("node:fs");
  const source = runtimeSource();
  assert.match(source, /if \(owner && owner !== (?:ctx\.)?RUNTIME\.profile && !(?:ctx\.)?HOSTED\.has\(owner\) && !(?:ctx\.)?MONOBOT\)/);
  assert.match(source, /HOSTED = new Set\(next\);[\s\S]{0,200}void registerSlashCommands\(\);/);
  // La fin d'un giveaway modifie le message publié par /giveaway : même bot que la commande.
  assert.match(source, /startGamesScheduler\(client, record, \(\) => carriesDomain\("event"\), \(id\) => guildAllowed\(id, ALLOWED_GUILDS\) && !isLogsHub\(id\)\);/);
  assert.match(source, /!carriesDomain\("authority"\)/);
});
