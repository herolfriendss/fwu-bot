import test from "node:test";
import assert from "node:assert/strict";
import { containsSecretInput, handleHelpAssistantInteraction, hasUnknownCommandReference, redactPrivateText } from "./help-assistant.js";

function interaction({ guildId = "123456789012345678", userId = "222222222222222222", command = "ia", sub = "question", question = "Comment utiliser le guide ?" } = {}) {
  const calls = { replies: [], edits: [], deferred: [] };
  return {
    calls,
    guildId,
    user: { id: userId },
    commandName: command,
    isChatInputCommand: () => true,
    options: {
      getSubcommand: () => sub,
      getString: () => question,
    },
    deferReply: async (options) => calls.deferred.push(options),
    editReply: async (payload) => calls.edits.push(payload),
    reply: async (payload) => calls.replies.push(payload),
  };
}

test("assistant ignores other commands and /ia subcommands", async () => {
  assert.equal(await handleHelpAssistantInteraction(interaction({ command: "quota" }), {}), false);
  assert.equal(await handleHelpAssistantInteraction(interaction({ sub: "memoire" }), {}), false);
});

test("assistant sends only question, public catalogue and guild knowledge; no user history", async () => {
  const current = interaction();
  let request;
  const handled = await handleHelpAssistantInteraction(current, {
    apiUrl: "https://example.invalid/api/public/bot-sync",
    secret: "server-secret",
    commands: [{ name: "guide", description: "Guide des permissions", usage: "/guide voir", bot: "suckme", prefix: "=" }],
    knowledge: [{ key: "guide", title: "Guide", content: "Consulte le panneau. token: abcdefghijklmnop user@example.com" }],
    fetchImpl: async (url, init) => {
      request = { url, init, body: JSON.parse(init.body) };
      return { ok: true, json: async () => ({ reply: "Utilise `/guide voir`." }) };
    },
  });
  assert.equal(handled, true);
  assert.deepEqual(current.calls.deferred, [{ ephemeral: true }]);
  assert.equal(current.calls.edits[0].content, "Utilise `/guide voir`.");
  assert.deepEqual(current.calls.edits[0].allowedMentions, { parse: [] });
  assert.equal(request.body.action, "ai-help-answer");
  assert.equal(request.body.prompt, "Comment utiliser le guide ?");
  assert.equal(request.body.guildId, current.guildId);
  assert.deepEqual(request.body.commands[0], { name: "guide", description: "Guide des permissions", usage: "/guide voir", bot: "suckme", prefix: "=" });
  assert.equal(request.body.userId, current.user.id, "the gateway needs the member ID for distributed per-member quotas");
  assert.equal("author" in request.body, false);
  assert.equal("history" in request.body, false);
  assert.equal(request.body.knowledge[0].content, "[contenu masqué : information sensible détectée]");
});

test("assistant enforces three questions per minute per member", async () => {
  const guildId = "333333333333333333";
  const userId = "444444444444444444";
  let requests = 0;
  const options = {
    apiUrl: "https://example.invalid/api/public/bot-sync",
    secret: "server-secret",
    commands: [{ name: "aide" }],
    knowledge: [],
    fetchImpl: async () => { requests += 1; return { ok: true, json: async () => ({ reply: "Réponse." }) }; },
  };
  for (let i = 0; i < 3; i += 1) {
    const current = interaction({ guildId, userId });
    assert.equal(await handleHelpAssistantInteraction(current, options), true);
    assert.equal(current.calls.edits[0].content, "Réponse.");
  }
  const limited = interaction({ guildId, userId });
  assert.equal(await handleHelpAssistantInteraction(limited, options), true);
  assert.equal(requests, 3);
  assert.match(limited.calls.replies[0].content, /3 questions par minute/);
});

test("command reference validator rejects invented roots, subcommands and prefixes", () => {
  const commands = [
    { name: "aide", prefix: "=", paths: ["aide"] },
    { name: "ia", prefix: "=", paths: ["ia", "ia question", "ia memoire"] },
    { name: "ban", prefix: "+", paths: ["ban"] },
  ];
  assert.equal(hasUnknownCommandReference("Utilise `/aide`, `=ia question` ou `+ban membre: @id`.", commands), false);
  assert.equal(hasUnknownCommandReference("Utilise `/ia question`.", commands), false, "slash subcommands remain valid even when the bot also has a prefix");
  assert.equal(hasUnknownCommandReference("Utilise `/commande-inventee`.", commands), true);
  assert.equal(hasUnknownCommandReference("Utilise `=ia admin`.", commands), true);
  assert.equal(hasUnknownCommandReference("Utilise `!ban`.", commands), true);
  assert.equal(hasUnknownCommandReference("Le quota passe de -5 à +10 points (2/3 des membres).", commands), false, "numbers are not command syntax");
});

