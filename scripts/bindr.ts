/**
 * Shared pieces for the coordinator, agents and dashboard: deployed addresses, ABIs,
 * the EIP-712 types the Room contract checks, and typed reads from Tachi.
 */
import { readFileSync } from "node:fs";
import {
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  http,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { sepolia } from "viem/chains";
import { Tachi, SIGNET } from "./tachi.js";

const json = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));

export const DEPLOYMENT = json("../deployments/tachi-signet.json");
export const ROUTER: Address = DEPLOYMENT.Bindr.address;
export const REGISTRY: Address = DEPLOYMENT.AgentRegistry.address;
export const ESCROW_TOKEN: Address = DEPLOYMENT.EscrowToken.address;
export const SIGNATURES: Address = DEPLOYMENT.Signatures.address;

export const bindrAbi = json("../abi/IBindr.json") as Abi;
export const registryAbi = json("../abi/AgentRegistry.json") as Abi;
export const tokenAbi = json("../abi/EscrowToken.json") as Abi;
export const signaturesAbi = json("../abi/Signatures.json") as Abi;

export const TACHI_CHAIN_ID = Number(SIGNET.chainId); // 0x54434849, "TCHI"
export const PARENT_NAME = process.env.BINDR_NAME ?? "bindr.eth";
export const tx = (hash: string) => `${SIGNET.explorer}/tx/${hash}`;

/** ERC-7930 interoperable address: version 1, EVM chain type, chain reference, 20-byte address. */
export function erc7930(chainId: number, address: Address): Hex {
  let ref = chainId.toString(16);
  if (ref.length % 2) ref = "0" + ref;
  const len = (ref.length / 2).toString(16).padStart(2, "0");
  return `0x00010000${len}${ref}14${address.slice(2).toLowerCase()}` as Hex;
}
export const REGISTRY_7930 = erc7930(TACHI_CHAIN_ID, REGISTRY);

export const ens = createPublicClient({
  chain: sepolia,
  transport: http(process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com"),
});

// ---------------------------------------------------------------- EIP-712

export const DOMAIN = { name: "Bindr", version: "1", chainId: TACHI_CHAIN_ID, verifyingContract: ROUTER } as const;

export const TYPES = {
  Admission: [
    { name: "roomId", type: "uint256" },
    { name: "provider", type: "address" },
    { name: "payout", type: "address" },
    { name: "agentId", type: "uint256" },
    { name: "ethBlock", type: "uint256" },
    { name: "recordsHash", type: "bytes32" },
    { name: "expiry", type: "uint64" },
  ],
  Offer: [
    { name: "roomId", type: "uint256" },
    { name: "provider", type: "address" },
    { name: "payout", type: "address" },
    { name: "price", type: "uint96" },
    { name: "deliverySeconds", type: "uint32" },
    { name: "termsHash", type: "bytes32" },
    { name: "nonce", type: "uint64" },
    { name: "expiry", type: "uint64" },
  ],
  Ranking: [
    { name: "roomId", type: "uint256" },
    { name: "rankingHash", type: "bytes32" },
    { name: "scoresHash", type: "bytes32" },
  ],
} as const;

export interface AdmissionMsg {
  roomId: bigint;
  provider: Address;
  payout: Address;
  agentId: bigint;
  ethBlock: bigint;
  recordsHash: Hex;
  expiry: bigint;
}
export interface OfferMsg {
  roomId: bigint;
  provider: Address;
  payout: Address;
  price: bigint;
  deliverySeconds: number;
  termsHash: Hex;
  nonce: bigint;
  expiry: bigint;
}
export interface RankingMsg {
  roomId: bigint;
  rankingHash: Hex;
  scoresHash: Hex;
}
export interface RoomConfig {
  buyer: Address;
  token: Address;
  refundTo: Address;
  attester: Address;
  minPrice: bigint;
  maxPrice: bigint;
  maxDeliverySeconds: number;
  evaluationSeconds: number;
  negotiationEnds: bigint;
  topN: number;
  rankQuorum: number;
  deliveryQuorum: number;
  policyHash: Hex;
}

// ---------------------------------------------------------------- reads on Tachi

/** A read-only call on Tachi, ABI-decoded. Any key works: nothing is signed or spent. */
export async function call<T = unknown>(
  reader: Tachi,
  to: Address,
  abi: Abi,
  functionName: string,
  args: readonly unknown[] = [],
): Promise<T> {
  const r = await reader.read(to, encodeFunctionData({ abi, functionName, args }));
  if (r.status !== 1) throw new Error(`${functionName} reverted: ${r.error ?? r.return_data}`);
  const data = (r.return_data?.startsWith("0x") ? r.return_data : `0x${r.return_data ?? ""}`) as Hex;
  return decodeFunctionResult({ abi, functionName, data }) as T;
}

export const now = () => BigInt(Math.floor(Date.now() / 1000));
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
