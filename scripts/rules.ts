/**
 * Plain-language award rules, for the dashboard's "Why was this rejected?" panel.
 * Source of the bits: RuleBits in contracts/src/rooms/Rules.sol.
 */
import { decodeErrorResult, type Hex } from "viem";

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

/** Every rule the bit set says was broken, in order. */
export function explain(failed: bigint): string[] {
  return RULES.filter((_, bit) => (failed >> BigInt(bit)) & 1n);
}

const errorAbi = [{ type: "error", name: "AwardRejected", inputs: [{ name: "failedRules", type: "uint256" }] }] as const;

/** Reads AwardRejected(failedRules) from a failed receipt's return data; null if it's another error. */
export function explainRevert(returnData: string | undefined): string[] | null {
  if (!returnData) return null;
  try {
    const { args } = decodeErrorResult({ abi: errorAbi, data: returnData as Hex });
    return explain(args[0]);
  } catch {
    return null;
  }
}
