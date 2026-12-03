import Link from "next/link";
import { rooms } from "@/lib/data";
import { TopBar } from "@/components/TopBar";
import { roomStatus } from "@/components/RoomView";
import { label } from "@/lib/fleet";
import { AgentName } from "@/components/Avatar";

const n = (v: number | string) => Number(v).toLocaleString("en-US");

export default function RoomsPage() {
  const all = rooms();
  const paid = all.filter((r) => roomStatus(r) === "Paid");
  const released = paid.reduce((t, r) => t + Number(r.result?.price ?? 0), 0);
  const returned = paid.reduce((t, r) => t + (r.policy.maxPrice - Number(r.result?.price ?? 0)), 0);
  const blocked = all.reduce((t, r) => t + r.steps.filter((s) => s.step.startsWith("Attack")).length, 0);
  return (
    <>
      <TopBar crumbs={["NovaDAO"]} title="Rooms" />
      <div className="page">
        <div className="grid g4" style={{ marginBottom: 24 }}>
          <div className="card stat">
            <div className="k">Rooms</div>
            <div className="v">{all.length}</div>
            <div className="d">{paid.length} paid · {all.length - paid.length} open</div>
          </div>
          <div className="card stat accent">
            <div className="k">Paid to providers</div>
            <div className="v">{n(released)}</div>
            <div className="d">released from escrow</div>
          </div>
          <div className="card stat">
            <div className="k">Returned to treasury</div>
            <div className="v">{n(returned)}</div>
            <div className="d">unused escrow</div>
          </div>
          <div className="card stat">
            <div className="k">Blocked awards</div>
            <div className="v" style={{ color: blocked ? "var(--bad)" : undefined }}>{blocked}</div>
            <div className="d">refused on-chain</div>
          </div>
        </div>
        <div className="card flush">
          <div className="cardhead">
            All rooms <span className="pill">{all.length}</span>
          </div>
          <table>
            <thead>
              <tr>
                <th>Room</th>
                <th className="hide-sm">Task</th>
                <th>Status</th>
                <th>Awarded to</th>
                <th className="r">Amount</th>
                <th className="r hide-sm">Offers</th>
                <th className="r hide-sm">Blocked</th>
                <th className="hide-sm">Opened</th>
              </tr>
            </thead>
            <tbody>
              {all.map((r) => {
                const st = roomStatus(r);
                const b = r.steps.filter((s) => s.step.startsWith("Attack")).length;
                return (
                  <tr key={r.roomId} >
                    <td className="num">
                      <Link href={`/rooms/${r.roomId}`}>#{r.roomId}</Link>
                    </td>
                    <td className="hide-sm">
                      <Link href={`/rooms/${r.roomId}`} className="plain">
                        {String(r.policy.task).split(":")[0]}
                      </Link>
                      <div className="muted small">{r.policy.template}</div>
                    </td>
                    <td>
                      <span className={`pill ${st === "Refunded" ? "bad" : st === "Paid" ? "ok" : ""}`}>{st}</span>
                    </td>
                    <td>
                      {r.result ? (
                        <Link href={`/agents/${label(r.result.winner)}`} className="plain">
                          <AgentName name={r.result.winner} />
                        </Link>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td className="num r">{r.result ? n(r.result.price) : "—"}</td>
                    <td className="num r hide-sm">{r.offers.length}</td>
                    <td className={`num r hide-sm ${b ? "red" : ""}`}>{b}</td>
                    <td className="num muted hide-sm">{new Date(r.startedAt).toISOString().slice(0, 16).replace("T", " ")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
