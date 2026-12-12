import assert from "node:assert/strict";
import test from "node:test";
import { parseEventDate } from "./games-policy.js";

const NOW = Date.UTC(2026, 5, 1, 12, 0, 0);
const Y2027 = Date.UTC(2027, 0, 1);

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
  assert.equal(parseEventDate("2026-12-20T20:00:00Z", NOW), Date.parse("2026-12-20T20:00:00Z"));
});

test("ISO et dates libres impossibles sont refusées même si le décalage tomberait dans le futur", () => {
  assert.equal(parseEventDate("2027-02-31T20:00:00Z", Y2027), null);
  assert.equal(parseEventDate("2027-04-31", Y2027), null);
  assert.equal(parseEventDate("2027-06-31T12:00:00Z", Y2027), null);
  assert.equal(parseEventDate("Feb 31 2027", Y2027), null);
  assert.equal(parseEventDate("31 February 2027", Y2027), null);
  assert.equal(parseEventDate("2027-01-15T24:00:00Z", Y2027), null);
  assert.equal(parseEventDate("2027-01-15T00:00:00Z", Y2027), Date.parse("2027-01-15T00:00:00Z"));
  assert.equal(parseEventDate("2027-01-15T23:59:00Z", Y2027), Date.parse("2027-01-15T23:59:00Z"));
  assert.equal(parseEventDate("Feb 28 2027", Y2027), new Date("Feb 28 2027").getTime());
});

test("années bissextiles : 2000 oui, 1900 et 2100 non ; mois de 30 jours ; minuit et 23:59", () => {
  assert.equal(parseEventDate("29/02/1900 12:00", Date.UTC(1899, 0, 1)), null);
  assert.equal(parseEventDate("1900-02-29T12:00:00Z", Date.UTC(1899, 0, 1)), null);
  assert.equal(parseEventDate("29/02/2000 12:00", Date.UTC(2000, 0, 1)), new Date(2000, 1, 29, 12, 0, 0, 0).getTime());
  assert.equal(parseEventDate("2000-02-29T00:00:00Z", Date.UTC(2000, 0, 1)), Date.parse("2000-02-29T00:00:00Z"));
  assert.equal(parseEventDate("29/02/2100 23:59", Date.UTC(2099, 0, 1)), null);
  assert.equal(parseEventDate("2100-02-29T23:59:00Z", Date.UTC(2099, 0, 1)), null);
  assert.equal(parseEventDate("30/04/2027 00:00", Y2027), new Date(2027, 3, 30, 0, 0, 0, 0).getTime());
  assert.equal(parseEventDate("30/04/2027 23:59", Y2027), new Date(2027, 3, 30, 23, 59, 0, 0).getTime());
  assert.equal(parseEventDate("31/04/2027 10:00", Y2027), null);
  assert.equal(parseEventDate("31/06/2027 10:00", Y2027), null);
  assert.equal(parseEventDate("31/09/2027 10:00", Y2027), null);
  assert.equal(parseEventDate("31/11/2027 10:00", Y2027), null);
});

test("entrée vide", () => {
  assert.equal(parseEventDate("", NOW), null);
  assert.equal(parseEventDate("   ", NOW), null);
  assert.equal(parseEventDate(null, NOW), null);
});

test("29 mars 02:00 et 02:30 : refusées seulement si cette heure n'existe pas dans le fuseau local", () => {
  // Dernier dimanche de mars 2026 : passage à l'heure d'été en Europe. En UTC l'heure existe.
  const now = Date.UTC(2026, 0, 1);
  for (const clock of ["02:00", "02:30"]) {
    const [hour, minute] = clock.split(":").map(Number);
    const probe = new Date(2026, 2, 29, hour, minute, 0, 0);
    const exists = probe.getFullYear() === 2026 && probe.getMonth() === 2 && probe.getDate() === 29 && probe.getHours() === hour && probe.getMinutes() === minute;
    const parsed = parseEventDate(`29/03/2026 ${clock}`, now);
    if (exists) assert.equal(parsed, probe.getTime(), clock);
    else assert.equal(parsed, null, clock);
  }
});
