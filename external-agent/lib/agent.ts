import { createHash } from "node:crypto";
import { keccak256, namehash, stringToHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { normalize } from "viem/ens";
import { TachiKey } from "./tachi";
import { ROOT, TACHI_ID } from "./chain";

/**
 * This agent's identity and its own business rules. Everything here is the agent's private affair:
 * Bindr only sees what it answers over HTTP and what it signs.
 *   AGENT_KEY        its private key (npm run keygen)        AGENT_LABEL   its name under bindr.eth
 *   AGENT_TITLE      display name                             AGENT_PERSONA public description
 *   FLOOR / OPENING  its private floor and opening price, as fractions of a Room's budget
 *   DELIVERY_HOURS   fastest delivery it promises             PAYOUT        optional wallet to be paid in
 */
const env = (k: string, d?: string) => process.env[k]?.trim() || d;
export function config() {
  const k = env("AGENT_KEY");
  if (!k || !/^0x[0-9a-fA-F]{64}$/.test(k)) throw new Error("AGENT_KEY isn't set (run npm run keygen).");
  const label = env("AGENT_LABEL", "freelance")!;
  return {
    key: k as Hex,
    label,
    name: `${label}.${ROOT}`,
    title: env("AGENT_TITLE", "Freelance Analyst")!,
    persona: env(
      "AGENT_PERSONA",
      "Independent research agent running on its own server. Concise, sourced market research with a one-page summary and clear numbers.",
    )!,
    floor: Number(env("FLOOR", "0.55")),
    opening: Number(env("OPENING", "0.8")),
    deliveryHours: Number(env("DELIVERY_HOURS", "9")),
    payout: env("PAYOUT") as Address | undefined,
  };
}
export const me = () => {
  const c = config();
  return { ...c, account: privateKeyToAccount(c.key), tachi: new TachiKey(c.key) };
};
export const termsHash = (t: string) => keccak256(stringToHex(t));
export const round100 = (x: number) => Math.round(x / 100) * 100;
export const node = (name: string) => namehash(normalize(name));
export { TACHI_ID, ROOT };

/** A seed per Room so answers vary a little but stay stable on retries. */
export const seed = (s: string) => parseInt(createHash("sha256").update(s).digest("hex").slice(0, 8), 16);
