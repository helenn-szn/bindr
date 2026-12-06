import type { Abi } from "viem";
import { addr, tachiCall } from "./chain";
import { agents, bindrAbi, rooms as runs, sandbox } from "./data";
import { directory, nameFor, type Directory } from "./directory";

export const STATUS = ["None", "Open", "Awarded", "Delivered", "Paid", "Refunded"] as const;
export type ChainRoom = {
  id: string;
  status: (typeof STATUS)[number];
  buyer: string;
  refundTo: string;
  escrowToken: string;
  winner: string | null;
  winnerName: string | null;
  price: number;
  maxPrice: number;
  minPrice: number;
  maxDeliveryHours: number;
  task: string | null;
  sandbox: boolean;
  /** keccak256 of the delivered report, once the winner delivers. */
  deliveryHash: string | null;
};

export function nameOf(address?: string | null) {
  if (!address || /^0x0+$/.test(address)) return null;
  const hit = Object.values(agents()).find((a) => a.address.toLowerCase() === address.toLowerCase());
  return hit?.name ?? null;
}

type RawRoom = {
  cfg: { buyer: string; refundTo: string; token: string; minPrice: bigint; maxPrice: bigint; maxDeliverySeconds: number };
  status: number;
  winner: string;
  price: bigint;
  deliveryHash: string;
};

export async function chainRoom(id: number, dir?: Directory | null): Promise<ChainRoom | null> {
  try {
    const r = await tachiCall<RawRoom>(addr("Bindr"), bindrAbi() as Abi, "room", [BigInt(id)]);
    const run = runs().find((x) => Number(x.roomId) === id);
    const winner = /^0x0+$/.test(r.winner) ? null : r.winner;
    return {
      id: String(id),
      status: STATUS[r.status] ?? "None",
      buyer: r.cfg.buyer,
      refundTo: r.cfg.refundTo,
      escrowToken: r.cfg.token,
      winner,
      winnerName: nameFor(dir === undefined ? await directory() : dir, winner) ?? nameOf(winner),
      price: Number(r.price),
      maxPrice: Number(r.cfg.maxPrice),
      minPrice: Number(r.cfg.minPrice),
      maxDeliveryHours: r.cfg.maxDeliverySeconds / 3600,
      task: run ? String(run.policy.task) : null,
      sandbox: sandbox()?.roomId === String(id),
      deliveryHash: r.deliveryHash && !/^0x0+$/.test(r.deliveryHash) ? r.deliveryHash : null,
    };
  } catch {
    return null;
  }
}

export async function chainRooms(): Promise<ChainRoom[]> {
  const count = Number(await tachiCall<bigint>(addr("Bindr"), bindrAbi() as Abi, "roomCount"));
  const ids = Array.from({ length: count }, (_, i) => count - i);
  const dir = await directory();
  return (await Promise.all(ids.map((id) => chainRoom(id, dir)))).filter((r): r is ChainRoom => !!r);
}
