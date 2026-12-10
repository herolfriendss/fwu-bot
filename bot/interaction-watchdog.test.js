import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { armSlowCommandWatchdog } from "./interaction-watchdog.js";
import { runtimeSource } from "./runtime-source.js";

function fake() {
  const calls = [];
  const i = {
    deferred: false, replied: false,
    isChatInputCommand: () => true,
    reply: async (p) => { i.replied = true; calls.push(["reply", p]); },
    deferReply: async (p) => { i.deferred = true; calls.push(["defer", p]); },
    editReply: async (p) => { calls.push(["edit", p]); },
  };
  return { i, calls };
}

test("a fast handler is untouched", async () => {
  const { i, calls } = fake();
  let fire;
  armSlowCommandWatchdog(i, { setTimer: (fn) => { fire = fn; return 1; }, clearTimer: () => { fire = null; } });
  await i.reply({ content: "ok", ephemeral: false });
  assert.deepEqual(calls, [["reply", { content: "ok", ephemeral: false }]]);
  assert.equal(fire, null);
});

test("a slow handler is acknowledged in time, then its reply becomes an edit", async () => {
  const { i, calls } = fake();
  let fire;
  armSlowCommandWatchdog(i, { setTimer: (fn) => { fire = fn; return 1; }, clearTimer: () => {} });
  fire();
  await i.reply({ content: "fini", ephemeral: true });
  assert.deepEqual(calls, [["defer", { ephemeral: true }], ["edit", { content: "fini" }]]);
});

test("a handler that defers itself after the watchdog does not defer twice", async () => {
  const { i, calls } = fake();
  let fire;
  armSlowCommandWatchdog(i, { setTimer: (fn) => { fire = fn; return 1; }, clearTimer: () => {} });
  fire();
  await i.deferReply({ ephemeral: true });
  await i.editReply({ content: "x" });
  assert.deepEqual(calls.map((c) => c[0]), ["defer", "edit"]);
});

test("the watchdog is armed for every interaction before the reply rewriter", () => {
  const source = runtimeSource();
  assert.match(source, /const watchdog = armSlowCommandWatchdog\(interaction\);\n  (?:ctx\.)?slashifyInteractionReplies\(interaction\);/);
  assert.match(source, /\}\)\.finally\(\(\) => watchdog\.settle\(\)\);\n\}\);/, "the dispatcher settles the watchdog once it is done");
});

// --- Cycle de vie (05/12 : « réfléchit… » infini dans le serveur de logs) ---

function timers() {
  const pending = [];
  return {
    pending,
    setTimer: (fn, ms) => { const t = { fn, ms, cleared: false }; pending.push(t); return t; },
    clearTimer: (t) => { if (t) t.cleared = true; },
    fire: async (index = 0) => { const t = pending[index]; if (t && !t.cleared) await t.fn(); },
  };
}

test("régression : une sortie anticipée du dispatcher ne provoque plus de deferReply tardif", async () => {
  const { i, calls } = fake();
  const t = timers();
  const watchdog = armSlowCommandWatchdog(i, t);
  watchdog.settle(); // le dispatcher a fini sans répondre (ancien `return` silencieux)
  await t.fire(0);   // le délai du watchdog expire ensuite
  assert.equal(calls.some((c) => c[0] === "defer"), false, "jamais d'accusé « réfléchit… » après la fin du traitement");
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "reply");
  assert.equal(calls[0][1].ephemeral, true);
});

test("scénario D : un refus explicite désarme le watchdog, aucun minuteur ne reste actif", async () => {
  const { i, calls } = fake();
  const t = timers();
  const watchdog = armSlowCommandWatchdog(i, t);
  await i.reply({ content: "⛔ refus", ephemeral: true });
  watchdog.settle();
  assert.equal(t.pending[0].cleared, true);
  await t.fire(0);
  assert.deepEqual(calls.map((c) => c[0]), ["reply"]);
});

test("scénario E : une commande longue reçoit un seul accusé, puis sa réponse finale remplace le chargement", async () => {
  const { i, calls } = fake();
  const t = timers();
  const watchdog = armSlowCommandWatchdog(i, t);
  await t.fire(0);                      // délai dépassé pendant le traitement
  await i.deferReply({ ephemeral: true }); // le handler tente aussi un accusé
  await i.reply({ content: "terminé", ephemeral: true });
  watchdog.settle();
  assert.deepEqual(calls.map((c) => c[0]), ["defer", "edit"]);
  assert.deepEqual(calls[1][1], { content: "terminé" });
  assert.equal(t.pending.length, 1, "réponse finale déjà là : aucun remplacement programmé");
});

test("commande longue terminée sans réponse : le chargement est remplacé après le délai de grâce", async () => {
  const { i, calls } = fake();
  const t = timers();
  const watchdog = armSlowCommandWatchdog(i, t);
  await t.fire(0);
  watchdog.settle();
  assert.equal(t.pending.length, 2);
  await t.fire(1);
  assert.deepEqual(calls.map((c) => c[0]), ["defer", "edit"]);
  assert.match(calls[1][1].content, /n'a pas pu être traitée/);
});

test("une suite (followUp) après l'accusé compte comme réponse finale", async () => {
  const { i, calls } = fake();
  i.followUp = async (p) => { calls.push(["followUp", p]); };
  const t = timers();
  const watchdog = armSlowCommandWatchdog(i, t);
  await t.fire(0);
  await i.followUp({ content: "suite" });
  watchdog.settle();
  assert.equal(t.pending.length, 1);
});

test("scénario F : une modale ouverte à temps n'est jamais remplacée", async () => {
  const { i, calls } = fake();
  i.showModal = async () => { calls.push(["modal"]); };
  const t = timers();
  const watchdog = armSlowCommandWatchdog(i, t);
  await i.showModal({});
  watchdog.settle();
  await t.fire(0);
  assert.deepEqual(calls.map((c) => c[0]), ["modal"]);
});

test("boutons et menus : aucun watchdog (comportement inchangé), settle sans effet", () => {
  const watchdog = armSlowCommandWatchdog({ isChatInputCommand: () => false });
  assert.equal(typeof watchdog.settle, "function");
  watchdog.settle();
  watchdog();
});
