import { createOnboarding, signJob, type NewAgent } from "@/lib/engine/onboard";
import { directory } from "@/lib/directory";

export const maxDuration = 60;
const created: number[] = [];

/** Starts creating an agent for a person (nothing is sent yet; /api/agents/create/step runs it). */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as NewAgent;
    const now = Date.now();
    while (created.length && now - created[0] > 3_600_000) created.shift();
    if (created.length >= Number(process.env.AGENTS_PER_HOUR ?? 6)) return Response.json({ error: "Bindr has created its hourly quota of agents. Try again later." }, { status: 429 });
    const dir = await directory();
    const owner = String(body.owner ?? "").toLowerCase();
    const theirs = (dir?.agents ?? []).filter((a) => a.ownerWallet?.toLowerCase() === owner && a.role === body.role);
    // Several agents per person (one per purpose); removed ones don't count.
    const limit = Number(process.env.AGENTS_PER_OWNER ?? 5);
    if (theirs.length >= limit)
      return Response.json({ error: `You already have ${theirs.length} ${body.role === "buyer" ? "buying" : "selling"} agents. Remove one in My Agents to add another.` }, { status: 400 });
    const r = await createOnboarding(body);
    if (typeof r === "string") return Response.json({ error: r }, { status: 400 });
    created.push(now);
    return Response.json({ job: r, mac: signJob(r) });
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e).slice(0, 300) }, { status: 500 });
  }
}
