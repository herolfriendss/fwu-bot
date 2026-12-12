import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  classify,
  createVigieForwarder,
  payloadLeaks,
  readVigieConfig,
  signBody,
  IMPORTANT_WINDOW_MS,
  URGENT_WINDOW_MS,
} from "./vigie-forward.js";

const GUILD_ID = "156264348598154455";
const ACTOR = "234567890123456789";
const TARGET = "345678901234567890";
const SECRET = "ab".repeat(24);
const HOOK = "https://vigie.example.test/hook";
const TOKEN = `M${"A".repeat(24)}.${"B".repeat(6)}.${"C".repeat(27)}`;

function typed(action, { category = "security", actor = ACTOR, target = null, details = "suppression de salon — mesure : rôles retirés", title } = {}) {
  return {
    title: title ?? `🚨 ${action}`,
    description: details,
    fields: [
      { name: "Acteur", value: actor ? `<@${actor}>` : "Automatique" },
      { name: "Action", value: action },
      { name: "Cible", value: target ? `<@${target}>` : "—" },
    ],
    timestamp: "2026-12-12T08:41:07.000Z",
    footer: { text: `Journal typé • ${category} • ${action}` },
  };
}

function harness({ env = {}, fetch } = {}) {
  const calls = [];
  const tasks = [];
  let clock = Date.parse("2026-12-12T08:41:07.000Z");
  const fetchImpl = fetch ?? (async (_url, init) => {
    calls.push({ url: _url, init, raw: init.body, body: JSON.parse(init.body) });
    return { ok: true };
  });
  const forwarder = createVigieForwarder({
    env: { VIGIE_WEBHOOK_URL: HOOK, VIGIE_WEBHOOK_SECRET: SECRET, ...env },
    fetch: fetchImpl,
    now: () => clock,
    schedule: (fn, ms) => { tasks.push({ fn, ms }); },
    random: () => "salt",
  });
  return {
    forwarder,
    calls,
    tasks,
    advance: (ms) => { clock += ms; },
    take(ms) {
      const due = tasks.filter((task) => task.ms === ms);
      for (const task of due) tasks.splice(tasks.indexOf(task), 1);
      for (const task of due) task.fn();
      return due.length;
    },
  };
}

async function flush() {
  for (let step = 0; step < 20; step += 1) await new Promise((resolve) => setImmediate(resolve));
}

const guild = { id: GUILD_ID };

test("sans URL ou sans secret, le module est muet", async () => {
  assert.equal(readVigieConfig({}), null);
  assert.equal(readVigieConfig({ VIGIE_WEBHOOK_URL: HOOK }), null);
  assert.equal(readVigieConfig({ VIGIE_WEBHOOK_SECRET: SECRET }), null);
  assert.equal(readVigieConfig({ VIGIE_WEBHOOK_URL: "http://vigie.example.test/hook", VIGIE_WEBHOOK_SECRET: SECRET }), null);
  const calls = [];
  const forwarder = createVigieForwarder({ env: {}, fetch: async () => { calls.push(1); return { ok: true }; } });
  assert.doesNotThrow(() => forwarder.forward(guild, typed("antinuke"), {}));
  await flush();
  assert.equal(calls.length, 0);
});

test("signature GitHub du corps brut, en-tête configurable, ou Bearer", async () => {
  const raw = JSON.stringify({ schema: 1 });
  const expected = `sha256=${createHmac("sha256", SECRET).update(raw).digest("hex")}`;
  assert.equal(signBody(SECRET, raw), expected);

  const signed = harness();
  signed.forwarder.forward(guild, typed("antinuke"), { sourceProfile: "guard" });
  await flush();
  assert.equal(signed.calls.length, 1);
  assert.equal(signed.calls[0].init.headers["Content-Type"], "application/json");
  assert.equal(signed.calls[0].init.headers["X-Hub-Signature-256"], signBody(SECRET, signed.calls[0].raw));
  assert.equal(signed.calls[0].init.headers.Authorization, undefined);
  assert.equal(signed.calls[0].raw.includes(SECRET), false);
  assert.equal(signed.calls[0].raw.includes(HOOK), false);

  const custom = harness({ env: { VIGIE_WEBHOOK_SIGNATURE_HEADER: "X-Vigie-Signature" } });
  custom.forwarder.forward(guild, typed("antinuke"), { sourceProfile: "guard" });
  await flush();
  assert.equal(custom.calls[0].init.headers["X-Vigie-Signature"], signBody(SECRET, custom.calls[0].raw));
  assert.equal(custom.calls[0].init.headers["X-Hub-Signature-256"], undefined);

  const bearer = harness({ env: { VIGIE_WEBHOOK_AUTH: "bearer" } });
  bearer.forwarder.forward(guild, typed("token_leak", { details: "Un token a été supprimé." }), {});
  await flush();
  assert.equal(bearer.calls[0].init.headers.Authorization, `Bearer ${SECRET}`);
  assert.equal(bearer.calls[0].init.headers["X-Hub-Signature-256"], undefined);
  assert.equal(bearer.calls[0].raw.includes(SECRET), false);
});

