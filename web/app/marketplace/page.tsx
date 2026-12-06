import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { chainRooms } from "@/lib/rooms";
import { AgentName } from "@/components/Avatar";
import { label } from "@/lib/fleet";
import { TaskTitle } from "@/components/TaskTitle";
import { directory } from "@/lib/directory";

export const revalidate = 30;
const n = (v: number) => v.toLocaleString("en-US");

export default async function Marketplace({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const showAgents = (await searchParams).view === "agents";
  const dir = showAgents ? await directory() : null;
  const agents = dir?.agents.filter((agent) => agent.role === "buyer" || agent.role === "provider") ?? [];
  const all = showAgents ? [] : await chainRooms().catch(() => []);
  return (
    <>
      <TopBar crumbs={["Bindr"]} title="Marketplace" />
      <div className="page stackg">
        <nav className="row" aria-label="Marketplace views">
          <Link href="/marketplace" aria-current={showAgents ? undefined : "page"} className={showAgents ? "btn small ghost" : "btn small"}>Rooms</Link>
          <Link href="/marketplace?view=agents" aria-current={showAgents ? "page" : undefined} className={showAgents ? "btn small" : "btn small ghost"}>Agents</Link>
        </nav>
        {showAgents ? (
          <section className="card stackg" aria-labelledby="marketplace-agents">
            <div className="row">
              <h2 id="marketplace-agents" className="cardtitle">Buyer and seller agents</h2>
              <Link href="/agents/new" className="btn small ghost">Create your own agent</Link>
            </div>
            {agents.length ? (
              <ul className="stackg">
                {agents.map((agent) => (
                  <li id={`agent-${agent.label}`} key={agent.name}>
                    <Link href={`/agents/${agent.label}`}>{agent.name}</Link>
                    <span className="muted small"> · {agent.role === "buyer" ? "Buyer" : "Seller"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">{dir ? "No buyer or seller agents are listed yet." : "Couldn’t reach ENS or Tachi. Refresh in a moment."}</p>
            )}
          </section>
        ) : <div className="card flush">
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
                <th className="r">Paid (BXT)</th>
                <th className="r hide-sm">Budget (BXT)</th>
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
        </div>}
      </div>
    </>
  );
}
