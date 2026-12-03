import Link from "next/link";
import { agents, rooms } from "@/lib/data";
import { ROLES, short } from "@/lib/fleet";
import { TopBar } from "@/components/TopBar";
import { Avatar } from "@/components/Avatar";

export default function AgentsPage() {
  const all = agents();
  const runs = rooms();
  return (
    <>
      <TopBar crumbs={["NovaDAO"]} title="Agents" />
      <div className="page">
        <div className="card flush">
          <div className="cardhead">
            Directory <span className="pill">{Object.keys(ROLES).length}</span>
          </div>
          <table>
            <thead>
              <tr>
                <th>ENS name</th>
                <th>Role</th>
                <th className="hide-sm">Registry id</th>
                <th className="hide-sm">Address</th>
                <th>Rooms won</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(ROLES).map(([l, r]) => {
                const a = all[l];
                const won = runs.filter((x) => x.result?.winner === a?.name).length;
                return (
                  <tr key={l}>
                    <td>
                      <Link href={`/agents/${l}`} className="plain agent">
                        <Avatar name={l} role={r.role} />
                        <span>
                          {a?.name ?? `${l}.bindr.eth`}
                          <div className="muted small">{r.title}</div>
                        </span>
                      </Link>
                    </td>
                    <td>
                      <span className="pill">{r.role}</span>
                    </td>
                    <td className="num hide-sm">#{a?.agentId ?? "—"}</td>
                    <td className="num hide-sm">{short(a?.address)}</td>
                    <td className="num">{r.role === "provider" ? won : "—"}</td>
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
