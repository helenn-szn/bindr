import { isAddress } from "viem";
import { chainRooms } from "@/lib/rooms";

/** Rooms whose refunds go to this wallet: the Rooms it opened. Read from the contract. */
export async function GET(req: Request) {
  const a = new URL(req.url).searchParams.get("address") ?? "";
  if (!isAddress(a)) return Response.json({ error: "bad address" }, { status: 400 });
  const all = await chainRooms().catch(() => []);
  return Response.json({ rooms: all.filter((r) => r.refundTo.toLowerCase() === a.toLowerCase()) });
}
