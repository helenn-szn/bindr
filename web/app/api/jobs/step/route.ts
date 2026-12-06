import { advance, sign, verify, type Job } from "@/lib/engine/job";

export const maxDuration = 300;

/** Runs the next step of a Room job. The job travels with the client, signed by the server. */
export async function POST(req: Request) {
  try {
    return await handle(req);
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e).slice(0, 300) }, { status: 500 });
  }
}

async function handle(req: Request) {
  const { job, mac, retryAdmission } = (await req.json()) as { job: Job; mac: string; retryAdmission?: boolean };
  if (!job || !verify(job, mac)) return Response.json({ error: "This Room's state was changed outside Bindr." }, { status: 400 });
  const next = await advance(job, retryAdmission === true);
  return Response.json({ job: next, mac: sign(next) });
}
