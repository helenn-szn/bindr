import { unstable_cache } from "next/cache";
import { createPublicClient, http, type Abi, type Address } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { registryAbi } from "./data";
import { addr, tachiCall } from "./chain";
import { SEPOLIA_ID, ownedAccounts } from "./ensips";

/**
 * The live agent directory. Nothing here is a fixed list:
 *   1. bindr.eth on ENS (Sepolia) names the AgentRegistry on Tachi (text record `bindr.agent-registry`, ERC-7930).
 *   2. The registry on Tachi lists every agent: id, owner key, account and ENS name.
 *   3. Each agent's ENS records say what it is (bindr.role), what it sells (bindr.service), whether it's free, and more.
 * Cached for a minute so pages stay fast; any new agent registered on Tachi with ENS records shows up on its own.
 */
export const ROOT = process.env.BINDR_ENS ?? "bindr.eth";

const client = createPublicClient({
  chain: sepolia,
  // JSON-RPC batching: many ENS reads in a few HTTP requests (keeps CCIP-read working, unlike multicall).
  transport: http(process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com", { batch: { batchSize: 40, wait: 20 } }),
});

const KEYS = [
  "description",
  "bindr.role",
  "bindr.service",
  "bindr.availability",
  "bindr.specialization",
  "bindr.delivery-hours",
  "agent-context",
  "agent-endpoint[web]",
  "bindr.owner",
  "agent-endpoint[bindr]",
  "bindr.runtime",
] as const;

export type DirAgent = {
  label: string;
  name: string;
  agentId: string;
  owner: string;
  account: string;
  address: string | null;
  role: string;
  title: string;
  service: string | null;
  availability: string | null;
  specialization: string | null;
  deliveryHours: number | null;
  context: string | null;
  /**
   * The person's wallet that owns this agent: an ENSIP-28 account on Sepolia whose signed consent verifies.
   * Null = one of Bindr's own agents (or an owner claim that doesn't verify).
   */
  ownerWallet: string | null;
  /** Set for agents that run on their own servers (bindr-external/1). */
  endpoint: string | null;
};
/** `agents` are the active ones; agents their owners removed (bindr.availability = removed) are kept apart, for history pages. */
export type Directory = { root: string; registry: string; registryFromEns: boolean; agents: DirAgent[]; removed: DirAgent[]; readAt: string };

/** Last 20 bytes of an ERC-7930 interoperable address. */
function addressFrom7930(v: string | null): Address | null {
  if (!v || !/^0x[0-9a-fA-F]+$/.test(v) || v.length < 42) return null;
  return `0x${v.slice(-40)}` as Address;
}

const text = (name: string, key: string) => client.getEnsText({ name: normalize(name), key }).catch(() => null);

async function load(): Promise<Directory> {
  const fromEns = addressFrom7930(await text(ROOT, "bindr.agent-registry"));
  const registry = fromEns ?? addr("AgentRegistry");
  const abi = registryAbi() as Abi;
  const count = Number(await tachiCall<bigint>(registry, abi, "count"));
  const entries = await Promise.all(
    Array.from({ length: count }, (_, i) =>
      tachiCall<[string, string, string]>(registry, abi, "agent", [BigInt(i + 1)]).then(([owner, account, name]) => ({ agentId: String(i + 1), owner, account, name })),
    ),
  );
  const agents = await Promise.all(
    entries
      .filter((e) => e.name && e.name.endsWith(`.${ROOT}`))
      .map(async (e) => {
        const [address, ...vals] = await Promise.all([client.getEnsAddress({ name: normalize(e.name) }).catch(() => null), ...KEYS.map((k) => text(e.name, k))]);
        const r = Object.fromEntries(KEYS.map((k, i) => [k, vals[i] || null])) as Record<(typeof KEYS)[number], string | null>;
        const label = e.name.slice(0, -(ROOT.length + 1));
        // ENSIP-28: the owner's wallet must be listed on the name AND have signed its consent.
        const claimed = r["bindr.owner"];
        const owners = claimed ? (await ownedAccounts(client as never, e.name, SEPOLIA_ID)).filter((x) => x.verified) : [];
        const owner = owners.find((x) => x.account.toLowerCase() === claimed?.toLowerCase()) ?? owners[0];
        return {
          label,
          name: e.name,
          agentId: e.agentId,
          owner: e.owner,
          account: e.account,
          address: address ?? null,
          role: r["bindr.role"] ?? "unknown",
          title: r.description ?? label,
          service: r["bindr.service"],
          availability: r["bindr.availability"],
          specialization: r["bindr.specialization"],
          deliveryHours: r["bindr.delivery-hours"] ? Number(r["bindr.delivery-hours"]) : null,
          context: r["agent-context"],
          ownerWallet: owner?.account ?? null,
          endpoint: r["bindr.runtime"] === "external" ? r["agent-endpoint[bindr]"] : null,
        } satisfies DirAgent;
      }),
  );
  return { root: ROOT, registry, registryFromEns: !!fromEns, agents: agents.filter((a) => a.availability !== "removed"), removed: agents.filter((a) => a.availability === "removed"), readAt: new Date().toISOString() };
}

const cached = unstable_cache(load, ["bindr-directory-v5"], { revalidate: 60, tags: ["directory"] });

/** The directory, or null if Tachi or ENS can't be reached right now. */
export async function directory(): Promise<Directory | null> {
  try {
    const d = await cached();
    return d.agents.length ? d : null;
  } catch {
    return null;
  }
}

export const byRole = (d: Directory | null, role: string) => (d?.agents ?? []).filter((a) => a.role === role);
export const findAgent = (d: Directory | null, label: string) => [...(d?.agents ?? []), ...(d?.removed ?? [])].find((a) => a.label === label || a.name === label) ?? null;
/** ENS name for an address seen on Tachi (registry account, owner key or ENS address). */
export function nameFor(d: Directory | null, address?: string | null) {
  if (!d || !address || /^0x0+$/.test(address)) return null;
  const a = address.toLowerCase();
  return [...d.agents, ...(d.removed ?? [])].find((x) => [x.account, x.owner, x.address].some((v) => v?.toLowerCase() === a))?.name ?? null;
}
