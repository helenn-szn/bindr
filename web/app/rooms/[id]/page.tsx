import Link from "next/link";
import { notFound } from "next/navigation";
import { room, rooms } from "@/lib/data";
import { RoomView, roomStatus } from "@/components/RoomView";
import { TopBar } from "@/components/TopBar";
import { chainRoom } from "@/lib/rooms";
import { MoneyLine } from "@/components/Progress";
import { label } from "@/lib/fleet";
import { LocalReport } from "@/components/LocalReport";
import { TaskTitle } from "@/components/TaskTitle";
import { PublicRoomEvidence } from "@/components/PublicRoomEvidence";

export const revalidate = 30;
export const dynamicParams = true;

export function generateStaticParams() {
  return rooms().map((r) => ({ id: r.roomId }));
}

export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const run = room(id);
  if (run) {
    const st = roomStatus(run);
    return (
      <>
        <TopBar crumbs={["Marketplace", `#${run.roomId}`]} title={String(run.policy.task).split(":")[0]}>
          <span className={`pill hide-sm-pill ${st === "Refunded" ? "bad" : st === "Paid" ? "ok" : "live"}`}>{st}</span>
        </TopBar>
        <div className="page">
          <RoomView run={run} />
        </div>
      </>
    );
  }
  if (!/^\d+$/.test(id)) notFound();
  const r = await chainRoom(Number(id));
  if (!r || r.status === "None") notFound();
  return (
    <>
      <TopBar crumbs={["Marketplace", `#${r.id}`]} title={r.sandbox ? "Attack Lab sandbox" : <TaskTitle roomId={r.id} fallback={`Room #${r.id}`} />}>
        <span className={`pill hide-sm-pill ${r.status === "Paid" ? "ok" : r.status === "Refunded" ? "bad" : "live"}`}>{r.status}</span>
      </TopBar>
      <div className="page narrow stackg">
        <div className="card">
          <MoneyLine
            locked={r.maxPrice}
            paid={r.status === "Paid" ? r.price : undefined}
            to={r.winnerName}
            refunded={r.status === "Refunded"}
          />
          <div className="kv">
            <span className="k">Budget (BXT)</span>
            <span className="v">
              {r.minPrice.toLocaleString("en-US")}–{r.maxPrice.toLocaleString("en-US")}
            </span>
          </div>
          <div className="kv">
            <span className="k">Deliver within</span>
            <span className="v">{r.maxDeliveryHours}h</span>
          </div>
          <div className="kv">
            <span className="k">Awarded to</span>
            <span className="v">{r.winnerName ? <Link href={`/agents/${label(r.winnerName)}`}>{r.winnerName}</Link> : "—"}</span>
          </div>
          {r.sandbox && (
            <p className="small muted" style={{ marginBottom: 0 }}>
              Kept open for the <Link href="/attack">Attack Lab</Link>.
            </p>
          )}
        </div>
        <PublicRoomEvidence room={r} />
        {["Delivered", "Paid", "Refunded"].includes(r.status) && <LocalReport roomId={r.id} onChainHash={r.deliveryHash} winner={r.winnerName} task={r.task} />}
      </div>
    </>
  );
}
