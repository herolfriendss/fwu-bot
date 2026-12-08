import test from "node:test";
import assert from "node:assert/strict";

test("ban proof: capture, link in proof or in reason; nothing otherwise", async () => {
  const { banProof } = await import("./moderation.js");
  assert.equal(banProof({ attachment: { url: "https://cdn.discordapp.com/x.png" } }), "https://cdn.discordapp.com/x.png");
  assert.equal(banProof({ proof: "voir https://discord.com/channels/1/2/3" }), "https://discord.com/channels/1/2/3");
  assert.equal(banProof({ reason: "spam https://discord.com/channels/1/2/3" }), "https://discord.com/channels/1/2/3");
  assert.equal(banProof({ proof: "insultes répétées en vocal ce soir" }), "insultes répétées en vocal ce soir");
  assert.equal(banProof({ proof: "court", reason: "spam" }), null);
});

test("ban preview: aperçu privé, auteur lié et confirmation à usage unique", async () => {
  const { buildBanPreviewPayload, createBanPreview, takeBanPreview, banPreviewButtons } = await import("./moderation.js");
  const guild = { id: "200000000000000001", name: "Test" };
  const actor = { id: "100000000000000001" };
  const payload = buildBanPreviewPayload({
    guild, actor, targetId: "300000000000000001", targetTag: "membre#0001",
    reason: "spam répété", proof: "https://discord.com/channels/1/2/3",
  });
  assert.match(payload.embeds[0].data.title, /Aperçu/);
  assert.match(payload.embeds[0].data.fields.map((field) => field.value).join("\n"), /spam répété/);
  const longProofPayload = buildBanPreviewPayload({
    guild, actor, targetId: "300000000000000001", targetTag: "membre#0001",
    reason: "spam répété", proof: `https://${"a".repeat(1_100)}.example`,
  });
  const proofField = longProofPayload.embeds[0].data.fields.find((field) => field.name === "Preuve");
  assert.equal(proofField.value.length, 1_024, "les URL longues ne font pas échouer l'embed de confirmation");

  const token = createBanPreview({
    guildId: guild.id, actorId: actor.id, targetId: "300000000000000001",
    targetTag: "membre#0001", reason: "spam répété",
    proof: "https://discord.com/channels/1/2/3", bot: "guard", settings: {},
  });
  assert.equal(takeBanPreview(token, { actorId: "other", guildId: guild.id }), null);
  const preview = takeBanPreview(token, { actorId: actor.id, guildId: guild.id });
  assert.equal(preview?.targetId, "300000000000000001");
  assert.equal(takeBanPreview(token, { actorId: actor.id, guildId: guild.id }), null);
  assert.equal(banPreviewButtons(token).length, 1);
});

test("ban preview: expiration, annulation et mauvais serveur", async () => {
  const { createBanPreview, takeBanPreview } = await import("./moderation.js");
  const realNow = Date.now;
  try {
    let now = 1_700_000_000_000;
    Date.now = () => now;
    const token = createBanPreview({
      guildId: "guild-a", actorId: "owner-a", targetId: "target-a",
      targetTag: "test", reason: "preuve", proof: "https://discord.com/channels/1/2/3", bot: "guard", settings: {},
    });
    assert.equal(takeBanPreview(token, { actorId: "owner-a", guildId: "guild-b" }), null);
    assert.equal(takeBanPreview(token, { actorId: "owner-a", guildId: "guild-a" })?.targetId, "target-a");

    const expiring = createBanPreview({
      guildId: "guild-a", actorId: "owner-a", targetId: "target-b",
      targetTag: "test", reason: "preuve", proof: "https://discord.com/channels/1/2/3", bot: "guard", settings: {},
    });
    now += 5 * 60_001;
    assert.equal(takeBanPreview(expiring, { actorId: "owner-a", guildId: "guild-a" }), null);
  } finally {
    Date.now = realNow;
  }
});

test("an appeal cannot be reviewed by the moderator who issued the sanction", async () => {
  const { createSanctionAppeal, recordModerationCase, reviewModerationAppeal } = await import("./moderation.js");
  const recorded = recordModerationCase({ guildId: "ga", userId: "u", moderatorId: "mod", action: "ban", reason: "x" });
  const caseId = Number(recorded?.id ?? recorded?.caseId ?? recorded);
  const appealId = createSanctionAppeal("ga", "u", caseId, "Je conteste, c'était une erreur.");
  assert.throws(() => reviewModerationAppeal("ga", "mod", appealId, "accepted"), /autre membre du staff/);
  assert.equal(reviewModerationAppeal("ga", "other", appealId, "rejected").status, "rejected");
});
