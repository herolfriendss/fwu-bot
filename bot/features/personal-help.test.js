import assert from "node:assert/strict";
import test from "node:test";
import { invocationOf, parsePersonalHelpButton, personalHelpPages, personalHelpPayload } from "./personal-help.js";

const identity = { name: "Alice", avatarUrl: "https://cdn.discordapp.com/a.png", roleText: "<@&1>", accessText: "⭐ SYS+", tierText: "Palier : **10 %**", quotaText: "• `ban` : ✅ 1 restant" };

test("forme à taper : / si enregistrée, sinon préfixe, sinon nom pour /menu", () => {
  assert.equal(invocationOf("dog", { registered: true, prefix: "=" }), "/dog");
  assert.equal(invocationOf("menotte", { registered: false, prefix: "=" }), "=menotte");
  assert.equal(invocationOf("quota", { registered: false, prefix: null }), "quota");
});

test("fiche : rôle, accès et quotas en tête, puis bot · catégorie avec ses commandes", () => {
  const pages = personalHelpPages(identity, [
    { label: "SUCK ME", emoji: "✨", categories: [{ label: "DOG et MENOTTE", emoji: "🐕", commands: ["/dog", "=menotte"] }, { label: "Vide", commands: [] }] },
    { label: "GUARD", emoji: "🚨", categories: [{ label: "Sanctions", emoji: "🔨", commands: ["/bl", "/unbl"] }] },
  ]);
  assert.equal(pages.length, 1);
  const names = pages[0].fields.map((field) => field.name);
  assert.deepEqual(names.slice(0, 3), ["🎭 Rôle", "🔑 Accès", "🎚️ Quotas"]);
  assert.ok(names.includes("✨ SUCK ME · 🐕 DOG et MENOTTE"));
  assert.ok(!names.some((name) => name.includes("Vide")), "catégorie vide masquée");
  assert.equal(pages[0].author.name, "Alice");
  assert.match(pages[0].fields.find((f) => f.name.includes("DOG")).value, /`\/dog` `=menotte`/);
});

test("beaucoup de commandes : pages sous les limites Discord, boutons liés au membre", () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ label: `Catégorie ${i}`, commands: Array.from({ length: 30 }, (_, j) => `=commande-${i}-${j}`) }));
  const pages = personalHelpPages(identity, [{ label: "BOT", categories: many }]);
  assert.ok(pages.length > 1);
  for (const page of pages) {
    assert.ok(page.fields.length <= 25);
    const size = (page.title?.length ?? 0) + (page.description?.length ?? 0) + page.fields.reduce((sum, field) => sum + field.name.length + field.value.length, 0) + page.footer.text.length + page.author.name.length;
    assert.ok(size <= 6000, `page trop longue : ${size}`);
    for (const field of page.fields) assert.ok(field.value.length <= 1024);
  }
  const payload = personalHelpPayload(pages, 1, "100000000000000001");
  const ids = payload.components[0].components.map((button) => button.data.custom_id);
  assert.deepEqual(ids, ["phelp:100000000000000001:0", "phelp:100000000000000001:2"]);
  assert.deepEqual(parsePersonalHelpButton(ids[1]), { userId: "100000000000000001", page: 2 });
  assert.equal(parsePersonalHelpButton("aide:guard:0"), null);
});

test("aucune commande réservée : message clair", () => {
  const pages = personalHelpPages(identity, []);
  assert.match(pages[0].fields.at(-1).value, /\/menu/);
});

// ---- /aide commande:<nom> ----
import { commandDetailEmbed, familyDetailEmbed, resolveHelpCommand } from "./personal-help.js";
import { COMMAND_FAMILIES } from "../command-families.js";

const DEFS = new Map([
  ["roleadd", { name: "roleadd", description: "Donne un rôle décoratif", usage: "/role add membre rôle", category: "SYS+", options: [{ type: 6, name: "membre", description: "Membre", required: true }, { type: 8, name: "role", description: "Rôle", required: true }] }],
  ["roletemp", { name: "roletemp", description: "Rôles temporaires", usage: "/role temp add", category: "SYS+", options: [{ type: 1, name: "donner", description: "Donne un rôle temporaire", options: [{ type: 6, name: "membre", description: "Membre", required: true }] }, { type: 1, name: "liste", description: "Liste" }] }],
  ["ping", { name: "ping", description: "Latence", usage: "/ping", category: "Général" }],
]);

test("/aide commande : chemins de famille, nom historique et préfixes résolus", () => {
  assert.deepEqual(resolveHelpCommand("/role add", DEFS, COMMAND_FAMILIES), { name: "roleadd", legacySub: null, path: "/role add" });
  assert.deepEqual(resolveHelpCommand("roleadd", DEFS, COMMAND_FAMILIES), { name: "roleadd", legacySub: null, path: "/role add" });
  assert.deepEqual(resolveHelpCommand("role temp add", DEFS, COMMAND_FAMILIES), { name: "roletemp", legacySub: "donner", path: "/role temp add" });
  assert.equal(resolveHelpCommand("role", DEFS, COMMAND_FAMILIES).family.root, "role");
  assert.deepEqual(resolveHelpCommand("=ping", DEFS, COMMAND_FAMILIES), { name: "ping", legacySub: null, path: "/ping" });
  assert.equal(resolveHelpCommand("inconnue", DEFS, COMMAND_FAMILIES), null);
  assert.equal(resolveHelpCommand("   ", DEFS, COMMAND_FAMILIES), null);
});

test("/aide commande : fiche avec accès, options, sous-commande et exemple, bornée", () => {
  const card = commandDetailEmbed(DEFS.get("roleadd"), { path: "/role add", permissionText: "Permission Discord requise" });
  assert.equal(card.title, "📘 /role add");
  assert.match(card.fields[0].value, /SYS\+[\s\S]*Permission Discord requise[\s\S]*revérifiés/);
  assert.match(card.fields[1].value, /`membre` \(obligatoire\) · membre/);
  assert.equal(card.fields.at(-1).value, "`/role add membre rôle`");
  const temp = commandDetailEmbed(DEFS.get("roletemp"), { path: "/role temp add", legacySub: "donner" });
  assert.equal(temp.description, "Donne un rôle temporaire");
  assert.equal(temp.fields.at(-1).value, "`/role temp add membre`");
  const many = commandDetailEmbed({ name: "x", description: "d".repeat(5000), category: "G", options: Array.from({ length: 40 }, (_, i) => ({ type: 1, name: `s${i}`, description: "z".repeat(60) })) }, { path: "/x" });
  assert.ok(many.description.length <= 2000 && many.fields.every((f) => f.value.length <= 1024));
});

test("/aide commande : une famille ne montre que les sous-commandes visibles", () => {
  const family = COMMAND_FAMILIES.find((f) => f.root === "role");
  const card = familyDetailEmbed(family, family.members.filter((m) => m.legacy === "roleadd"));
  assert.equal(card.fields[0].value, "`/role add`");
  assert.equal(familyDetailEmbed(family, []).fields[0].value, "Aucune pour toi.");
});
