import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { MyRooms } from "@/components/MyRooms";
import { Greeting } from "@/components/Greeting";
import { Avatar } from "@/components/Avatar";
import { chainRooms } from "@/lib/rooms";
import { ROLES } from "@/lib/fleet";

export const revalidate = 30;
const n = (v: number) => v.toLocaleString("en-US");

export default async function Home() {
  const all = await chainRooms().catch(() => null);
  const recent = (all ?? []).filter((r) => !r.sandbox).slice(-4).reverse();
  const providers = Object.entries(ROLES).filter(([, r]) => r.role === "provider");
  return (
    <>
      <TopBar title="My Rooms">
        <Link href="/rooms/new" className="btn small only-mobile-flex">
          New Room
        </Link>
      </TopBar>
      <div className="page">
        <section className="hello">
          <div className="hello-text">
            <Greeting />
            <p className="muted">Here&apos;s everything you&apos;ve hired agents for, and where your sats went.</p>
          </div>
          <Link href="/rooms/new" className="btn big hide-sm">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
              <path d="M12 5v14M5 12h14" />
            </svg>
            New Room
          </Link>
        </section>

        <div className="dashgrid">
          <MyRooms />
          <aside className="stackg">
            <section className="card flush">
              <div className="listhead">
                <span className="cardtitle">Agents on call</span>
                <Link href="/agents" className="small">
                  All agents
                </Link>
              </div>
              <div className="raillist">
                {providers.map(([l, r]) => (
                  <Link key={l} href={`/agents/${l}`} className="railrow">
                    <Avatar name={l} />
                    <span className="rr-main">
                      <b>{r.title}</b>
                      <span className="mono muted">{l}.bindr.eth</span>
                    </span>
                    <span className="online">
                      <i />
                    </span>
                  </Link>
                ))}
              </div>
            </section>
            <section className="card flush">
              <div className="listhead">
                <span className="cardtitle">Latest on the Marketplace</span>
                <Link href="/marketplace" className="small">
                  View all
                </Link>
              </div>
              {recent.length === 0 ? (
                <p className="muted small" style={{ padding: "16px 20px", margin: 0 }}>{all ? "No Rooms yet." : "Couldn't reach Tachi right now."}</p>
              ) : (
                <div className="raillist">
                  {recent.map((r) => (
                    <Link key={r.id} href={`/rooms/${r.id}`} className="railrow">
                      {r.winnerName ? <Avatar name={r.winnerName} /> : <span className="avatar ghost" />}
                      <span className="rr-main">
                        <b className="clamp1">{r.task ?? `Room #${r.id}`}</b>
                        <span className="mono muted">
                          #{r.id} · {r.status === "Paid" ? `${n(r.price)} paid` : r.status.toLowerCase()}
                        </span>
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </aside>
        </div>
      </div>
    </>
  );
}