test("format v1, liste d'autorisation et gravités urgence ou important seulement", async () => {
  const box = harness();
  const event = classify(typed("antinuke"), { guildId: GUILD_ID, sourceProfile: "guard" });
  assert.equal(event.type, "antinuke");
  assert.equal(event.severity, "urgent");
  assert.equal(event.actor_id, ACTOR);
  assert.equal(event.bot, "guard");
  assert.equal(classify(typed("pay", { category: "economy" }), { guildId: GUILD_ID }), null);
  assert.equal(classify(typed("unknown_action"), { guildId: GUILD_ID }), null);
  assert.equal(classify(typed("antinuke"), { guildId: "pas-un-id" }), null);

  box.forwarder.forward(guild, typed("antinuke"), { sourceProfile: "guard" });
  await flush();
  const body = box.calls[0].body;
  assert.deepEqual(Object.keys(body), [
    "schema", "id", "dedup_key", "type", "severity", "source_severity", "category", "bot",
    "guild_id", "actor_id", "target_id", "case_number", "title", "summary", "link", "count",
    "occurred_at", "sent_at",
  ]);
  assert.equal(body.schema, 1);
  assert.equal(body.type, "antinuke");
  assert.equal(body.severity, "urgent");
  assert.equal(body.count, 1);
  assert.equal(body.guild_id, GUILD_ID);
  assert.match(body.id, /^[a-f0-9]{32}$/);
  assert.equal(body.link, null);
});

test("déduplication et fusion de rafale : urgence 60 s, important 10 min", async () => {
  const urgent = harness();
  urgent.forwarder.forward(guild, typed("antinuke"), { sourceProfile: "guard" });
  urgent.forwarder.forward(guild, typed("antinuke"), { sourceProfile: "guard" });
  await flush();
  assert.equal(urgent.calls.length, 1);
  assert.equal(urgent.calls[0].body.count, 1);
  assert.equal(urgent.take(URGENT_WINDOW_MS), 1);
  await flush();
  assert.equal(urgent.calls.length, 2);
  assert.equal(urgent.calls[1].body.count, 2);
  assert.equal(urgent.calls[1].body.dedup_key, urgent.calls[0].body.dedup_key);
  assert.notEqual(urgent.calls[1].body.id, urgent.calls[0].body.id);

  const important = harness();
  const embed = typed("manual_role_reverted", { title: "⚠️ manual_role_reverted", details: "Changement annulé." });
  important.forwarder.forward(guild, embed, {});
  important.forwarder.forward(guild, embed, {});
  await flush();
  assert.equal(important.calls.length, 1);
  assert.equal(important.take(URGENT_WINDOW_MS), 0);
  assert.equal(important.take(IMPORTANT_WINDOW_MS), 1);
  await flush();
  assert.equal(important.calls[1].body.count, 2);
  assert.equal(important.calls[1].body.severity, "important");
});

test("seuils : piège et palier 0 passent en urgence, phishing et rôles n'envoient qu'au seuil", async () => {
  const tier0 = harness();
  const reverted = typed("tier0_reverted", { title: "⚠️ tier0_reverted", actor: ACTOR, target: TARGET, details: "Micro rétabli." });
  tier0.forwarder.forward(guild, reverted, { sourceProfile: "suckme" });
  tier0.forwarder.forward(guild, reverted, { sourceProfile: "suckme" });
  tier0.forwarder.forward(guild, reverted, { sourceProfile: "suckme" });
  await flush();
  assert.equal(tier0.calls.length, 2);
  assert.equal(tier0.calls[0].body.severity, "important");
  assert.equal(tier0.calls[1].body.severity, "urgent");
  assert.equal(tier0.calls[1].body.type, "tier0_reverted");

  const traps = harness();
  const trap = typed("trap_caught", { title: "🚨 trap_caught", target: TARGET, details: "Salon piège." });
  traps.forwarder.forward(guild, trap, {});
  traps.forwarder.forward(guild, trap, {});
  traps.forwarder.forward(guild, trap, {});
  await flush();
  assert.equal(traps.calls.length, 2);
  assert.equal(traps.calls[0].body.severity, "important");
  assert.equal(traps.calls[1].body.severity, "urgent");
  assert.equal(traps.calls[1].body.count, 3);

  const phishing = harness();
  for (let index = 0; index < 4; index += 1) {
    const target = String(400000000000000000n + BigInt(index));
    phishing.forwarder.forward(guild, {
      title: "🎣 Phishing : auteur en quarantaine",
      description: `<@${target}> a tenté de poster un lien de phishing.`,
      timestamp: "2026-12-12T08:41:07.000Z",
    }, {});
  }
  await flush();
  assert.equal(phishing.calls.length, 1);
  assert.equal(phishing.calls[0].body.severity, "urgent");
  assert.equal(phishing.calls[0].body.count, 3);
  assert.equal(phishing.calls[0].body.type, "phishing_quarantine");

  const roles = harness();
  for (let index = 0; index < 6; index += 1) {
    roles.forwarder.forward(guild, { title: "✏️ Rôle modifié", description: `Rôle : <@&${index}>`, timestamp: "2026-12-12T08:41:07.000Z" }, {});
  }
  await flush();
  assert.equal(roles.calls.length, 1);
  assert.equal(roles.calls[0].body.type, "role_updated");
  assert.equal(roles.calls[0].body.severity, "important");
  assert.equal(roles.calls[0].body.count, 5);
});

