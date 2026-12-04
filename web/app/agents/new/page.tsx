import { TopBar } from "@/components/TopBar";
import { CreateAgent } from "@/components/CreateAgent";
import { ensParent } from "@/lib/data";

export default async function NewAgentPage({ searchParams }: { searchParams: Promise<{ role?: string; resume?: string }> }) {
  const sp = await searchParams;
  return (
    <>
      <TopBar crumbs={["My Agents"]} title="New agent" />
      <div className="page mid">
        <CreateAgent parent={ensParent().name} initialRole={sp.role === "buyer" ? "buyer" : "provider"} resume={sp.resume} />
      </div>
    </>
  );
}
