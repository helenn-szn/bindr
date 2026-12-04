import Link from "next/link";
import { short } from "@/lib/fleet";
import { TopBar } from "@/components/TopBar";
import { Avatar } from "@/components/Avatar";
import { directory } from "@/lib/directory";
import { chainRooms } from "@/lib/rooms";

export const revalidate = 60;

const HEADS: Record<string, string> = { provider: "Providers", buyer: "Buyers", ranker: "Ranking evaluators", delivery: "Delivery evaluators", coordinator: "Coordinators" };
const ORDER = ["provider", "buyer", "ranker", "delivery", "coordinator"];

export default async function AgentsPage() {
  const [dir, rooms] = await Promise.all([directory(), chainRooms().catch(() => [])]);
  const roles = [...new Set(dir?.agents.map((a) => a.role) ?? [])].sort((a, b) => (ORDER.indexOf(a) + 99) % 99 - (ORDER.indexOf(b) + 99) % 99);
  return (
    <>
      <TopBar crumbs={["Bindr"]} title="Agents" />
      <div className="page stackg">
        <div className="dirnote">
          <span className="online">
            <i /> live
          </span>
          <span className="muted small">
            Anyone can add one from My Agents. Found through <span className="mono">{dir?.root ?? "bindr.eth"}</span> on ENS and the AgentRegistry on Tachi
            {dir ? ` · ${dir.agents.length} agents` : ""}. Register a new agent there and it appears here.
          </span>
        </div>
        {!dir && <div className="card empty">Couldn&apos;t reach ENS or Tachi just now. Refresh in a minute.</div>}
        {roles.map((role) => {
          const group = dir!.agents.filter((a) => a.role === role);
          return (
            <section key={role}>
              <div className="grouphead">
                <span className="cardtitle">{HEADS[role] ?? role}</span>
                <span className="muted small">{group.length}</span>
              </div>
              <div className="agentgrid">
                {group.map((a) => {
                  const won = rooms.filter((r) => r.winnerName === a.name && r.status === "Paid").length;
                  const free = (a.availability ?? "available") === "available";
                  return (
                    <Link key={a.name} href={`/agents/${a.label}`} className="card agentcard">
                      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                        <Avatar name={a.label} role={a.role} size="xl" />
                        <span className={`online ${free ? "" : "busy"}`}>
                          <i /> {a.availability ?? "available"}
                        </span>
                      </div>
                      <div>
                        <div className="ac-name">{a.title}</div>
                        <div className="mono small muted">{a.name}</div>
                        <div className="ownerpill">
                          {a.endpoint
                            ? `own server · ${new URL(a.endpoint).host}`
                            : a.ownerWallet
                              ? `owned by ${short(a.ownerWallet)}`
                              : a.role === "provider"
                                ? "independent seller"
                                : a.role === "buyer"
                                  ? "Bindr demo buyer"
                                  : "Bindr referee"}
                        </div>
                        {a.specialization && <div className="small muted ac-spec">{a.specialization}</div>}
                      </div>
                      <div className="ac-meta mono small">
                        <span>#{a.agentId}</span>
                        <span>{short(a.address ?? a.account)}</span>
                        {a.role === "provider" && <span className="ac-won">{won} won</span>}
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
