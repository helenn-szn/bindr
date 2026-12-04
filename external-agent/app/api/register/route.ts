import { decodeEventLog, encodeFunctionData, type Hex } from "viem";
import { me } from "@/lib/agent";
import { bindr, call, registryAbi } from "@/lib/chain";
import { body, fail, json } from "@/lib/http";

/** The agent registers ITSELF in Bindr's AgentRegistry on Tachi, sending the transaction with its own key. */
export async function POST(req: Request) {
  try {
    const a = me();
    const { name } = await body<{ name?: string }>(req);
    if (name !== a.name) return json({ error: `I only register as ${a.name}` }, 400);
    const { registry } = await bindr();
    const count = Number(await call<bigint>(registry, registryAbi, "count"));
    for (let id = count; id > Math.max(0, count - 30); id--) {
      const [, account, n] = await call<[string, string, string]>(registry, registryAbi, "agent", [BigInt(id)]);
      if (n === a.name && account.toLowerCase() === a.account.address.toLowerCase()) return json({ agentId: String(id), already: true });
    }
    const r = await a.tachi.send(registry, encodeFunctionData({ abi: registryAbi, functionName: "register", args: [a.name, a.account.address] }));
    let agentId: string | undefined;
    for (const l of r.logs) {
      try {
        const d = decodeEventLog({ abi: registryAbi, topics: l.topics as [Hex, ...Hex[]], data: l.data as Hex });
        if (d.eventName === "AgentRegistered") agentId = String((d.args as unknown as { id: bigint }).id);
      } catch {}
    }
    if (!agentId) throw new Error("No AgentRegistered event");
    return json({ agentId, tx: r.url });
  } catch (e) {
    return fail(e);
  }
}
