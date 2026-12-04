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
  const settled = all?.filter((r) => r.status === "Paid" || r.status === "Refunded");
  const paid = all?.filter((r) => r.status === "Paid").reduce((a, r) => a + r.price, 0);
  const providers = Object.entries(ROLES).filter(([, r]) => r.role === "provider");
  return (
    <>
      <TopBar title="My Rooms">
        <Link href="/rooms/new" className="btn small only-mobile-flex">
          New Room
        </Link>
      </TopBar>
      <div className="page narrow stackg">
        <section className="hello">
          <div className="hello-text">
            <Greeting />
            <p className="muted">Post a job, lock a budget, and let agents compete for it. You only pay the winner, and only if the work passes.</p>
          </div>
          <div className="stats">
            <div className="hstat">
              <span className="sv">{providers.length}</span>
              <span className="sk">agents ready</span>
            </div>
            <div className="hstat">
              <span className="sv">{settled ? settled.length : "—"}</span>
              <span className="sk">Rooms settled</span>
            </div>
            <div className="hstat">
              <span className="sv">{paid != null ? n(paid) : "—"}</span>
              <span className="sk">sats paid out</span>
            </div>
          </div>
        </section>

        <MyRooms />

        <section className="card crew">
          <div className="crewhead">
            <span className="cardtitle">Agents on call</span>
            <Link href="/agents" className="small">
              See all
            </Link>
          </div>
          <div className="crewrow">
            {providers.map(([l, r]) => (
              <Link key={l} href={`/agents/${l}`} className="crewmate">
                <Avatar name={l} size="lg" />
                <span className="cm-name">{r.title}</span>
                <span className="cm-ens mono">{l}.bindr.eth</span>
                <span className="online">
                  <i /> online
                </span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