test("journaux bruts critiques : palier 0, audit, flotte", () => {
  const meta = { guildId: GUILD_ID, sourceProfile: "suckme" };
  const suspended = classify({
    title: "🛡️ Rôle 0 % — annulation suspendue",
    description: `Membre protégé : <@${TARGET}>\nAction répétée par <@${ACTOR}>`,
  }, meta);
  assert.equal(suspended.type, "tier0_loop_stopped");
  assert.equal(suspended.severity, "urgent");
  assert.equal(suspended.actor_id, ACTOR);
  assert.equal(suspended.target_id, TARGET);

  const kicked = classify({ title: "🛡️ Rôle 0 % — expulsion", description: `Membre protégé expulsé : <@${TARGET}>\nAuteur : <@${ACTOR}>` }, meta);
  assert.equal(kicked.type, "tier0_kick");
  assert.equal(kicked.severity, "urgent");

  const owner = classify({
    title: "⚙️ Serveur modifié",
    description: `Propriété transférée : <@${ACTOR}> → <@${TARGET}>`,
  }, { guildId: GUILD_ID });
  assert.equal(owner.type, "guild_owner_changed");
  assert.equal(owner.severity, "urgent");

  const icon = classify({ title: "⚙️ Serveur modifié", description: "Icône modifiée" }, { guildId: GUILD_ID });
  assert.equal(icon, null);

  const mfa = classify({ title: "⚙️ Serveur modifié", description: "2FA modération : 1 → 0" }, { guildId: GUILD_ID });
  assert.equal(mfa.type, "guild_mfa_disabled");
  const mfaOn = classify({ title: "⚙️ Serveur modifié", description: "2FA modération : 0 → 1" }, { guildId: GUILD_ID });
  assert.equal(mfaOn, null);

  const everyone = classify({
    title: "🚨 Permission dangereuse accordée",
    description: "Rôle : @everyone\nNouvelles permissions : **Administrateur**",
  }, { guildId: GUILD_ID });
  assert.equal(everyone.severity, "urgent");
  const role = classify({
    title: "🚨 Permission dangereuse accordée",
    description: "Rôle : <@&111111111111111111>\nNouvelles permissions : **Voir les salons**",
  }, { guildId: GUILD_ID });
  assert.equal(role.severity, "important");

  const guard = classify({ title: "🔴 GUARD hors ligne", description: "Ne répond plus." }, { guildId: GUILD_ID, sourceProfile: "fwu" });
  assert.equal(guard.type, "fleet_bot_down");
  assert.equal(guard.bot, "guard");
  assert.equal(guard.severity, "urgent");
  const fisc = classify({ title: "🔴 LE FISC hors ligne", description: "Ne répond plus." }, { guildId: GUILD_ID });
  assert.equal(fisc.bot, "fisc");
  assert.equal(fisc.severity, "important");
  const prime = classify({ title: "⛔ Bot principal arrêté définitivement", description: "Connexion impossible." }, { guildId: GUILD_ID });
  assert.equal(prime.type, "fleet_bot_stopped");
  assert.equal(prime.severity, "urgent");
});

