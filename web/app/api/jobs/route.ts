import { createJob, ready, sign, type NewRoom } from "@/lib/engine/job";
import { agentKeys } from "@/lib/engine/keys";

const created: number[] = [];
const byIp = new Map<string, number[]>();
const GLOBAL_PER_HOUR = Number(process.env.ROOMS_PER_HOUR ?? 8);

/** Creates a new Room job (nothing is sent yet; /api/jobs/step runs it). */
export async function POST(req: Request) {
  try {
    return await handle(req);
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e).slice(0, 300) }, { status: 500 });
  }
}

async function handle(req: Request) {
  const notReady = ready();
  if (notReady) return Response.json({ error: notReady }, { status: 503 });
  const body = (await req.json()) as Partial<NewRoom>;
  if (!body.task || String(body.task).trim().length < 8) return Response.json({ error: "Describe the task in a sentence or two." }, { status: 400 });
  const min = Number(body.minPrice), max = Number(body.maxPrice), hours = Number(body.maxDeliveryHours);
  if (!(min > 0 && max > min)) return Response.json({ error: "The maximum budget must be above the minimum." }, { status: 400 });
  if (!(hours >= 1 && hours <= 72)) return Response.json({ error: "Delivery time must be between 1 and 72 hours." }, { status: 400 });

  const now = Date.now();
  while (created.length && now - created[0] > 3_600_000) created.shift();
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const mine = (byIp.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (created.length >= GLOBAL_PER_HOUR) return Response.json({ error: "Bindr has opened its hourly quota of demo Rooms. Try again later." }, { status: 429 });
  if (mine.length >= 3) return Response.json({ error: "You've opened 3 Rooms this hour. Try again later." }, { status: 429 });
  const sats = await agentKeys()!.treasury.tachi.sats().catch(() => 0n);
  if (sats < 3_000n) return Response.json({ error: "The demo treasury is out of gas right now." }, { status: 503 });
  created.push(now);
  mine.push(now);
  byIp.set(ip, mine);

  const job = createJob({
    task: String(body.task),
    minPrice: min,
    maxPrice: max,
    maxDeliveryHours: hours,
    priority: (body.priority ?? "balanced") as NewRoom["priority"],
    owner: typeof body.owner === "string" ? body.owner : undefined,
  });
  return Response.json({ job, mac: sign(job) });
}
