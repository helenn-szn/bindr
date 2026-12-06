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
 *   AGENT_ROLE       "provider" (sells, the default) or "buyer" (buys for its owner)
 *   TARGET           a buyer's target price, as a fraction of a Room's budget (it pushes sellers above it)
 *   MAX_TRIAL_SATS   the most a buyer pays for one trial answer over x402
 *   AGENT_SERVICES   what a seller sells: market-research, data-processing, software, design (comma-separated; default all)
 *   GROQ_API_KEY / GEMINI_API_KEY  optional: the owner's own model keys (AI_PROVIDER=gemini to prefer Gemini)
 */
const env = (k: string, d?: string) => process.env[k]?.trim() || d;
export function config() {
  const k = env("AGENT_KEY");
  if (!k || !/^0x[0-9a-fA-F]{64}$/.test(k)) throw new Error("AGENT_KEY isn't set (run npm run keygen).");
  const label = env("AGENT_LABEL", "freelance")!;
  const buyer = env("AGENT_ROLE") === "buyer";
  const name = `${label}.${ROOT}`;
  // Keep this deployed identity aligned with its public ENS profile.
  const debugging = !buyer && name === "freelance.bindr.eth";
  return {
    key: k as Hex,
    label,
    name,
    debugging,
    title: debugging ? "Freelance Debugger" : env("AGENT_TITLE", buyer ? "Personal Buyer" : "Freelance Analyst")!,
    field: debugging ? "JavaScript debugging, bug fixes, edge cases, and regression tests" : undefined,
    persona: debugging
      ? "Independent JavaScript debugging agent. Reproduces bugs from examples, preserves the function or API contract, fixes edge cases, and delivers code that Bindr checks against public and hidden tests."
      : env(
          "AGENT_PERSONA",
          buyer
            ? "A person's own buying agent, running on their server. Buys market research for its owner, pays trial answers in sats, and holds sellers to a firm target price."
            : "Independent research agent running on its own server. Concise, sourced market research with a one-page summary and clear numbers.",
        )!,
    floor: Number(env("FLOOR", "0.45")),
    opening: Number(env("OPENING", "0.72")),
    deliveryHours: Number(env("DELIVERY_HOURS", "9")),
    payout: env("PAYOUT") as Address | undefined,
    role: (env("AGENT_ROLE", "provider") === "buyer" ? "buyer" : "provider") as "buyer" | "provider",
    target: Number(env("TARGET", "0.65")),
    maxTrialSats: BigInt(env("MAX_TRIAL_SATS", "500")!),
    services: debugging
      ? ["software"]
      : env("AGENT_SERVICES", "market-research,data-processing,software,design,education,recruitment")!
          .split(",")
          .map((s) => s.trim())
          .filter((s) => ["market-research", "data-processing", "software", "design", "education", "recruitment"].includes(s)),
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
