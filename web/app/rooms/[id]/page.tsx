import { notFound } from "next/navigation";
import { room, rooms } from "@/lib/data";
import { RoomView, roomStatus } from "@/components/RoomView";
import { TopBar } from "@/components/TopBar";

export function generateStaticParams() {
  return rooms().map((r) => ({ id: r.roomId }));
}

export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const run = room(id);
  if (!run) notFound();
  const st = roomStatus(run);
  return (
    <>
      <TopBar crumbs={["Rooms", `#${run.roomId}`]} title={String(run.policy.task).split(":")[0]}>
        <span className={`pill ${st === "Refunded" ? "bad" : st === "Paid" ? "ok" : ""}`}>{st}</span>
      </TopBar>
      <div className="page">
        <RoomView run={run} />
      </div>
    </>
  );
}
