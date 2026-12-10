import test from "node:test";
import assert from "node:assert/strict";
import { PermissionFlagsBits as P } from "discord.js";
import { helpPublishRefusal } from "./help-publish-policy.js";

const perms = (...flags) => ({ has: (flag) => flags.includes(flag) });
const channel = { isTextBased: () => true, send() {}, permissionsFor() {} };
const base = {
  isFwu: true,
  guild: { id: "1", ownerId: "900" },
  userId: "500",
  configuredOwnerId: "700",
  memberPermissions: perms(P.ManageGuild),
  channel,
  botPermissions: perms(P.ViewChannel, P.SendMessages, P.EmbedLinks),
};

test("/aide-publier : bot principal seul, sur un serveur", () => {
  assert.match(helpPublishRefusal({ ...base, isFwu: false }), /bot principal/);
  assert.match(helpPublishRefusal({ ...base, guild: null }), /serveur/);
  assert.equal(helpPublishRefusal(base), null);
});

test("/aide-publier : OWNER configuré, propriétaire, Administrateur ou Gérer le serveur ; personne d'autre", () => {
  const nobody = { ...base, memberPermissions: perms() };
  assert.match(helpPublishRefusal(nobody), /OWNER technique/);
  assert.equal(helpPublishRefusal({ ...nobody, userId: "700" }), null, "OWNER configuré");
  assert.equal(helpPublishRefusal({ ...nobody, userId: "900" }), null, "propriétaire du serveur");
  assert.equal(helpPublishRefusal({ ...nobody, memberPermissions: perms(P.Administrator) }), null);
  assert.match(helpPublishRefusal({ ...nobody, configuredOwnerId: null, userId: "700" }), /OWNER technique/, "sans OWNER configuré, l'ID seul ne suffit pas");
  assert.match(helpPublishRefusal({ ...nobody, memberPermissions: null }), /OWNER technique/);
});

test("/aide-publier : salon textuel où le bot peut voir, écrire et intégrer des liens", () => {
  assert.match(helpPublishRefusal({ ...base, channel: { isTextBased: () => false } }), /salon textuel/);
  assert.match(helpPublishRefusal({ ...base, channel: null }), /salon textuel/);
  assert.match(helpPublishRefusal({ ...base, botPermissions: perms(P.ViewChannel, P.SendMessages) }), /Intégrer des liens/);
  assert.match(helpPublishRefusal({ ...base, botPermissions: null }), /Voir le salon/);
});
