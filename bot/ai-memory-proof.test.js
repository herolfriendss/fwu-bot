// Décision 146 : chaque effacement de mémoire IA envoie au site une preuve d'acteur
// (interaction /ia ou message =ia), obligatoire quand ce bot relaie SUCK ME.
import assert from "node:assert/strict";
import test from "node:test";
import { runtimeSource } from "./runtime-source.js";

test("every AI memory deletion carries an actor proof the site can verify", () => {
  const source = runtimeSource();
  const calls = [...source.matchAll(/await clearAiMemory\(([^;]*)\);/g)].map((match) => match[1]);
  assert.equal(calls.length, 4, "two /ia paths and two =ia paths");
  for (const args of calls) assert.match(args, /, (interactionActorProof\(interaction\)|messageActorProof\(msg\))$/, args);
  assert.match(source, /async function clearAiMemory\(guildId, userId, actorProof = null\)/);
  assert.match(source, /action: "ai-memory-clear", guildId, userId, actorId: userId, \.\.\.\(actorProof \? \{ actorProof \} : \{\}\)/);
});
