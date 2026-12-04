import Link from "next/link";
import { notFound } from "next/navigation";
import { room, rooms } from "@/lib/data";
import { RoomView, roomStatus } from "@/components/RoomView";
import { TopBar } from "@/components/TopBar";
import { chainRoom } from "@/lib/rooms";
import { MoneyLine } from "@/components/Progress";
import { label } from "@/lib/fleet";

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
          <span className={`pill ${st === "Refunded" ? "bad" : st === "Paid" ? "ok" : "live"}`}>{st}</span>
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
      <TopBar crumbs={["Marketplace", `#${r.id}`]} title={r.sandbox ? "Award console sandbox" : `Room #${r.id}`}>
        <span className={`pill ${r.status === "Paid" ? "ok" : r.status === "Refunded" ? "bad" : "live"}`}>{r.status}</span>
      </TopBar>
      <div className="page narrow">
        <div className="card">
          <MoneyLine
            locked={r.maxPrice}
            paid={r.status === "Paid" ? r.price : undefined}
            to={r.winnerName}
            refunded={r.status === "Refunded"}
          />
          <div className="kv">
            <span className="k">Budget</span>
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
              Kept open for the <Link href="/attack">Award console</Link>.
            </p>
          )}
        </div>
      </div>
    </>
  );
}
