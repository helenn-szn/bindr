import { createPublicClient, decodeFunctionResult, encodeFunctionData, http, type Abi, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { TachiClient } from "@tachibtc/tachi-sdk-ts";
import { deployments } from "./data";

export const TACHI_RPC = "https://rpc-signet.tachibtc.com";
export const EXPLORER = "https://signet.tachibtcscan.com";
export const TACHI_CHAIN_ID = 0x54434849;
export const ens = createPublicClient({
  chain: sepolia,
  transport: http(process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com"),
});
const tachi = new TachiClient({ baseUrl: TACHI_RPC });

export const addr = (k: string): Address => {
  const d = deployments()[k];
  return (typeof d === "string" ? d : d.address) as Address;
};

export function erc7930(chainId: number, address: string): Hex {
  let ref = chainId.toString(16);
  if (ref.length % 2) ref = "0" + ref;
  return `0x00010000${(ref.length / 2).toString(16).padStart(2, "0")}${ref}14${address.slice(2).toLowerCase()}` as Hex;
}

/** Read-only call on Tachi (nothing is signed or spent). */
export async function tachiCall<T>(to: Address, abi: Abi, functionName: string, args: readonly unknown[] = []): Promise<T> {
  const r = await tachi.evmCall({ from: "0x0000000000000000000000000000000000000001", to, data: encodeFunctionData({ abi, functionName, args }) });
  if (r.status !== 1) throw new Error(`${functionName} reverted: ${r.error ?? r.return_data}`);
  const data = (r.return_data?.startsWith("0x") ? r.return_data : `0x${r.return_data ?? ""}`) as Hex;
  return decodeFunctionResult({ abi, functionName, data }) as T;
}

export const RECORD_KEYS = [
  "description",
  "agent-context",
  "agent-endpoint[a2a]",
  "agent-endpoint[web]",
  "bindr.role",
  "bindr.service",
  "bindr.availability",
  "bindr.specialization",
  "bindr.delivery-hours",
  "bindr.owner",
  "bindr.private",
] as const;

/** An agent's live ENS records on Sepolia. */
export async function ensProfile(name: string, agentId?: string) {
  const n = normalize(name);
  const registryKey = agentId ? `agent-registration[${erc7930(TACHI_CHAIN_ID, addr("AgentRegistry"))}][${agentId}]` : null;
  const [address, ...vals] = await Promise.all([
    ens.getEnsAddress({ name: n }).catch(() => null),
    ...RECORD_KEYS.map((k) => ens.getEnsText({ name: n, key: k }).catch(() => null)),
    registryKey ? ens.getEnsText({ name: n, key: registryKey }).catch(() => null) : Promise.resolve(null),
  ]);
  const records: Record<string, string> = {};
  RECORD_KEYS.forEach((k, i) => {
    if (vals[i]) records[k] = vals[i] as string;
  });
  const ensip25 = vals[RECORD_KEYS.length] ?? null;
  if (!address && !ensip25 && Object.keys(records).length === 0) return null; // ENS unreachable or name not set
  return { address, records, registryKey, ensip25 };
}
