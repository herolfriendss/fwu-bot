import assert from "node:assert/strict";
import test from "node:test";
import { parseEventDate } from "./games-policy.js";

const NOW = Date.UTC(2026, 5, 1, 12, 0, 0);

test("une date française valide est acceptée, une date impossible ne glisse pas au mois suivant", () => {
  const ok = parseEventDate("20/12/2026 18:30", NOW);
  const expected = new Date(2026, 11, 20, 18, 30, 0, 0).getTime();
  assert.equal(ok, expected);
  assert.equal(parseEventDate("20/12/2026", NOW), new Date(2026, 11, 20, 20, 0, 0, 0).getTime(), "20 h par défaut");
  assert.equal(parseEventDate("29/02/2028 10:00", NOW), new Date(2028, 1, 29, 10, 0, 0, 0).getTime(), "année bissextile");
  assert.equal(parseEventDate("31/02/2026 20:00", NOW), null);
  assert.equal(parseEventDate("29/02/2026 20:00", NOW), null);
  assert.equal(parseEventDate("32/01/2026 20:00", NOW), null);
  assert.equal(parseEventDate("00/01/2026 20:00", NOW), null);
  assert.equal(parseEventDate("15/13/2026 20:00", NOW), null);
  assert.equal(parseEventDate("15/01/2027 24:00", NOW), null);
  assert.equal(parseEventDate("15/01/2027 23:60", NOW), null);
  assert.equal(parseEventDate("2026-02-31T20:00:00Z", NOW), null);
  assert.equal(parseEventDate("2026-12-20T20:00:00Z", NOW), Date.parse("2026-12-20T20:00:00Z"));
});
