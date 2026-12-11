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
