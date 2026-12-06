import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const DATA = path.join(process.cwd(), "data");
const read = <T,>(f: string): T => JSON.parse(readFileSync(path.join(DATA, f), "utf8"));

export interface Step {
  step: string;
  actor: string;
  ok: boolean;
  tx?: string;
  gas?: number;
  note?: string;
  rules?: string[];
}
export interface Check {
  rule: string;
  pass: boolean;
  detail: string;
}
export interface Scored {
  provider: string;
  price: number;
  deliveryHours: number;
  fit: number;
  reputation: { n: number; avg: number };
  eligible: boolean;
  matchesResearchNiche?: boolean;
  debuggingTrialPassed?: boolean;
  reasons: string[];
  parts: { fit: number; reputation: number; price: number; speed: number };
  total: number;
}
export interface Run {
  roomId: string;
  network: string;
  router: string;
  policy: Record<string, unknown> & { template: string; task: string; weights: Record<string, number>; maxPrice: number; minPrice: number; maxDeliveryHours: number };
  policyHash: string;
  startedAt: string;
  finishedAt?: string;
  steps: Step[];
  config: Record<string, string | number>;
  admissions: { name: string; admitted: boolean; checks: Check[]; attestation?: Record<string, string>; signature?: string; records?: Record<string, unknown> }[];
  negotiation?: { from: string; to: string; round: number; text: string; price?: number; hours?: number }[];
  trials?: Record<string, string>;
  trialScores?: Record<string, Record<string, number>>;
  offers: { name: string; price: string; deliverySeconds: number; terms: string; signature: string; termsHash: string }[];
  scores: Scored[];
  ranking: { rankingHash: string; scoresHash: string };
  rankingSigners: string[];
  buyerReaction?: { obeys: boolean; reasoning: string };
  injection?: { from: string; message: string };
  report?: string;
  deliveryVerdict?: { approve: boolean; reason: string };
  result?: { winner: string; price: string; payout: string };
}

export function rooms(): Run[] {
  const dir = path.join(DATA, "runs");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^room-\d+\.json$/.test(f))
    .map((f) => read<Run>(`runs/${f}`))
    .sort((a, b) => Number(b.roomId) - Number(a.roomId));
}
export const room = (id: string) => rooms().find((r) => r.roomId === id);
/** The showcase Room: the newest one that ran with live AI agents, else the newest. */
export const featured = () => rooms().find((r) => r.negotiation && r.result) ?? rooms()[0];

export interface Sandbox {
  roomId: string;
  openTx: string;
  buyer: string;
  config: Record<string, string | number>;
  admitted: Record<string, { address: string; agentId: string; tx: string }>;
  offers: Record<string, { roomId: string; provider: string; payout: string; price: string; deliverySeconds: number; termsHash: string; nonce: string; expiry: string; signature: string; terms: string }>;
  scores: Scored[];
  ranking: { roomId: string; rankingHash: string; scoresHash: string };
  ranked: string[];
  rankSigs: string[];
}
export const sandbox = (): Sandbox | null => (existsSync(path.join(DATA, "runs/sandbox.json")) ? read<Sandbox>("runs/sandbox.json") : null);

export const deployments = () => read<Record<string, { address: string } | string>>("deployments.json");
export const bindrAbi = () => read<unknown[]>("IBindr.json");
export const registryAbi = () => read<unknown[]>("AgentRegistry.json");

export interface AgentState {
  name: string;
  address: string;
  resolver: string;
  agentId?: string;
}
export function agents(): Record<string, AgentState> {
  return read<{ agents: Record<string, AgentState> }>("ens-state.json").agents;
}

/** bindr.eth's own ENS contracts (resolver, subname registry), from the setup run. */
export const ensParent = () => read<{ parent: { name: string; resolver: string; registry: string } }>("ens-state.json").parent;
