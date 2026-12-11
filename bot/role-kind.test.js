import test from "node:test";
import assert from "node:assert/strict";
import { PermissionFlagsBits as P } from "discord.js";
import { roleKind } from "./role-grant-guard.js";

const G = "900000000000000001";
const access = { sysPlus: "sys", adminPlus: "adm", whitelist: "wl" };
const tiers = new Map([["t0", 0], ["t100", 100], ["t90", 80]]);
const kind = (role) => roleKind({ role: { managed: false, permissions: 0n, ...role }, guildId: G, tiers, access });

test("décision 178 : un rang = palier déclaré, SYS+ ou ADMIN+ (jamais d'après le nom)", () => {
  assert.equal(kind({ id: "t0" }), "rank");
  assert.equal(kind({ id: "t100" }), "rank");
  assert.equal(kind({ id: "t90" }), "rank");
  assert.equal(kind({ id: "sys" }), "rank");
  assert.equal(kind({ id: "adm" }), "rank");
  assert.equal(kind({ id: "x", name: "100 %" }), "decorative", "un nom « 100 % » non déclaré n'est pas un rang");
});

test("décision 178 : décoratif = aucune permission sensible et rien de réservé", () => {
  assert.equal(kind({ id: "deco" }), "decorative");
  assert.equal(kind({ id: "deco", permissions: P.Stream | P.ChangeNickname }), "decorative");
  assert.equal(kind({ id: "mod", permissions: P.MoveMembers }), "protected");
  assert.equal(kind({ id: "adm2", permissions: P.Administrator }), "protected");
  assert.equal(kind({ id: "wl" }), "protected", "WHITELIST : seulement /wl");
  assert.equal(kind({ id: G }), "protected", "@everyone");
  assert.equal(kind({ id: "bot", managed: true }), "protected");
});

test("décision 178 : /rank pour les rangs, /role add pour les décoratifs, le panneau choisit seul", async () => {
  const { rolePathFor, NOT_A_RANK, IS_A_RANK, NOT_DECORATIVE } = await import("./role-commands.js");
  assert.equal(rolePathFor("rank", "rank"), "rank");
  assert.throws(() => rolePathFor("rank", "decorative"), { message: NOT_A_RANK });
  assert.throws(() => rolePathFor("rank", "protected"), { message: NOT_A_RANK });
  assert.equal(rolePathFor("decorative", "decorative"), "decorative");
  assert.throws(() => rolePathFor("decorative", "rank"), { message: IS_A_RANK });
  assert.throws(() => rolePathFor("decorative", "protected"), { message: NOT_DECORATIVE });
  assert.equal(rolePathFor("auto", "rank"), "rank");
  assert.equal(rolePathFor("auto", "protected"), "decorative", "le panneau garde la garde centrale (OWNER seul)");
});
