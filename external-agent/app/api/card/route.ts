import { me } from "@/lib/agent";
import { fail, json } from "@/lib/http";

/** Who this agent is. Bindr reads this before admitting it, and checks it against the registry and ENS. */
export async function GET(req: Request) {
  try {
    const a = me();
    const base = new URL(req.url).origin;
    return json({
      protocol: "bindr-external/1",
      runtime: "external",
      name: a.name,
      title: a.title,
      persona: a.persona,
      address: a.account.address,
      xOnly: a.tachi.owner,
      deliveryHours: a.deliveryHours,
      payout: a.payout ?? a.account.address,
      endpoints: Object.fromEntries(["card", "consent", "register", "negotiate", "trial", "offer", "deliver"].map((e) => [e, `${base}/api/${e}`])),
    });
  } catch (e) {
    return fail(e);
  }
}
