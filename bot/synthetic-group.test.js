import test from "node:test";
import assert from "node:assert/strict";
import { unwrapSyntheticGroup, visibleGroup } from "./synthetic-group.js";

const fake = (group, sub) => ({ options: { getSubcommandGroup: () => group, getSubcommand: () => sub } });

test("the synthetic « commandes » group is hidden from legacy handlers", () => {
  const i = unwrapSyntheticGroup(fake("commandes", "dispo"));
  assert.equal(i.options.getSubcommandGroup(false), null);
  assert.equal(i.options.getSubcommand(), "dispo");
});

test("real groups and plain commands are left untouched", () => {
  assert.equal(unwrapSyntheticGroup(fake("intervention", "ouvrir")).options.getSubcommandGroup(), "intervention");
  assert.equal(unwrapSyntheticGroup(fake(null, "x")).options.getSubcommandGroup(), null);
  assert.equal(unwrapSyntheticGroup({}).options, undefined);
  assert.equal(visibleGroup("commandes"), null);
  assert.equal(visibleGroup("exemption"), "exemption");
});
