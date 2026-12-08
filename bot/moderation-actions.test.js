import test from "node:test";
import assert from "node:assert/strict";
import { PermissionFlagsBits as P } from "discord.js";

test("seuls l'OWNER configuré et le propriétaire du serveur contournent la hiérarchie, pas le palier 0 seul", async () => {
  const { assertCanTarget, ModerationRefusal } = await import("./moderation-actions.js");
  const ownerId = "100000000000000001";
  const guild = {
    id: "200000000000000001",
    ownerId: "100000000000000009",
    members: { me: { roles: { highest: { position: 30 } } } },
  };
  const targetMember = {
    id: "300000000000000001",
    guild,
    roles: { highest: { position: 20 } },
    bannable: true,
  };
  const target = {
    guild, actorTier: 0, targetId: targetMember.id, targetMember, command: "ban",
    pndOwnerId: ownerId,
  };
  await assert.rejects(
    assertCanTarget({ ...target, actor: { id: "400000000000000001", roles: { highest: { position: 10 } } } }),
    (error) => error instanceof ModerationRefusal && /rôle le plus élevé est inférieur/.test(error.message),
  );
  await assert.doesNotReject(
    assertCanTarget({ ...target, actor: { id: ownerId, roles: { highest: { position: 10 } } } }),
  );
});

test("le ban exige la permission Discord actuelle de bannir (ou Administrateur)", async () => {
  const { hasDiscordPermission } = await import("./moderation-actions.js");
  assert.equal(hasDiscordPermission({ permissions: { has: (bit) => bit === P.BanMembers } }, P.BanMembers), true);
  assert.equal(hasDiscordPermission({ permissions: { has: (bit) => bit === P.Administrator } }, P.BanMembers), true);
  assert.equal(hasDiscordPermission({ permissions: { has: () => false } }, P.BanMembers), false);
});

test("la confirmation d'un aperçu de ban refuse si la permission a été retirée", async () => {
  const { createBanPreview, handleModerationInteraction } = await import("./moderation.js");
  const actorId = "100000000000000001";
  let banned = false;
  const actor = { id: actorId, permissions: { has: () => false } };
  const guild = {
    id: "200000000000000001",
    members: {
      fetch: async () => actor,
      ban: async () => { banned = true; },
    },
  };
  const token = createBanPreview({
    guildId: guild.id, actorId, targetId: "300000000000000001",
    targetTag: "membre#0001", reason: "spam", proof: "preuve",
    bot: "guard", settings: {},
  });
  let response = null;
  const interaction = {
    isButton: () => true,
    customId: `moderation:ban-preview-confirm:${token}`,
    user: { id: actorId },
    guildId: guild.id,
    guild,
    deferred: false,
    deferUpdate: async () => { interaction.deferred = true; },
    editReply: async (payload) => { response = payload; },
    update: async (payload) => { response = payload; },
  };

  assert.equal(await handleModerationInteraction(interaction), true);
  assert.match(response.content, /Bannir des membres/);
  assert.equal(banned, false);
});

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
