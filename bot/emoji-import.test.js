import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { emojiSlots, isAnimatedFile, isMemeEmoji, listEmojiFiles, planEmojiImport, planNeonReplacement, EMOJI_MAX_BYTES } from "./scripts/import-emojis.mjs";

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
  assert.equal(files.length, 385);
  const { plan } = planEmojiImport(files, [], 3);
  assert.deepEqual(plan.filter((e) => e.action !== "create"), []);
  assert.ok(!files.some((f) => /fwu/i.test(f.name)));
});

const anim = (name, id = name) => ({ id, name, animated: true });

test("pack néon : 86 GIF animés, noms valides, aucun « fwu »", () => {
  const files = listEmojiFiles(fileURLToPath(new URL("../public/emojis-neon/", import.meta.url)));
  assert.equal(files.length, 86);
  assert.ok(files.every((f) => isAnimatedFile(f.file) && f.name.startsWith("neon_")));
  assert.ok(!files.some((f) => /fwu/i.test(f.name)));
  assert.equal(files[0].pack, "1-moderation");
  const { plan } = planNeonReplacement([], files, 3);
  assert.deepEqual(plan.filter((e) => e.action !== "create"), []);
});

test("tri néon : garde mèmes, thème, néon et demandés ; supprime le reste ; fixes intacts", () => {
  const existing = [
    anim("catjam"), anim("pepe_smoke"), anim("verify"), anim("neon_ban"), anim("gun"), anim("trippy"),
    anim("plink"), anim("black_heart"), { id: "s", name: "owner", animated: false }, anim("weed"),
  ];
  const files = [file("neon_ban", "gif"), file("neon_kick", "gif")];
  const { keep, remove, plan } = planNeonReplacement(existing, files, 0, {
    keep: new Set(["trippy"]), remove: new Set(["plink"]),
  });
  assert.deepEqual(keep.map((k) => [k.emoji.name, k.reason]), [
    ["catjam", "thème des bots"], ["pepe_smoke", "mème"], ["verify", "thème des bots"], ["neon_ban", "néon déjà présent"], ["trippy", "demandé"],
  ]);
  assert.deepEqual(remove.map((e) => e.name), ["gun", "plink", "black_heart", "weed"]);
  assert.deepEqual(plan.map((e) => e.action), ["exists", "create"]);
  assert.equal(isMemeEmoji("Kitty_Hug"), true);
  assert.equal(isMemeEmoji("jigglin_x", new Set()), true);
  assert.equal(isMemeEmoji("chrome_star", new Set(["chrome_star"])), true);
});

test("tri néon : les places animées libérées par les suppressions servent au pack, dans l'ordre", () => {
  const existing = [...Array.from({ length: 48 }, (_, i) => anim(`cat${i}`)), anim("gun"), anim("uzi")];
  const files = [file("neon_a", "gif"), file("neon_b", "gif"), file("neon_c", "gif")];
  const { remove, plan } = planNeonReplacement(existing, files, 0);
  assert.equal(remove.length, 2);
  assert.deepEqual(plan.map((e) => e.action), ["create", "create", "full"]);
});
