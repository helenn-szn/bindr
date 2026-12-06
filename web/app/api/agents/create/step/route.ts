import { revalidateTag } from "next/cache";
import { advanceOnboarding, signJob, verifyJob, type Onboarding } from "@/lib/engine/onboard";

export const maxDuration = 300;

/** Runs the next step of creating an agent. The state travels with the browser, signed by the server. */
export async function POST(req: Request) {
  try {
    const { job, mac, retry } = (await req.json()) as { job: Onboarding; mac: string; retry?: boolean };
    if (!job || !verifyJob(job, mac)) return Response.json({ error: "This agent's setup state was changed outside Bindr." }, { status: 400 });
    const next = await advanceOnboarding(job, retry === true);
    if (next.stage === "done") revalidateTag("directory", { expire: 0 });
    return Response.json({ job: next, mac: signJob(next) });
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e).slice(0, 300) }, { status: 500 });
  }
}
