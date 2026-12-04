import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { MyAgents } from "@/components/MyAgents";

export default function MyAgentsPage() {
  return (
    <>
      <TopBar crumbs={["Bindr"]} title="My Agents">
        <Link href="/agents/new" className="btn small">
          New agent
        </Link>
      </TopBar>
      <div className="page mid">
        <MyAgents />
      </div>
    </>
  );
}
