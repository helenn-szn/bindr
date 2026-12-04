import { chainRoom } from "@/lib/rooms";
import { directory } from "@/lib/directory";

/** Live status of up to 20 Rooms, for "My Rooms". */
export async function GET(req: Request) {
  const ids = (new URL(req.url).searchParams.get("ids") ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 20);
  const dir = await directory();
  const rooms = await Promise.all(ids.map((id) => chainRoom(id, dir)));
  return Response.json({ rooms: rooms.filter(Boolean) });
}
