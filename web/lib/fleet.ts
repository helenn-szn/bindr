// Display names for the demo fleet. Identities, addresses and capabilities are read live from ENS.
export const ROLES: Record<string, { title: string; role: string }> = {
  procurement: { title: "NovaDAO Procurement Agent", role: "buyer" },
  insight: { title: "Insight", role: "provider" },
  oracle: { title: "Oracle", role: "provider" },
  scout: { title: "Scout", role: "provider" },
  nexus: { title: "Nexus", role: "provider" },
  atlas: { title: "Atlas", role: "provider" },
  "ranker-1": { title: "Ranking Evaluator 1", role: "ranker" },
  "ranker-2": { title: "Ranking Evaluator 2", role: "ranker" },
  "ranker-3": { title: "Ranking Evaluator 3", role: "ranker" },
  delivery: { title: "Delivery Evaluator", role: "delivery" },
  coordinator: { title: "Bindr Coordinator", role: "coordinator" },
};
export const label = (ensName: string) => ensName.split(".")[0];
export const short = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "—");
