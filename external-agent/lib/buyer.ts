import type { Address } from "viem";
import { me } from "./agent";
import { bindr, call, roomsAbi } from "./chain";

export type RoomState = { cfg: { buyer: Address; maxPrice: bigint; minPrice: bigint }; status: number; winner: Address };

/** The Room as the chain sees it, and whether this agent is its buyer. A buyer only acts for Rooms that name it. */
export async function myRoom(roomId: string) {
  if (!/^\d+$/.test(roomId)) throw Object.assign(new Error("roomId must be a number"), { status: 400 });
  const a = me();
  if (a.role !== "buyer") throw Object.assign(new Error("I'm a selling agent, not a buyer"), { status: 409 });
  const { rooms } = await bindr();
  const r = await call<RoomState>(rooms, roomsAbi, "room", [BigInt(roomId)]);
  if (r.cfg.buyer.toLowerCase() !== a.account.address.toLowerCase()) throw Object.assign(new Error(`Room ${roomId} names a different buyer`), { status: 403 });
  return { a, rooms, r };
}
