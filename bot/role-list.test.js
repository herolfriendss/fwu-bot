import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { formatRoleList } = await import("./role-commands.js");

test("/role list (décision 173) : rôles d'un membre triés, sans @everyone, bornés", () => {
  const member = { guildId: "g", displayName: "Alice", roles: [{ id: "g", position: 0 }, { id: "low", position: 1 }, { id: "high", position: 9 }] };
  assert.equal(formatRoleList({ member }), "**Rôles de Alice** (2) : <@&high> <@&low>");
  assert.match(formatRoleList({ member: { guildId: "g", displayName: "Bob", roles: [{ id: "g", position: 0 }] } }), /aucun rôle/);
  const many = { guildId: "g", displayName: "C", roles: Array.from({ length: 45 }, (_, i) => ({ id: `r${i}`, position: i })) };
  assert.match(formatRoleList({ member: many }), /\(45\).*… et 5 autre\(s\)\.$/);
});

test("/role list : membres d'un rôle annoncés comme connus du bot (cache), jamais présentés comme complets", () => {
  assert.match(formatRoleList({ role: { id: "r", members: [] } }), /Aucun membre connu du bot/);
  const text = formatRoleList({ role: { id: "r", members: [{ displayName: "A" }, { displayName: "B" }] } });
  assert.equal(text, "**Membres avec <@&r>** (2, connus du bot) : A, B");
  assert.equal(formatRoleList({}), "Choisis un membre ou un rôle.");
});

test("/role list : accès OWNER ou gestion des rôles, vérifié à chaque appel avec un membre frais", () => {
  const src = readFileSync(new URL("./role-commands.js", import.meta.url), "utf8");
  const block = src.slice(src.indexOf('interaction.commandName === "rolelist"'), src.indexOf('interaction.commandName === "rolelist"') + 900);
  assert.match(block, /force: true/);
  assert.match(block, /isPndOwner\(interaction\.user\.id\) \|\| canManageRoles\(actor, settings\)/);
  assert.match(block, /ephemeral: true/);
});

test("/role history (décision 175) : seulement la cible, ajouts et retraits, échantillon annoncé comme borné", async () => {
  const { formatRoleHistory } = await import("./role-commands.js");
  const entries = [
    { targetId: "t", executorId: "a", createdTimestamp: 2_000_000, reason: "promo", changes: [{ key: "$add", new: [{ id: "r1" }] }] },
    { targetId: "other", executorId: "a", createdTimestamp: 1_500_000, changes: [{ key: "$add", new: [{ id: "rX" }] }] },
    { targetId: "t", executorId: null, createdTimestamp: 1_000_000, changes: [{ key: "$remove", new: [{ id: "r2" }, { id: "r3" }] }, { key: "nick", new: "x" }] },
  ];
  const text = formatRoleHistory(entries, { targetId: "t", targetName: "Alice", scanned: 100 });
  assert.match(text, /^\*\*Historique des rôles de Alice\*\* \(2, parmi les 100 dernières modifications de rôles du serveur \(journal d'audit Discord, 45 jours au plus\)\)/);
  assert.match(text, /<t:2000:f> ➕ <@&r1> par <@a> — promo/);
  assert.match(text, /<t:1000:f> ➖ <@&r2> <@&r3> par inconnu/);
  assert.doesNotMatch(text, /rX/);
  assert.match(formatRoleHistory([], { targetId: "t", targetName: "Bob" }), /^Aucun changement de rôle trouvé pour \*\*Bob\*\* parmi les 100/);
});

test("/role history : même contrôle d'accès que /role list, réponse privée, permission d'audit expliquée", () => {
  const src = readFileSync(new URL("./role-commands.js", import.meta.url), "utf8");
  const start = src.indexOf('interaction.commandName === "rolehistory"');
  const block = src.slice(start, start + 1600);
  assert.match(block, /force: true/);
  assert.match(block, /isPndOwner\(interaction\.user\.id\) \|\| canManageRoles\(actor, settings\)/);
  assert.match(block, /deferReply\(\{ ephemeral: true \}\)/);
  assert.match(block, /Voir les logs du serveur/);
});
