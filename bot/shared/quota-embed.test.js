import test from "node:test";
import assert from "node:assert/strict";
import { quotaRefusalEmbed } from "./quotas.js";
import { ModerationRefusal, refusalPayload } from "../moderation-actions.js";

test("embed de quota atteint : action, quota, permission, récupération", () => {
  const embed = quotaRefusalEmbed({ reason: "quota", maxUses: 10, used: 10, windowSeconds: 3600, tier: 10, retryAfterSeconds: 1440 }, "tempmute");
  assert.equal(embed.title, "⏳ Limite d’utilisation atteinte");
  const fields = Object.fromEntries(embed.fields.map((f) => [f.name, f.value]));
  assert.equal(fields.Action, "Mute");
  assert.match(fields.Quota, /^10 \/ 10 par /);
  assert.match(fields["Récupération"], /24 min/);
  assert.ok(fields.Permission);
});

test("autres refus : même texte que le refus classique, sans émoji en tête", () => {
  const embed = quotaRefusalEmbed({ reason: "unavailable" }, "ban");
  assert.match(embed.description, /^La base centrale/);
});

test("refusalPayload : embed s'il existe, sinon texte", () => {
  assert.deepEqual(refusalPayload(new ModerationRefusal("x", { title: "t" }), "❌ x"), { content: "", embeds: [{ title: "t" }] });
  assert.deepEqual(refusalPayload(new Error("y"), "❌ y"), { content: "❌ y", embeds: [] });
});