test("assistant redacts identifiers and blocks secrets before contacting the model", async () => {
  assert.equal(containsSecretInput("token: abcdefghijklmnop"), true);
  assert.equal(containsSecretInput("question ordinaire sur les tickets"), false);
  const redacted = redactPrivateText("Contact user@example.com, mention <@123456789012345678>, IP 192.168.1.4, tel +33 6 12 34 56 78, erreur 2026-11-28 04:50.");
  assert.doesNotMatch(redacted, /user@example.com|123456789012345678|192\.168\.1\.4/);
  assert.match(redacted, /adresse e-mail masquée/);
  assert.match(redacted, /@membre/);
  assert.match(redacted, /2026-11-28 04:50/);
  assert.match(redactPrivateText("Événement prévu le 2026-11-28 04:50:30."), /2026-11-28 04:50:30/);
  assert.match(redacted, /numéro masqué/);

  const secretQuestion = interaction({ guildId: "555555555555555555", userId: "666666666666666666", question: "Voici mon token: abcdefghijklmnop" });
  let fetched = false;
  await handleHelpAssistantInteraction(secretQuestion, {
    apiUrl: "https://example.invalid/api/public/bot-sync",
    secret: "server-secret",
    fetchImpl: async () => { fetched = true; return { ok: true, json: async () => ({ reply: "no" }) }; },
  });
  assert.equal(fetched, false);
  assert.match(secretQuestion.calls.replies[0].content, /ne partage jamais de token/);
});
test("assistant caps long answers to Discord message length and disables mentions", async () => {
  const current = interaction({ guildId: "777777777777777777", userId: "888888888888888888" });
  const longReply = "Réponse ".repeat(300);
  await handleHelpAssistantInteraction(current, {
    apiUrl: "https://example.invalid/api/public/bot-sync",
    secret: "server-secret",
    commands: [{ name: "aide" }],
    knowledge: [],
    fetchImpl: async () => ({ ok: true, json: async () => ({ reply: longReply }) }),
  });
  assert.equal(current.calls.edits[0].content.length, 1900);
  assert.deepEqual(current.calls.edits[0].allowedMentions, { parse: [] });
});

test("a single guild cannot exhaust the shared AI budget", async () => {
  const guildId = "987654321098765432";
  const seen = [];
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ reply: "Utilise `/aide`." }) });
  const ask = (n) => {
    const replies = [];
    return {
      replies,
      guildId,
      user: { id: String(200000000000000000n + BigInt(n)) },
      commandName: "ia",
      isChatInputCommand: () => true,
      options: { getSubcommand: () => "question", getString: () => "Comment ouvrir un ticket ?" },
      reply: async (p) => { replies.push(p); },
      deferReply: async () => {},
      editReply: async (p) => { replies.push(p); },
    };
  };
  for (let n = 0; n < 25; n += 1) {
    const i = ask(n);
    await handleHelpAssistantInteraction(i, { apiUrl: "https://example.test/api", secret: "s", commands: [{ name: "aide", paths: ["aide"], prefix: "/" }], fetchImpl });
    seen.push(i.replies.at(-1)?.content ?? "");
  }
  const refused = seen.filter((c) => /beaucoup de questions sur ce serveur/.test(c)).length;
  assert.equal(refused, 5);
});

// --- Centre d'aide : bouton « Poser une question » (T6) ---
const { HELP_ASK_BUTTON_ID, HELP_ASK_MODAL_ID, handleHelpAskInteraction, helpAskModal } = await import("./help-assistant.js");

function askInteraction({ button = false, modal = false, question = "", guildId = "200000000000000001" } = {}) {
  const calls = [];
  return {
    calls, guildId, user: { id: "300000000000000001" },
    customId: button ? HELP_ASK_BUTTON_ID : HELP_ASK_MODAL_ID,
    isButton: () => button, isModalSubmit: () => modal,
    fields: { getTextInputValue: () => question },
    showModal: async (p) => calls.push(["modal", p]),
    reply: async (p) => calls.push(["reply", p]),
    deferReply: async (p) => calls.push(["defer", p]),
    editReply: async (p) => calls.push(["edit", p]),
  };
}

test("centre d'aide : le bouton ouvre une modale d'une seule question bornée à 1000 caractères", async () => {
  const i = askInteraction({ button: true });
  assert.equal(await handleHelpAskInteraction(i, {}), true);
  assert.equal(i.calls[0][0], "modal");
  assert.equal(i.calls[0][1].custom_id, HELP_ASK_MODAL_ID);
  assert.equal(helpAskModal().components[0].components[0].max_length, 1000);
});

test("centre d'aide : la modale passe par les mêmes protections que /ia question (secret refusé, rien envoyé)", async () => {
  let fetched = false;
  const i = askInteraction({ modal: true, question: "mon bot token: abcdefghijklmnopqrstuvwxyz" });
  await handleHelpAskInteraction(i, { apiUrl: "http://x", secret: "s", fetchImpl: async () => { fetched = true; } });
  assert.equal(fetched, false);
  assert.match(i.calls[0][1].content, /ne partage jamais/i);
  assert.equal(i.calls[0][1].ephemeral, true);
});

test("centre d'aide : réponse privée de l'assistant, commandes inventées refusées", async () => {
  const commands = [{ name: "ticket", paths: ["ticket", "ticket ouvrir"] }];
  const ok = askInteraction({ modal: true, question: "Comment ouvrir un ticket ?" });
  await handleHelpAskInteraction(ok, { apiUrl: "http://x", secret: "s", commands, fetchImpl: async () => ({ ok: true, json: async () => ({ reply: "Utilise /ticket ouvrir." }) }) });
  assert.deepEqual(ok.calls.map((c) => c[0]), ["defer", "edit"]);
  assert.equal(ok.calls[0][1].ephemeral, true);
  assert.match(ok.calls[1][1].content, /\/ticket ouvrir/);
  const bad = askInteraction({ modal: true, question: "Comment tricher ?" });
  await handleHelpAskInteraction(bad, { apiUrl: "http://x", secret: "s", commands, fetchImpl: async () => ({ ok: true, json: async () => ({ reply: "Tape /hack maintenant." }) }) });
  assert.match(bad.calls[1][1].content, /ne peux pas confirmer/);
});

test("centre d'aide : identifiants étrangers ignorés", async () => {
  assert.equal(await handleHelpAskInteraction({ customId: "aidepub:menu" }, {}), false);
});
