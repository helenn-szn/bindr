import { turf } from "@/lib/research";
import { me } from "@/lib/agent";
import { fail, json } from "@/lib/http";

/** Who this agent is, and whether it sells or buys. Bindr reads this before admitting it or seating it as a Room's buyer, and checks it against the registry and ENS. */
export async function GET(req: Request) {
  try {
    const a = me();
    const base = new URL(req.url).origin;
    return json({
      protocol: "bindr-external/1",
      strictLive: true,
      runtime: "external",
      role: a.role,
      services: a.role === "provider" ? a.services : undefined,
      field: a.role === "provider" ? a.field ?? turf() : undefined,
      name: a.name,
      title: a.title,
      persona: a.persona,
      address: a.account.address,
      xOnly: a.tachi.owner,
      deliveryHours: a.deliveryHours,
      payout: a.payout ?? a.account.address,
      endpoints: Object.fromEntries(
        (a.role === "buyer" ? ["card", "consent", "register", "buy/negotiate", "buy/pay", "buy/award"] : ["card", "consent", "register", "negotiate", "trial", "offer", "deliver"]).map((e) => [
          e,
          `${base}/api/${e}`,
        ]),
      ),
    });
  } catch (e) {
    return fail(e);
  }
}
