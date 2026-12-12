// Plafond du jackpot progressif. Trois 7️⃣ (joker compris) sur une ligne ont la
// probabilité exacte 20355361/37822859361 ≈ 0,053818 % par tour. À 500 fois la
// mise, ce gain ajoute au plus 26,909 points de RTP : avec le rendement de base
// de la machine (environ 62 %), le total reste sous 100 %.
export const JACKPOT_MAX_MULTIPLIER = 500;

/** Part de la cagnotte versée pour cette mise. Jamais plus de 500 fois la mise. */
export function jackpotAwardAmount(pot, bet) {
  if (!Number.isSafeInteger(bet) || bet < 1) return 0;
  if (!Number.isSafeInteger(pot) || pot < 1) return 0;
  const cap = bet * JACKPOT_MAX_MULTIPLIER;
  if (!Number.isSafeInteger(cap)) return 0;
  return Math.min(pot, cap);
}
