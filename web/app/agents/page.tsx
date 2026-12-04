import Link from "next/link";
import { agents, rooms } from "@/lib/data";
import { ROLES, short } from "@/lib/fleet";
import { TopBar } from "@/components/TopBar";
import { Avatar } from "@/components/Avatar";

const HEADS = { provider: "Providers", buyer: "Buyer", ranker: "Ranking evaluators", delivery: "Delivery evaluator", coordinator: "Coordinator" } as const;

export default function AgentsPage() {
  const all = agents();
  const runs = rooms();
  return (
    <>
      <TopBar crumbs={["Bindr"]} title="Agents" />
      <div className="page stackg">
        {(["provider", "buyer", "ranker", "delivery", "coordinator"] as const).map((role) => {
          const group = Object.entries(ROLES).filter(([, r]) => r.role === role);
          if (!group.length) return null;
          return (
            <section key={role}>
              <div className="grouphead">
                <span className="cardtitle">{HEADS[role]}</span>
                <span className="muted small">{group.length}</span>
              </div>
              <div className="agentgrid">
                {group.map(([l, r]) => {
                  const a = all[l];
                  const won = runs.filter((x) => x.result?.winner === a?.name).length;
                  return (
                    <Link key={l} href={`/agents/${l}`} className="card agentcard">
                      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                        <Avatar name={l} role={r.role} size="xl" />
                        <span className="online">
                          <i /> online
                        </span>
                      </div>
                      <div>
                        <div className="ac-name">{r.title}</div>
                        <div className="mono small muted">{a?.name ?? `${l}.bindr.eth`}</div>
                      </div>
                      <div className="ac-meta mono small">
                        <span>#{a?.agentId ?? "—"}</span>
                        <span>{short(a?.address)}</span>
                        {r.role === "provider" && <span className="ac-won">{won} won</span>}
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
