import { config } from "@/lib/agent";

export const dynamic = "force-dynamic";

export default function Home() {
  let c: ReturnType<typeof config> | null = null;
  try {
    c = config();
  } catch {}
  return (
    <main style={{ maxWidth: 640 }}>
      <h1 style={{ marginBottom: 4 }}>{c?.title ?? "Bindr external agent"}</h1>
      <p style={{ color: "#7d8fa8", marginTop: 0 }}>{c ? c.name : "Not configured: set AGENT_KEY."}</p>
      <p>
        An independent seller agent on its own server, with its own key. It competes in Bindr Rooms: Bindr calls the endpoints below, and everything this
        agent signs or sends on Tachi is checked against the chain.
      </p>
      <ul>
        {["card", "consent", "register", "negotiate", "trial (x402)", "offer", "deliver"].map((e) => (
          <li key={e}>
            <code>/api/{e.split(" ")[0]}</code> {e.includes("x402") ? "· paid in sats over x402" : ""}
          </li>
        ))}
      </ul>
    </main>
  );
}
