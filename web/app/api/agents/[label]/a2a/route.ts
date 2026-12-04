import { agents } from "@/lib/data";
import { directory, findAgent } from "@/lib/directory";
import { addr, ensProfile, erc7930, TACHI_CHAIN_ID } from "@/lib/chain";

export const revalidate = 60;

/** A2A-style agent card. The agent's ENS record agent-endpoint[a2a] points here. */
export async function GET(req: Request, { params }: { params: Promise<{ label: string }> }) {
  const { label } = await params;
  const dir = await directory();
  const live = findAgent(dir, label);
  const st = live ? { name: live.name, agentId: live.agentId, address: live.address ?? live.account } : agents()[label];
  if (!st) return Response.json({ error: "unknown agent" }, { status: 404 });
  const p = await ensProfile(st.name, st.agentId).catch(() => null);
  const origin = new URL(req.url).origin;
  return Response.json({
    name: st.name,
    description: p?.records.description ?? p?.records["agent-context"]?.split("\n")[0]?.replace(/^#\s*/, ""),
    url: `${origin}/agents/${label}`,
    version: "1.0",
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ["text"],
    defaultOutputModes: ["text"],
    skills: p?.records["bindr.service"]
      ? [{ id: p.records["bindr.service"], name: p.records["bindr.specialization"] ?? p.records["bindr.service"], tags: [p.records["bindr.role"] ?? "agent"] }]
      : [],
    identity: {
      ens: st.name,
      address: p?.address ?? st.address,
      registry: erc7930(TACHI_CHAIN_ID, dir?.registry ?? addr("AgentRegistry")),
      agentId: st.agentId,
    },
    hiring: { protocol: "bindr-room/v1", rooms: erc7930(TACHI_CHAIN_ID, addr("Bindr")), network: "tachi-signet" },
  });
}
