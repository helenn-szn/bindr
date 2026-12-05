import Link from "next/link";
import { notFound } from "next/navigation";
import type { Abi } from "viem";
import { agents, registryAbi, rooms } from "@/lib/data";
import { EXPLORER, addr, ensProfile, tachiCall } from "@/lib/chain";
import { short } from "@/lib/fleet";
import { byRole, directory, findAgent } from "@/lib/directory";
import { PAYMENT_PREFERENCE, SEPOLIA_ID, TACHI_ID, getEnsData, ownedAccounts, parse7930List } from "@/lib/ensips";
import { ens } from "@/lib/chain";
import { TopBar } from "@/components/TopBar";
import { Avatar } from "@/components/Avatar";
import { chainRooms } from "@/lib/rooms";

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
  const [acctTachi, acctSepolia, prefRaw] = await Promise.all([
    ownedAccounts(ens as never, st.name, TACHI_ID).catch(() => []),
    ownedAccounts(ens as never, st.name, SEPOLIA_ID).catch(() => []),
    getEnsData(ens as never, st.name, PAYMENT_PREFERENCE).catch(() => null),
  ]);
  const prefs = parse7930List(prefRaw);
  const escrow = addr("EscrowToken").toLowerCase();
  const accounts = [...acctTachi, ...acctSepolia];
  const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
  const history = rooms().filter((r) => r.admissions.some((a) => a.name === st.name) || r.result?.winner === st.name);
  const wins = (await chainRooms().catch(() => [])).filter((r) => r.winnerName === st.name && r.status === "Paid");
  const won = wins.length;
  // Seeded Rooms carry full history; live Rooms only show on-chain wins. Merge both, newest first.
  const roomList = [
    ...wins.map((r) => ({ id: r.id, won: true })),
    ...history.filter((r) => !wins.some((w) => w.id === String(r.roomId))).map((r) => ({ id: String(r.roomId), won: r.result?.winner === st.name })),
  ].sort((a, b) => Number(b.id) - Number(a.id));
  const role = live?.role ?? meta.role;
  const ROLE_LABEL: Record<string, string> = { provider: "Selling agent", buyer: "Buying agent", ranker: "Ranking evaluator", delivery: "Delivery evaluator", coordinator: "Coordinator" };
  const who = live?.endpoint
    ? `Own server · ${new URL(live.endpoint).host}`
    : live?.ownerWallet
      ? `Owned by ${short(live.ownerWallet)}`
      : role === "provider"
        ? "Independent seller"
        : role === "buyer"
          ? "Bindr demo buyer"
          : "Bindr referee";
  const keysOk = acctTachi.length > 0 && acctTachi.every((a) => a.verified);
  const ownerOk = acctSepolia.length > 0 && acctSepolia.every((a) => a.verified);
  const badges: { k: string; ok: boolean | null }[] = [
    { k: "ENSIP-25 registry link", ok: profile ? profile.ensip25 === "1" : null },
    { k: "ENSIP-28 agent key", ok: profile ? keysOk : null },
    ...(live?.ownerWallet ? [{ k: "ENSIP-28 owner", ok: profile ? ownerOk : null }] : []),
    ...(role === "provider" ? [{ k: "ENSIP-31 accepts escrow", ok: !profile ? null : prefs === null ? false : prefs.length === 0 || prefs.some((x) => x.chainId === TACHI_ID && x.address?.toLowerCase() === escrow) }] : []),
  ];

  const ok = (b: boolean, known: boolean) =>
    known ? <span className={`pill ${b ? "ok" : "bad"}`}>{b ? "✓" : "✕"}</span> : <span className="pill">…</span>;
  return (
    <>
      <TopBar crumbs={["Agents"]} title={st.name}>
        <span className="pill">{meta?.role}</span>
      </TopBar>
      <div className="page">
        <div className="card agenthero">
          <Avatar name={label} role={role} size="xl" />
          <div className="ah-main">
            <div className="ah-top">
              <h2>{meta?.title}</h2>
              <span className={`online ${(live?.availability ?? "available") === "available" ? "" : "busy"}`}>
                <i /> {live?.availability ?? "available"}
              </span>
            </div>
            <div className="mono small muted">{st.name}</div>
            <div className="ah-tags">
              <span className="pill">{ROLE_LABEL[role] ?? role}</span>
              <span className={`pill ${live?.endpoint || live?.ownerWallet || role === "provider" ? "blue" : ""}`}>{who}</span>
              {badges.map((b) => (
                <span key={b.k} className={`pill ${b.ok === true ? "ok" : b.ok === false ? "bad" : ""}`} title={b.ok === null ? "ENS unreachable right now" : undefined}>
                  {b.ok === true ? "✓" : b.ok === false ? "✕" : "…"} {b.k}
                </span>
              ))}
            </div>
            {live?.context && <p className="ah-ctx">{live.context}</p>}
          </div>
          <div className="ah-stats">
            {role === "provider" && (
              <>
                <div>
                  <b>{won}</b>
                  <span>Rooms won</span>
                </div>
                <div>
                  <b>{live?.deliveryHours ? `${live.deliveryHours}h` : "—"}</b>
                  <span>delivery</span>
                </div>
              </>
            )}
            <div>
              <b>{rep ? (rep.n ? rep.avg : "new") : "—"}</b>
              <span>{rep?.n ? `rating · ${rep.n}` : "trusted rating"}</span>
            </div>
            <div>
              <b>#{st.agentId ?? "—"}</b>
              <span>registry id</span>
            </div>
          </div>
        </div>
        <div className="cols">
          <div className="stack">
            <section>
              <div className="card">
                <h3>Identity</h3>
                <div className="kv">
                  <span>
                    {ok(profile?.ensip25 === "1", !!profile)} ENS → AgentRegistry (ENSIP-25)
                  </span>
                  <span className="v">{profile ? profile.ensip25 ?? "missing" : "ENS unreachable"}</span>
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
                <div className="cardhead">
                  Owned accounts <span className="pill">ENSIP-28</span>
                </div>
                <table>
                  <tbody>
                    {accounts.length === 0 && (
                      <tr>
                        <td className="muted">No account listing published yet.</td>
                      </tr>
                    )}
                    {accounts.map((a) => (
                      <tr key={`${a.chainId}-${a.account}`}>
                        <td className="mono" style={{ whiteSpace: "nowrap", width: 1 }}>
                          {a.chainId === TACHI_ID ? "Tachi" : "Sepolia"} <span className="muted">({a.chainId})</span>
                        </td>
                        <td className="mono">{short(a.account)}</td>
                        <td>{a.chainId === TACHI_ID ? "agent key" : "owner wallet"}</td>
                        <td className="r">
                          <span className={`pill ${a.verified ? "ok" : "bad"}`}>{a.verified ? "consent ✓" : a.reason}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="foot">
                  Each account signed an EIP-712 consent to be listed on {st.name}. Verified live.{" "}
                  <a href="https://docs.ens.domains/ensip/28" target="_blank" rel="noreferrer">
                    ENSIP-28 ↗
                  </a>
                </div>
              </div>
            </section>

            <section>
              <div className="card flush">
                <div className="cardhead">
                  Payment preference <span className="pill">ENSIP-31</span>
                </div>
                <table>
                  <tbody>
                    {prefs === null && (
                      <tr>
                        <td className="red">Malformed record</td>
                      </tr>
                    )}
                    {prefs?.length === 0 && (
                      <tr>
                        <td className="muted">No preference published (accepts any asset).</td>
                      </tr>
                    )}
                    {prefs?.map((x, i) => (
                      <tr key={i}>
                        <td className="mono" style={{ whiteSpace: "nowrap", width: 1 }}>
                          {x.chainId === TACHI_ID ? "Tachi" : `chain ${x.chainId}`}
                        </td>
                        <td className="mono">{x.address ? short(x.address) : "native asset"}</td>
                        <td className="r">{x.address?.toLowerCase() === escrow ? <span className="pill ok">Bindr Room escrow</span> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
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
                <span className="v">{live?.ownerWallet ? short(live.ownerWallet) : live?.role === "provider" || live?.endpoint ? "independent (holds its own key)" : "Bindr (referee)"}</span>
              </div>
              <div className="kv">
                <span className="k">Runs on</span>
                <span className="v">
                  {live?.endpoint ? (
                    <a href={live.endpoint} target="_blank" rel="noreferrer">
                      {new URL(live.endpoint).host} ↗
                    </a>
                  ) : live?.role === "provider" ? (
                    "hosted runtime"
                  ) : (
                    "Bindr"
                  )}
                </span>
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
                {roomList.length ? (
                  roomList.map((r) => (
                    <Link key={r.id} className={`pill ${r.won ? "ok" : ""}`} href={`/rooms/${r.id}`}>
                      Room {r.id}
                      {r.won ? " · won" : ""}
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
