import { addr, TACHI_CHAIN_ID } from "../chain";
import type { Address, Hex } from "viem";

export const DOMAIN = { name: "Bindr", version: "1", chainId: TACHI_CHAIN_ID, verifyingContract: addr("Bindr") } as const;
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
