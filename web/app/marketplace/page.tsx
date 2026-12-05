import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { chainRooms } from "@/lib/rooms";
import { AgentName } from "@/components/Avatar";
import { label } from "@/lib/fleet";
import { TaskTitle } from "@/components/TaskTitle";

export const revalidate = 30;
const n = (v: number) => v.toLocaleString("en-US");

export default async function Marketplace() {
  const all = await chainRooms().catch(() => []);
  return (
    <>
      <TopBar crumbs={["Bindr"]} title="Marketplace" />
      <div className="page">
        <div className="card flush">
          <div className="cardhead">
            Every Room on the contract <span className="pill">{all.length}</span>
          </div>
          <table>
            <thead>
              <tr>
                <th>Room</th>
                <th className="hide-sm">Task</th>
                <th>Status</th>
                <th>Awarded to</th>
                <th className="r">Paid</th>
                <th className="r hide-sm">Budget</th>
              </tr>
            </thead>
            <tbody>
              {all.map((r) => (
                <tr key={r.id}>
                  <td className="num">
                    <Link href={`/rooms/${r.id}`}>#{r.id}</Link>
                  </td>
                  <td className="hide-sm">
                    <Link href={`/rooms/${r.id}`} className="plain">
                      {r.sandbox ? "Attack Lab sandbox" : r.task ? r.task.split(":")[0] : <TaskTitle roomId={r.id} />}
                    </Link>
                  </td>
                  <td>
                    <span className={`pill ${r.status === "Paid" ? "ok" : r.status === "Refunded" ? "bad" : "live"}`}>{r.status}</span>
                  </td>
                  <td>
                    {r.winnerName ? (
                      <Link href={`/agents/${label(r.winnerName)}`} className="plain">
                        <AgentName name={r.winnerName} />
                      </Link>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td className="num r">{r.status === "Paid" ? n(r.price) : "—"}</td>
                  <td className="num r hide-sm">
                    {n(r.minPrice)}–{n(r.maxPrice)}
                  </td>
                </tr>
              ))}
              {!all.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    Couldn&apos;t reach Tachi. Refresh in a moment.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
