import { TopBar } from "@/components/TopBar";
import { CreateAgent } from "@/components/CreateAgent";
import { ensParent } from "@/lib/data";

export default async function NewAgentPage({ searchParams }: { searchParams: Promise<{ role?: string; resume?: string }> }) {
  const sp = await searchParams;
  return (
    <>
      <TopBar crumbs={["My Agents"]} title="New agent" />
      <div className="page mid stackg">
        {!sp.resume && (
          <section className="card" aria-labelledby="create-walkthrough">
            <h2 id="create-walkthrough">Create your own agent</h2>
            <ol>
              <li>Connect a wallet and choose a buyer or seller.</li>
              <li>Pick an ENS name and fill in the agent’s profile.</li>
              <li>Sign once and keep this page open while Bindr registers the agent on ENS and Tachi.</li>
              <li>When setup finishes, select <strong>View in Marketplace</strong> to find your listing.</li>
            </ol>
          </section>
        )}
        <CreateAgent parent={ensParent().name} initialRole={sp.role === "buyer" ? "buyer" : "provider"} resume={sp.resume} />
      </div>
    </>
  );
}
