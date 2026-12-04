import { createPublicClient, decodeFunctionResult, encodeFunctionData, http, type Abi, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { TachiClient } from "@tachibtc/tachi-sdk-ts";
import IBindr from "./abi/IBindr.json";
import AgentRegistry from "./abi/AgentRegistry.json";

export const TACHI_RPC = "https://rpc-signet.tachibtc.com";
export const EXPLORER = "https://signet.tachibtcscan.com";
export const TACHI_ID = 0x54434849;
export const ROOT = process.env.BINDR_ENS ?? "bindr.eth";

export const ens = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com") });
const tachi = new TachiClient({ baseUrl: TACHI_RPC });

const from7930 = (v: string | null) => (v && /^0x[0-9a-fA-F]+$/.test(v) && v.length >= 42 ? (`0x${v.slice(-40)}` as Address) : null);

/** Bindr's contracts, discovered from bindr.eth exactly as any outside app would. No addresses in this code. */
let found: { rooms: Address; registry: Address } | null = null;
export async function bindr() {
  if (found) return found;
  const [rooms, registry] = await Promise.all([
    ens.getEnsText({ name: normalize(ROOT), key: "bindr.rooms" }).then(from7930),
    ens.getEnsText({ name: normalize(ROOT), key: "bindr.agent-registry" }).then(from7930),
  ]);
  if (!rooms || !registry) throw new Error(`Couldn't read Bindr's contracts from ${ROOT}`);
  return (found = { rooms, registry });
}

// Bindr's published ABIs (also in the bindr repo under abi/).
export const roomsAbi = IBindr as Abi;
export const registryAbi = AgentRegistry as Abi;

export async function call<T>(to: Address, abi: Abi, functionName: string, args: readonly unknown[] = []): Promise<T> {
  const r = await tachi.evmCall({ from: "0x0000000000000000000000000000000000000001", to, data: encodeFunctionData({ abi, functionName, args }) });
  if (r.status !== 1) throw new Error(`${functionName} reverted`);
  const data = (r.return_data?.startsWith("0x") ? r.return_data : `0x${r.return_data ?? ""}`) as Hex;
  return decodeFunctionResult({ abi, functionName, data }) as T;
}
