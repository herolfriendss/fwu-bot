import test from "node:test";
import assert from "node:assert/strict";
import { interactionActorProof, messageActorProof } from "./actor-proof.js";

test("an interaction proof requires an acknowledged interaction", () => {
  const base = { id: "1", token: "t", applicationId: "2" };
  assert.equal(interactionActorProof(base), null);
  assert.deepEqual(interactionActorProof({ ...base, deferred: true }), { kind: "interaction", applicationId: "2", interactionId: "1", token: "t" });
  assert.equal(interactionActorProof(null), null);
});

test("a message proof points at the prefix command message", () => {
  assert.deepEqual(messageActorProof({ id: "3", channelId: "4" }), { kind: "message", channelId: "4", messageId: "3" });
  assert.equal(messageActorProof({}), null);
});
