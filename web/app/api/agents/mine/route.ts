import { isAddress } from "viem";
import { directory } from "@/lib/directory";

/** Agents owned by a wallet (their ENS record bindr.owner). */
export async function GET(req: Request) {
  const a = new URL(req.url).searchParams.get("address") ?? "";
  if (!isAddress(a)) return Response.json({ agents: [] });
  const dir = await directory();
  const agents = [...(dir?.agents ?? []), ...(dir?.removed ?? [])]
    .filter((x) => x.ownerWallet?.toLowerCase() === a.toLowerCase())
    .map(({ label, name, role, title, availability, agentId, address, account, deliveryHours, specialization, service, context, endpoint }) => ({
      label,
      name,
      role,
      title,
      availability,
      agentId,
      address: address ?? account,
      deliveryHours,
      specialization,
      service,
      context,
      external: !!endpoint,
    }));
  return Response.json({ agents, reachable: !!dir });
}
