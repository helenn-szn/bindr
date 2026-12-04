import Link from "next/link";
import { notFound } from "next/navigation";
import type { Abi } from "viem";
import { agents, registryAbi, rooms } from "@/lib/data";
import { EXPLORER, addr, ensProfile, tachiCall } from "@/lib/chain";
import { short } from "@/lib/fleet";
import { byRole, directory, findAgent } from "@/lib/directory";
import { TopBar } from "@/components/TopBar";

export const revalidate = 60; // ENS and reputation are read live, refreshed at most once a minute

export default async function AgentPage({ params }: { params: Promise<{ label: string }> }) {
  const { label } = await params;
  // Found live: bindr.eth → AgentRegistry on Tachi → this agent's ENS records. Setup state is only a fallback if both are down.
  const dir = await directory();
  const live = findAgent(dir, label);
  const saved = agents()[label];
  const st = live ? { name: live.name, agentId: live.agentId, address: live.address ?? live.account } : saved;
  if (!st) notFound();
  const meta = live ? { title: live.title, role: live.role } : { title: label, role: "agent" };
  const profile = await ensProfile(st.name, st.agentId).catch(() => null);
  const deliveryEvaluator = byRole(dir, "delivery")[0]?.address ?? agents().delivery?.address;
  let registry: { owner: string; account: string; name: string } | null = null;
  let rep: { n: number; avg: number } | null = null;
  if (st.agentId) {
    try {
      const [owner, account, name] = await tachiCall<[string, string, string]>(addr("AgentRegistry"), registryAbi() as Abi, "agent", [BigInt(st.agentId)]);
      registry = { owner, account, name };
      if (deliveryEvaluator) {
        const [n, avg] = await tachiCall<[bigint, bigint]>(addr("AgentRegistry"), registryAbi() as Abi, "trustedScore", [BigInt(st.agentId), [deliveryEvaluator]]);
        rep = { n: Number(n), avg: Number(avg) };
      }
    } catch {
      /* Tachi unreachable: show ENS only */
    }
  }
  const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
  const history = rooms().filter((r) => r.admissions.some((a) => a.name === st.name) || r.result?.winner === st.name);

  const ok = (b: boolean, known: boolean) =>
    known ? <span className={`pill ${b ? "ok" : "bad"}`}>{b ? "✓" : "✕"}</span> : <span className="pill">…</span>;
  return (
    <>
      <TopBar crumbs={["Agents"]} title={st.name}>
        <span className="pill">{meta?.role}</span>
      </TopBar>
      <div className="page">
        <div className="cols">
          <div className="stack">
            <section>
              <div className="card">
                <h3>Identity</h3>
                <div className="kv">
                  <span>
                    {ok(profile?.ensip25 === "1", !!profile)} ENS → AgentRegistry (ENSIP-25)
                  </span>
                  <span className="v">{profile ? profile.ensip25 ?? "missing" : "loading"}</span>
                </div>
                <div className="kv">
                  <span>
                    {ok(same(registry?.name, st.name), !!registry)} AgentRegistry #{st.agentId} → ENS name
                  </span>
                  <span className="v">{registry?.name ?? "—"}</span>
                </div>
                <div className="kv">
                  <span>
                    {ok(same(registry?.account, profile?.address) && same(registry?.owner, profile?.address), !!registry && !!profile)} ENS address controls the entry
                  </span>
                  <span className="v">{short(registry?.owner)}</span>
                </div>
                <p className="mono muted" style={{ margin: "10px 0 0" }}>{profile?.registryKey}</p>
              </div>
            </section>

            <section>
              <div className="card flush">
                <div className="cardhead">ENS records</div>
                <table>
                  <tbody>
                    {Object.entries(profile?.records ?? {}).map(([k, v]) => (
                      <tr key={k}>
                        <td className="mono" style={{ color: "var(--blue)", whiteSpace: "nowrap", width: 1 }}>{k}</td>
                        <td style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{v}</td>
                      </tr>
                    ))}
                    {!profile && (
                      <tr>
                        <td className="muted">ENS could not be reached just now. Refresh in a minute.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <aside className="rail">
            <div className="card stat">
              <div className="k">Trusted reputation</div>
              <div className="v">{rep ? (rep.n ? `${rep.avg}/100` : "new") : "—"}</div>
              <div className="k" style={{ marginTop: 6, textTransform: "none", letterSpacing: 0 }}>
                {rep?.n ? `${rep.n} ratings from ${byRole(dir, "delivery")[0]?.name ?? "the delivery evaluator"}` : "no trusted ratings yet"}
              </div>
            </div>
            <div className="card">
              <h3>{meta?.title}</h3>
              <div className="kv">
                <span className="k">Role</span>
                <span className="v">{meta?.role}</span>
              </div>
              <div className="kv">
                <span className="k">Owner</span>
                <span className="v">{live?.ownerWallet ? short(live.ownerWallet) : "Bindr"}</span>
              </div>
              <div className="kv">
                <span className="k">Address</span>
                <span className="v">{short(profile?.address ?? st.address)}</span>
              </div>
              <div className="kv">
                <span className="k">Registry id</span>
                <a className="v" href={`${EXPLORER}/address/${addr("AgentRegistry")}`}>#{st.agentId ?? "—"}</a>
              </div>
              <div className="kv">
                <span className="k">Agent card</span>
                <a className="v" href={`/api/agents/${label}/a2a`}>a2a ↗</a>
              </div>
            </div>
            <div className="card">
              <h3>Rooms</h3>
              <div className="row">
                {history.length ? (
                  history.map((r) => (
                    <Link key={r.roomId} className={`pill ${r.result?.winner === st.name ? "ok" : ""}`} href={`/rooms/${r.roomId}`}>
                      Room {r.roomId}
                      {r.result?.winner === st.name ? " · won" : ""}
                    </Link>
                  ))
                ) : (
                  <span className="muted">No Rooms yet.</span>
                )}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}
