// Garde-fou : échoue dès qu'un de ces rendements atteint 100 %.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "pnd-rtp-guard-"));
process.env.HER_DB_PATH = join(dir, "economy.sqlite");

const { db } = await import("./database.js");
const { scratchOutcome } = await import("./features/fisc.js");
const { resolveSlotsOutcome, SLOT_SYMBOLS } = await import("./casino.js");
const { resolveSlots, spinSlots, SLOT_REEL, WILD } = await import("./casino/slots.js");
const { JACKPOT_MAX_MULTIPLIER } = await import("./casino/jackpot-policy.js");

function enumeratedSlotsReturn(bet) {
  let returned = 0n;
  let wagered = 0n;
  for (const a of SLOT_SYMBOLS) for (const b of SLOT_SYMBOLS) for (const c of SLOT_SYMBOLS) {
    const weight = BigInt(a.weight * b.weight * c.weight);
    returned += BigInt(resolveSlotsOutcome({ bet, symbols: [a.symbol, b.symbol, c.symbol] }).payout) * weight;
    wagered += BigInt(bet) * weight;
  }
  return { returned, wagered };
}

/** Exact mass of jackpot grids: hits / outcomes, wilds included. */
function jackpotMass() {
  const jackpotWeight = SLOT_REEL.filter((item) => item.symbol === "7️⃣" || item.symbol === WILD)
    .reduce((sum, item) => sum + item.weight, 0);
  const total = SLOT_REEL.reduce((sum, item) => sum + item.weight, 0);
  const otherWeight = total - jackpotWeight;
  let hits = 0n;
  const outcomes = BigInt(total) ** 9n;
  for (let mask = 0; mask < 512; mask += 1) {
    const grid = [[], [], []];
    let jackpotCells = 0;
    for (let col = 0; col < 3; col += 1) {
      for (let row = 0; row < 3; row += 1) {
        const jackpotCell = (mask >> (col * 3 + row)) & 1;
        grid[col][row] = jackpotCell ? "7️⃣" : "🍒";
        jackpotCells += jackpotCell;
      }
    }
    if (!resolveSlots({ bet: 5, grid }).jackpotWon) continue;
    hits += BigInt(jackpotWeight) ** BigInt(jackpotCells) * BigInt(otherWeight) ** BigInt(9 - jackpotCells);
  }
  return { hits, outcomes };
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return (span) => {
    state = (state + 0x6D2B79F5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return Math.floor(((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296 * span);
  };
}

test("guard: grattage RTP stays strictly under 100%", () => {
  const bet = 100;
  let returned = 0;
  for (let roll = 0; roll < 100; roll += 1) returned += scratchOutcome(bet, () => roll).payout;
  assert.ok(returned < bet * 100, `grattage ${returned / (bet * 100)}`);
});

test("guard: prefix slots RTP stays strictly under 100% for even and odd stakes", () => {
  for (const bet of [1, 2, 3, 100]) {
    const { returned, wagered } = enumeratedSlotsReturn(bet);
    assert.ok(returned < wagered, `prefix slots mise ${bet} : ${returned} / ${wagered}`);
  }
});

test("guard: capped jackpot plus slash slots base RTP stays strictly under 100%", () => {
  const { hits, outcomes } = jackpotMass();
  const spins = 50_000;
  const bet = 100;
  const rng = mulberry32(0xC0FFEE);
  let returned = 0;
  for (let i = 0; i < spins; i += 1) returned += resolveSlots({ bet, grid: spinSlots(rng) }).payout;
  // 3 points cover ~5 standard errors at 50 000 tours (écart-type observé ≈ 1,20).
  const marginPoints = 3n;
  const base = BigInt(returned);
  const den = BigInt(spins) * BigInt(bet);
  const scale = 100n;
  const left = base * scale * outcomes + marginPoints * den * outcomes + hits * BigInt(JACKPOT_MAX_MULTIPLIER) * scale * den;
  const right = scale * den * outcomes;
  const basisPoints = left * 10_000n / right;
  assert.ok(left < right, `plafond ${basisPoints} points de base pour 100 %`);
});

test.after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
