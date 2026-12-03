import { chainRoom } from "@/lib/rooms";

/** Live status of up to 20 Rooms, for "My Rooms". */
export async function GET(req: Request) {
  const ids = (new URL(req.url).searchParams.get("ids") ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 20);
  const rooms = await Promise.all(ids.map(chainRoom));
  return Response.json({ rooms: rooms.filter(Boolean) });
}
