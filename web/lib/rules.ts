// Mirrors RuleBits in contracts/src/rooms/Rules.sol.
export const RULES = [
  "Only the Room's procurement agent can award",
  "The Room is no longer open",
  "The negotiation deadline has passed",
  "Does not match the provider's signed offer",
  "The score table is for a different Room",
  "The provider was never admitted to this Room",
  "Payout account differs from the one bound at admission",
  "Exceeds the Room's maximum price",
  "Below the Room's minimum offer",
  "Delivery time exceeds the Room's limit",
  "The offer has expired",
  "The provider cancelled this offer",
  "Not enough ranking evaluators signed the score table",
  "Not the top-ranked eligible offer",
] as const;
export const explain = (bits: bigint) => RULES.filter((_, i) => (bits >> BigInt(i)) & 1n);
