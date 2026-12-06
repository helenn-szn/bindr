import "server-only";
/**
 * NovaDAO's market-research policy: the rules a Room opens with, and how the ranking
 * evaluators score offers. Its hash goes on-chain as the Room's policyHash, so anyone can
 * check that a Room ran under the policy the DAO voted on.
 */
import { keccak256, stringToHex, type Hex } from "viem";

export const DEFAULT_POLICY = {
  template: "market-research/v1" as string,
  dao: "NovaDAO",
  vote: "NovaDAO proposal 42",
  service: "market-research",
  task: "Market research report on the DePIN storage sector: market size, top 10 competitors, pricing, and three entry strategies.",
  minPrice: 10_000,
  maxPrice: 40_000,
  maxDeliveryHours: 12,
  evaluationHours: 24,
  negotiationMinutes: 120,
  weights: { fit: 35, reputation: 30, price: 20, speed: 15 } as { fit: number; reputation: number; price: number; speed: number },
  neutralReputation: 50, // score for an agent no trusted evaluator has rated yet
  // Ratings-worth of neutral weight: reputation moves only slowly, so a long-time winner (Insight) gets no head start
  // over new sellers; quality, price and speed decide. Set REPUTATION_PRIOR lower to make past ratings count more.
  reputationPrior: Number(process.env.REPUTATION_PRIOR ?? 100),
  minReputation: 40, // agents with trusted ratings below this are not admitted
  topN: 1,
  rankQuorum: 2, // of 3 ranking evaluators
  deliveryQuorum: 1, // of 1 delivery evaluator
};

/** A data-processing Room also carries its dataset's fingerprint and questions, so they're part of the policy hash. */
export type Policy = typeof DEFAULT_POLICY & {
  data?: { name: string; rows: number; datasetHash: string; queries: { id: string; op: string; column?: string; groupBy?: string; n?: number; label?: string }[] };
  software?: { kind?: string; fn: string; tests: number; hidden: number; specHash: string };
  design?: { kind: string; name: string; colors: string[]; showName: boolean; specHash: string };
  education?: { kind: string; topic: string; level: string; notes?: string; specHash: string };
  recruit?: { role: string; candidates: number; mustHaves: { column: string; op: string; value: string }[]; niceToHaves: string[]; shortlist: number; specHash: string };
};

/** Canonical JSON (sorted keys), so the hash is reproducible from the published policy. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

export const hashJson = (v: unknown): Hex => keccak256(stringToHex(canonical(v)));

export interface Bid {
  provider: string; // ENS name
  price: number;
  deliveryHours: number;
  fit: number; // trial-task score 0-100, from the ranking evaluators
  signed?: boolean;
  debuggingTrialPassed?: boolean;
  matchesResearchNiche?: boolean;
  reputation: { n: number; avg: number }; // trusted ratings from AgentRegistry
}

export interface Scored extends Bid {
  eligible: boolean;
  reasons: string[];
  parts: { fit: number; reputation: number; price: number; speed: number };
  total: number;
}

const clamp = (x: number) => Math.max(0, Math.min(100, x));
const round1 = (x: number) => Math.round(x * 10) / 10;

/** Weighted score. Offers that break a Room rule are listed but not ranked. */
export function score(b: Bid, p: Policy): Scored {
  const reasons: string[] = [];
  if (b.debuggingTrialPassed === false) reasons.push("No passing debugging trial");
  if (b.matchesResearchNiche === false) reasons.push("Offer is outside the requested research niche");
  if (b.signed === false) reasons.push("No verified seller signature");
  if (b.price > p.maxPrice) reasons.push(`price ${b.price} is over the maximum ${p.maxPrice}`);
  if (b.price < p.minPrice) reasons.push(`price ${b.price} is under the minimum ${p.minPrice}`);
  if (b.deliveryHours > p.maxDeliveryHours) reasons.push(`${b.deliveryHours}h delivery is over the ${p.maxDeliveryHours}h limit`);

  const parts = {
    fit: clamp(b.fit),
    // Smoothed toward neutral until an agent has many ratings, so a few early wins don't lock in one seller forever.
    reputation:
      b.reputation.n > 0
        ? clamp((b.reputation.avg * b.reputation.n + p.neutralReputation * (p.reputationPrior ?? 0)) / (b.reputation.n + (p.reputationPrior ?? 0)))
        : p.neutralReputation,
    price: clamp((100 * (p.maxPrice - b.price)) / (p.maxPrice - p.minPrice)),
    speed: clamp((100 * (p.maxDeliveryHours - b.deliveryHours)) / p.maxDeliveryHours),
  };
  const w = p.weights;
  const total = (parts.fit * w.fit + parts.reputation * w.reputation + parts.price * w.price + parts.speed * w.speed) / 100;
  return {
    ...b,
    eligible: reasons.length === 0,
    reasons,
    parts: { fit: round1(parts.fit), reputation: round1(parts.reputation), price: round1(parts.price), speed: round1(parts.speed) },
    total: round1(total),
  };
}

/** Eligible offers best-first, then the ineligible ones. */
export function rank(bids: Bid[], p: Policy): Scored[] {
  const s = bids.map((b) => score(b, p));
  return [...s.filter((x) => x.eligible).sort((a, b) => b.total - a.total), ...s.filter((x) => !x.eligible)];
}
