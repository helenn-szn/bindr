import "server-only";
import { unstable_cache } from "next/cache";
import { normalize } from "viem/ens";
import { ens } from "./chain";
import { ROOT } from "./directory";

/**
 * Versioned rulebooks published on bindr.eth:
 *   bindr.rulebook[<id>]        → current version number, e.g. "1"
 *   bindr.rulebook[<id>][<v>]   → the rules as canonical JSON (weights, quorums, reputation floor…)
 * A Room records which version it opened with, so anyone can re-read the exact rules from ENS.
 */
export type Weights = { fit: number; reputation: number; price: number; speed: number };
export type Rulebook = {
  id: string;
  version: number;
  key: string;
  service: string;
  evaluationHours: number;
  negotiationMinutes: number;
  priorities: Record<"balanced" | "quality" | "price" | "speed", Weights>;
  neutralReputation: number;
  minReputation: number;
  topN: number;
  rankQuorum: number;
  deliveryQuorum: number;
};

const okWeights = (w: unknown): w is Weights => {
  const x = w as Weights;
  return !!x && [x.fit, x.reputation, x.price, x.speed].every((n) => Number.isFinite(n) && n >= 0) && x.fit + x.reputation + x.price + x.speed === 100;
};

async function load(id: string): Promise<Rulebook | null> {
  const text = (key: string) => ens.getEnsText({ name: normalize(ROOT), key }).catch(() => null);
  const v = Number(await text(`bindr.rulebook[${id}]`));
  if (!Number.isInteger(v) || v < 1) return null;
  const key = `bindr.rulebook[${id}][${v}]`;
  const raw = await text(key);
  if (!raw) return null;
  try {
    const r = JSON.parse(raw);
    const p = r.priorities ?? {};
    if (!["balanced", "quality", "price", "speed"].every((k) => okWeights(p[k]))) return null;
    if (!(r.rankQuorum >= 1 && r.deliveryQuorum >= 1 && r.topN >= 1)) return null;
    return {
      id,
      version: v,
      key,
      service: String(r.service ?? id),
      evaluationHours: Number(r.evaluationHours ?? 24),
      negotiationMinutes: Number(r.negotiationMinutes ?? 120),
      priorities: p,
      neutralReputation: Number(r.neutralReputation ?? 50),
      minReputation: Number(r.minReputation ?? 40),
      topN: Number(r.topN),
      rankQuorum: Number(r.rankQuorum),
      deliveryQuorum: Number(r.deliveryQuorum),
    };
  } catch {
    return null;
  }
}

const cached = unstable_cache(load, ["bindr-rulebook-v1"], { revalidate: 60, tags: ["rulebook"] });
export const rulebook = (id = "market-research") => cached(id).catch(() => null);
