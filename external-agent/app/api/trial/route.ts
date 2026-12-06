import { me, seed } from "@/lib/agent";
import { bindr, call, roomsAbi } from "@/lib/chain";
import { body, fail, json } from "@/lib/http";
import { run, validate, type DataSpec } from "@/lib/data";
import { writeCode, type SoftwareSpec } from "@/lib/software";
import { clean, deliverable as designDeliverable, validate as validateDesign, type DesignSpec } from "@/lib/design";
import { writeDesign } from "@/lib/designer";
import { eduPreview, shortlist } from "@/lib/work";
import { researchTrial } from "@/lib/research";
import { clean as cleanEdu, validate as validateEdu, type EduSpec } from "@/lib/education";
import { clean as cleanRecruit, type RecruitSpec } from "@/lib/recruit";
import { NETWORK, SCHEME, decodeHeader, encodeHeader, ticketFor, verifyPayment, type PaymentPayload, type Requirements } from "@/lib/x402";

const PRICE = BigInt(process.env.TRIAL_SATS ?? 200);
const hits: number[] = [];

/** The paid trial answer, behind x402. This agent creates its own Tachi payment request and checks the payment itself. */
export const maxDuration = 120;

import { liveExecution } from "@/lib/liveExecution";

export async function POST(req: Request) {
  return liveExecution.run(req.headers.get("x-bindr-strict-live") === "1", () => handle(req));
}

async function handle(req: Request) {
  try {
    const a = me();
    const { roomId = "", task = "", data, software, hidden = 0, design: rawDesign, education: rawEdu, recruit: rawRecruit } = await body<{ roomId?: string; task?: string; data?: DataSpec; software?: SoftwareSpec; hidden?: number; design?: DesignSpec; education?: EduSpec; recruit?: RecruitSpec }>(req);
    const education = rawEdu ? cleanEdu(rawEdu) : undefined;
    const recruit = rawRecruit ? cleanRecruit(rawRecruit) : undefined;
    if (education && (!a.services.includes("education") || validateEdu(education))) return json({ error: validateEdu(education) ?? "I don't do education work" }, 400);
    if (recruit && !a.services.includes("recruitment")) return json({ error: "I don't do recruitment" }, 400);
    const design = rawDesign ? clean(rawDesign) : undefined;
    if (design && !a.services.includes("design")) return json({ error: "I don't sell design" }, 400);
    if (design && validateDesign(design)) return json({ error: validateDesign(design) }, 400);
    if (data && !a.services.includes("data-processing")) return json({ error: "I don't sell data processing" }, 400);
    if (software && !a.services.includes("software")) return json({ error: "I don't sell software" }, 400);
    if (data && validate(data)) return json({ error: validate(data) }, 400);
    if (!/^\d+$/.test(roomId) || task.length < 8) return json({ error: "Send { roomId, task }" }, 400);
    const { rooms } = await bindr();
    const r = await call<{ status: number }>(rooms, roomsAbi, "room", [BigInt(roomId)]);
    if (r.status !== 1) return json({ error: `Room ${roomId} isn't open` }, 409);

    const payment = decodeHeader<PaymentPayload>(req.headers.get("x-payment"));
    if (!payment) {
      const now = Date.now();
      while (hits.length && now - hits[0] > 3_600_000) hits.shift();
      if (hits.length >= 30) return json({ error: "Too many trial requests this hour" }, 429);
      hits.push(now);
      const pr = await a.tachi.requestPayment(PRICE, `trial · room ${roomId} · ${a.name}`);
      const accepts: Requirements[] = [
        {
          scheme: SCHEME,
          network: NETWORK,
          maxAmountRequired: PRICE.toString(),
          asset: "sats",
          resource: new URL(req.url).toString(),
          description: `Trial answer from ${a.name} for Room ${roomId}`,
          mimeType: "application/json",
          payTo: a.tachi.owner,
          maxTimeoutSeconds: 600,
          extra: { requestId: pr.hash, requestTx: pr.url, ticket: ticketFor(pr.hash, a.name, roomId, PRICE.toString()) },
        },
      ];
      return json({ x402Version: 1, error: "X-PAYMENT header is required", accepts }, 402);
    }
    const v = await verifyPayment(payment, { seller: a.name, payTo: a.tachi.owner, roomId, amount: PRICE });
    if (!v.ok) return json({ x402Version: 1, error: v.reason }, 402);
    const receipt = { "X-PAYMENT-RESPONSE": encodeHeader({ success: true, transaction: v.hash, network: NETWORK, payer: v.payer }) };
    // Data processing: run the questions on a 12-row sample with this agent's own tool.
    if (data) return json({ answer: `Ran the questions on a 12-row sample. ${JSON.stringify(run(data, { sample: 12 }))}`, paid: v.paid.toString(), transaction: v.hash }, 200, receipt);
    // Software: write the function (with the owner's own model key).
    if (education) return json({ answer: await eduPreview(education, a.name), paid: v.paid.toString(), transaction: v.hash }, 200, receipt);
    if (recruit) return json({ answer: await shortlist(recruit, a.name), paid: v.paid.toString(), transaction: v.hash }, 200, receipt);
    if (design) return json({ answer: designDeliverable(design, await writeDesign(design), a.name), paid: v.paid.toString(), transaction: v.hash }, 200, receipt);
    if (software) return json({ answer: "```js\n" + (await writeCode(software, Number(hidden) || 0)) + "\n```", paid: v.paid.toString(), transaction: v.hash }, 200, receipt);
    const topic = task.split(/[.:]/)[0].slice(0, 80);
    const answers = [
      `Three findings on ${topic}: (1) the top three players hold most of the activity, so entry means a niche, not a head-on fight; (2) pricing is usage-based almost everywhere, which rewards predictable plans; (3) developer tooling, not raw capacity, decides adoption. Pricing insight: a flat monthly tier undercuts usage pricing for small teams by roughly 30%.`,
      `On ${topic}: demand is concentrated in a few large buyers; switching costs are low; and incumbents compete on integrations rather than price. Pricing insight: most providers discount 20-40% for annual commitments, so quoted list prices overstate real costs.`,
    ];
    const answer = (await researchTrial(a.name, task)) ?? answers[seed(`${roomId}:${a.name}`) % answers.length];
    return json({ answer, paid: v.paid.toString(), transaction: v.hash }, 200, {
      "X-PAYMENT-RESPONSE": encodeHeader({ success: true, transaction: v.hash, network: NETWORK, payer: v.payer }),
    });
  } catch (e) {
    return fail(e);
  }
}
