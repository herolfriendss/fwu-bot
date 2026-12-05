import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { emojiSlots, isAnimatedFile, listEmojiFiles, planEmojiImport, EMOJI_MAX_BYTES } from "./scripts/import-emojis.mjs";

const file = (name, ext = "png", bytes = 1000, pack = "p") => ({ pack, name, file: `${name}.${ext}`, bytes });

test("emplacements selon le niveau de boost", () => {
  assert.deepEqual([0, 1, 2, 3, 9, undefined].map(emojiSlots), [50, 100, 150, 250, 250, 50]);
  assert.equal(isAnimatedFile("a.GIF"), true);
  assert.equal(isAnimatedFile("a.png"), false);
});

test("plan : ignore les noms existants, trop lourds, invalides, et respecte les places", () => {
  const existing = [{ name: "deja", animated: false }, ...Array.from({ length: 50 }, (_, i) => ({ name: `anim${i}`, animated: true }))];
  const { plan } = planEmojiImport([
    file("deja"), file("nouveau"), file("nouveau"), file("lourd", "png", EMOJI_MAX_BYTES + 1), file("x"), file("fleche", "gif"),
  ], existing, 0);
  assert.deepEqual(plan.map((e) => e.action), ["exists", "create", "exists", "too_large", "invalid_name", "full"]);
});

test("plan : s'arrête quand les places statiques sont pleines", () => {
  const existing = Array.from({ length: 49 }, (_, i) => ({ name: `s${i}`, animated: false }));
  const { plan } = planEmojiImport([file("aa"), file("bb"), file("cc", "gif")], existing, 0);
  assert.deepEqual(plan.map((e) => e.action), ["create", "full", "create"]);
});

test("les emojis livrés ont des noms et des tailles acceptés par Discord", () => {
  const files = listEmojiFiles(fileURLToPath(new URL("../public/emojis/", import.meta.url)));
  assert.equal(files.length, 118);
  const { plan } = planEmojiImport(files, [], 3);
  assert.deepEqual(plan.filter((e) => e.action !== "create"), []);
  assert.ok(!files.some((f) => /fwu/i.test(f.name)));
});
