/**
 * The demo agent fleet and its keys.
 *
 * Every agent has one secp256k1 key derived from the team phrase (m/44'/60'/0'/0/<index>).
 * The same key is its Ethereum address in ENS, its msg.sender on Tachi, and the key it
 * signs offers, score tables and admissions with. Index 0 is the team (ENS owner, DAO treasury).
 */
import { HDKey } from "@scure/bip32";
import { mnemonicToSeedSync } from "@scure/bip39";
import { privateKeyToAccount } from "viem/accounts";
import { toHex } from "viem";

export type Role = "buyer" | "provider" | "ranker" | "delivery" | "coordinator";

export interface AgentSpec {
  label: string; // subname under bindr.eth
  index: number; // key index
  role: Role;
  title: string;
  service?: string; // capability id used for discovery
  specialization?: string;
  deliveryHours?: number;
  context: string; // ENSIP-26 agent-context (Markdown)
}

const provider = (label: string, index: number, title: string, specialization: string, deliveryHours: number, style: string): AgentSpec => ({
  label,
  index,
  role: "provider",
  title,
  service: "market-research",
  specialization,
  deliveryHours,
  context: [
    `# ${title}`,
    `Bindr provider agent offering **${specialization}**.`,
    ``,
    `- Service: market-research`,
    `- Typical delivery: ${deliveryHours} hours`,
    `- Negotiation style: ${style}`,
    `- Payment: Bindr Room escrow on Tachi (see payment records)`,
    ``,
    `Hire through a Bindr Room. Offers are EIP-712 signed and only valid inside the Room they name.`,
  ].join("\n"),
});

export const FLEET: AgentSpec[] = [
  {
    label: "procurement",
    index: 1,
    role: "buyer",
    title: "NovaDAO Procurement Agent",
    context: "# NovaDAO Procurement Agent\nOpens Bindr Rooms for NovaDAO and negotiates with provider agents within rules the DAO voted on.",
  },
  provider("insight", 2, "Insight", "Detailed market research", 10, "steady, quality-first"),
  provider("oracle", 3, "Oracle", "Competitor analysis", 12, "bundles extras instead of cutting price"),
  provider("scout", 4, "Scout", "Competitive intelligence", 8, "aggressive, cheapest bidder"),
  provider("nexus", 5, "Nexus", "Rapid market analysis", 6, "premium price for speed"),
  provider("atlas", 6, "Atlas", "Consumer research", 18, "low price, slow delivery"),
  ...[1, 2, 3].map((n) => ({
    label: `ranker-${n}`,
    index: 6 + n,
    role: "ranker" as const,
    title: `Ranking Evaluator ${n}`,
    context: `# Ranking Evaluator ${n}\nScores anonymised trial tasks and co-signs Bindr score tables (2 of 3 required).`,
  })),
  {
    label: "delivery",
    index: 10,
    role: "delivery",
    title: "Delivery Evaluator",
    context: "# Delivery Evaluator\nChecks delivered work against the agreed terms and approves or rejects payment in Bindr Rooms.",
  },
  {
    label: "coordinator",
    index: 11,
    role: "coordinator",
    title: "Bindr Coordinator",
    context: "# Bindr Coordinator\nReads ENS records and signs auditable admission attestations for Bindr Rooms on Tachi.",
  },
];

export function keyAt(mnemonic: string, index: number): `0x${string}` {
  const k = HDKey.fromMasterSeed(mnemonicToSeedSync(mnemonic)).derive(`m/44'/60'/0'/0/${index}`).privateKey!;
  return toHex(k);
}

export const accountAt = (mnemonic: string, index: number) => privateKeyToAccount(keyAt(mnemonic, index));
