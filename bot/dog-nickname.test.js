import { test } from "node:test";
import assert from "node:assert/strict";
import { dogNickname, leashBaseName, LEASH_ROLE_COLOR } from "./dog-commands.js";

test("le pseudo garde le nom actuel et ajoute (🦮 de Maître) à côté", () => {
  assert.equal(dogNickname("Ryan", "Pet"), "Pet (🦮 de Ryan)");
  assert.equal(dogNickname("Ryan", ""), "(🦮 de Ryan)");
});

test("une laisse déjà présente dans le nom n'est jamais doublée", () => {
  assert.equal(leashBaseName("Pet (🦮 de Ancien)"), "Pet");
  assert.equal(leashBaseName("Pet (🐶 de Ancien)"), "Pet");
  assert.equal(dogNickname("Ryan", "Pet (🦮 de Ancien)"), "Pet (🦮 de Ryan)");
});

test("le pseudo tient toujours dans la limite Discord de 32 caractères", () => {
  const nick = dogNickname("UnMaîtreAuNomTrèsTrèsLong", "UnMembreAuPseudoVraimentInterminable");
  assert.ok(Array.from(nick).length <= 32, nick);
  assert.match(nick, /\(🦮 de .+\)$/u);
  assert.match(nick, /^UnMembre/);
});

test("le rôle de laisse est noir #000001", () => {
  assert.equal(LEASH_ROLE_COLOR, 0x000001);
});