test("aucun secret, token ou pseudonyme dans le payload", async () => {
  assert.equal(payloadLeaks(`voir ${TOKEN}`), true);
  assert.equal(payloadLeaks("https://discord.com/api/webhooks/1/abc"), true);
  assert.equal(classify(typed("antinuke", { details: `ligne ${TOKEN}` }), { guildId: GUILD_ID }), null);
  assert.equal(classify({
    title: "🚨 Anti-nuke — attaque bloquée",
    description: "https://discord.com/api/webhooks/9/secret",
  }, { guildId: GUILD_ID }), null);

  const box = harness();
  box.forwarder.forward(guild, {
    title: "🚩 Contournement de ban possible",
    description: `Compte <t:1:R> a le même pseudo que le banni **Alice** (\`${TARGET}\`).`,
    timestamp: "2026-12-12T08:41:07.000Z",
  }, {});
  await flush();
  assert.equal(box.calls.length, 1);
  assert.equal(box.calls[0].body.summary.includes("Alice"), false);
  assert.equal(box.calls[0].raw.includes(SECRET), false);
  assert.equal(box.calls[0].raw.includes("api/webhooks"), false);
  assert.equal(box.calls[0].body.type, "ban_evader_suspected");
});

test("un échec réseau ne propage pas et s'arrête après deux relances", async () => {
  let attempts = 0;
  const box = harness({
    fetch: async () => {
      attempts += 1;
      throw new Error("réseau coupé");
    },
  });
  assert.equal(box.forwarder.forward(guild, typed("raid_on"), {}), undefined);
  await flush();
  assert.equal(attempts, 1);
  assert.equal(box.take(2_000), 1);
  await flush();
  assert.equal(box.take(10_000), 1);
  await flush();
  assert.equal(attempts, 3);
  assert.equal(box.tasks.filter((task) => task.ms === 2_000 || task.ms === 10_000).length, 0);

  const sync = createVigieForwarder({
    env: { VIGIE_WEBHOOK_URL: HOOK, VIGIE_WEBHOOK_SECRET: SECRET },
    fetch: () => { throw new Error("coupure immédiate"); },
    schedule: () => {},
  });
  assert.doesNotThrow(() => sync.forward(guild, typed("bot_added"), {}));
});

test("plafond de 30 envois par minute : un seul message de rafale", async () => {
  const box = harness();
  for (let index = 0; index < 31; index += 1) {
    const actor = String(500000000000000000n + BigInt(index));
    box.forwarder.forward(guild, typed("bot_added", { actor, details: "Bot ajouté." }), { sourceProfile: "guard" });
  }
  await flush();
  assert.equal(box.calls.length, 30);
  assert.equal(box.take(5_000), 1);
  await flush();
  assert.equal(box.calls.length, 31);
  assert.equal(box.calls[30].body.type, "overflow");
  assert.equal(box.calls[30].body.count, 1);
  assert.match(box.calls[30].body.summary, /30 envois par minute/);
});

test("aucun battement de cœur n'est envoyé", () => {
  const source = readFileSync(new URL("./vigie-forward.js", import.meta.url), "utf8");
  assert.equal(source.includes("heartbeat"), false);
  assert.equal(source.includes("300_000"), false);
  const box = harness();
  box.forwarder.forward(guild, typed("token_leak", { details: "Token supprimé du salon." }), {});
  assert.equal(box.tasks.some((task) => task.ms === 5 * 60_000), false);
  assert.equal(box.tasks.some((task) => task.ms === URGENT_WINDOW_MS), true);
});

test("les journaux critiques branchés déclarent une action et un acteur", () => {
  const tier0 = readFileSync(new URL("./tier0-shield.js", import.meta.url), "utf8");
  for (const action of ["tier0_loop_stopped", "tier0_revert_failed", "tier0_kick", "tier0_reverted"]) {
    assert.equal(tier0.includes(action), true);
  }
  assert.match(tier0, /actorId/);
  const audit = readFileSync(new URL("./routers/server-audit-events.js", import.meta.url), "utf8");
  for (const action of ["acl_risky_overwrite", "dangerous_permission", "guild_owner_changed", "guild_mfa_disabled", "guild_verification_lowered"]) {
    assert.equal(audit.includes(action), true);
  }
  assert.match(audit, /recentExecutor/);
  const index = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(index, /forwardToVigie\(guild, embed, meta\)/);
  assert.match(index, /action: "owner_shield_blocked"/);
  assert.match(index, /action: "blr_blocked"/);
  const messages = readFileSync(new URL("./routers/message-router.js", import.meta.url), "utf8");
  const interactions = readFileSync(new URL("./routers/interaction-router.js", import.meta.url), "utf8");
  assert.match(messages, /action: "hierarchy_refused"/);
  assert.match(interactions, /action: "hierarchy_refused"/);
  const logs = readFileSync(new URL("./logs.js", import.meta.url), "utf8");
  assert.match(logs, /sourceProfile/);
});
