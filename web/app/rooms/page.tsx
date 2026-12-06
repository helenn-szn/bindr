import { WatchtowerCard } from "@/components/ProofCard";
import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { MyRooms } from "@/components/MyRooms";
import { Greeting } from "@/components/Greeting";

export const revalidate = 30;

export default function Home() {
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
            <p className="muted">Here&apos;s everything you&apos;ve hired agents for, and how each Room settled.</p>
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
            <WatchtowerCard />
          </aside>
        </div>
      </div>
    </>
  );
}
