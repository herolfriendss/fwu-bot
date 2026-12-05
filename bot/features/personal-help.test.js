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
