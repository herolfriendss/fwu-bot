import test from "node:test";
import assert from "node:assert/strict";
import { emojiMarkup, pickThemeEmojis, themeEmojisFor } from "./emoji-theme.js";
import { shapeReply } from "./reply-layer.js";

const e = (name, id, animated = true, extra = {}) => ({ name, id, animated, available: true, roles: { cache: new Map() }, ...extra });

test("markup animé ou fixe, rien pour un nom invalide", () => {
  assert.equal(emojiMarkup(e("verify", "1")), "<a:verify:1>");
  assert.equal(emojiMarkup(e("minecraft_deny", "2", false)), "<:minecraft_deny:2>");
  assert.equal(emojiMarkup(e("x y", "3")), null);
});

test("choix par type, ton propre au bot, emojis réservés ou indisponibles ignorés", () => {
  const list = [
    e("verify", "10"), e("hyper_popper", "11"), e("minecraft_deny", "12", false),
    e("animated_arrow_white", "13", true, { available: false }),
    e("animated_arrow_yellow", "14", true, { roles: { cache: new Map([["r", {}]]) } }),
  ];
  assert.deepEqual(pickThemeEmojis(list, "fwu"), { success: "<a:verify:10>", refusal: "<:minecraft_deny:12>" });
  assert.equal(pickThemeEmojis(list, "event").success, "<a:hyper_popper:11>");
  assert.deepEqual(pickThemeEmojis([], "fwu"), {});
  assert.deepEqual(themeEmojisFor(null), {});
});

test("la réponse mise en forme commence par l'emoji du serveur, sinon reste inchangée", () => {
  const withEmoji = shapeReply("✅ Rôle ajouté.", { bot: "fwu", emojis: { success: "<a:verify:10>" } });
  assert.match(withEmoji.payload.embeds[0].description, /^<a:verify:10> Rôle ajouté\./);
  const without = shapeReply("✅ Rôle ajouté.", { bot: "fwu" });
  assert.match(without.payload.embeds[0].description, /^Rôle ajouté\./);
});
