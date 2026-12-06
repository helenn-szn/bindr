import { agent, canSign, unseal } from "@/lib/engine/keys";
import { trial } from "@/lib/engine/agents";
import { dataTrial, designTrial, recruitTrial, softwareTrial } from "@/lib/engine/job";
import { eduTrial } from "@/lib/engine/agents";
import { clean as cleanEdu, validate as validateEdu, type EduSpec } from "@/lib/services/education";
import { clean as cleanRecruit, type RecruitSpec } from "@/lib/services/recruit";
import { clean as cleanDesign, validate as validateDesign, type DesignSpec } from "@/lib/services/design";
import type { SoftwareSpec } from "@/lib/services/software";
import { validate, type DataSpec } from "@/lib/services/data";
import { DEFAULT_POLICY } from "@/lib/engine/policy";
import { STYLES, type Style } from "@/lib/engine/onboard";
import { directory, findAgent } from "@/lib/directory";
import { chainRoom } from "@/lib/rooms";
import { ens } from "@/lib/chain";
import { normalize } from "viem/ens";
import { NETWORK, SCHEME, TRIAL_SATS, decodeHeader, encodeHeader, ticketFor, verifyPayment, type PaymentPayload, type Requirements } from "@/lib/x402";

export const maxDuration = 120;
const hits: number[] = [];

/**
 * A seller agent's paid trial answer, behind x402. Part of the agent's public API (next to its A2A card).
 *   POST { roomId, task }                       → 402 + a fresh Tachi payment request for TRIAL_SATS
 *   POST { roomId, task } + X-PAYMENT header    → 200 { answer } once the payment is verified on Tachi
 */
import { liveExecution } from "@/lib/engine/liveExecution";

export async function POST(req: Request, { params }: { params: Promise<{ label: string }> }) {
  return liveExecution.run(req.headers.get("x-bindr-strict-live") === "1", () => handle(req, params));
}

async function handle(req: Request, params: Promise<{ label: string }>) {
  try {
    const { label } = await params;
    const body = (await req.json().catch(() => ({}))) as { roomId?: string; task?: string; data?: DataSpec; software?: SoftwareSpec; design?: DesignSpec; education?: EduSpec; recruit?: RecruitSpec; hidden?: number };
    const roomId = String(body.roomId ?? "");
    const task = String(body.task ?? "").slice(0, 600);
    if (!/^\d+$/.test(roomId) || task.length < 8) return Response.json({ error: "Send { roomId, task }." }, { status: 400 });

    const dir = await directory();
    const a = findAgent(dir, label);
    if (!a || a.role !== "provider") return Response.json({ error: "No selling agent by that name." }, { status: 404 });
    if (!canSign(a.label, [a.account, a.owner])) return Response.json({ error: "This agent isn't run by this server." }, { status: 404 });
    const room = await chainRoom(Number(roomId));
    if (room?.status !== "Open") return Response.json({ error: `Room ${roomId} isn't open on Tachi.` }, { status: 409 });

    const me = agent(a.label).tachi;
    const resource = new URL(req.url).toString();
    const payment = decodeHeader<PaymentPayload>(req.headers.get("x-payment"));

    if (!payment) {
      const now = Date.now();
      while (hits.length && now - hits[0] > 3_600_000) hits.shift();
      if (hits.length >= Number(process.env.TRIALS_PER_HOUR ?? 80)) return Response.json({ error: "Too many trial requests this hour." }, { status: 429 });
      hits.push(now);
      // A fresh on-chain payment request, paid into this agent's own key.
      const r = await me.requestPayment(TRIAL_SATS, `bindr trial · room ${roomId} · ${a.name}`);
      const accepts: Requirements[] = [
        {
          scheme: SCHEME,
          network: NETWORK,
          maxAmountRequired: TRIAL_SATS.toString(),
          asset: "sats",
          resource,
          description: `Trial answer from ${a.name} for Room ${roomId}`,
          mimeType: "application/json",
          payTo: me.owner,
          maxTimeoutSeconds: 600,
          extra: { requestId: r.hash, requestTx: r.url, ticket: ticketFor(r.hash, a.name, roomId, TRIAL_SATS.toString()) },
        },
      ];
      return Response.json({ x402Version: 1, error: "X-PAYMENT header is required", accepts }, { status: 402 });
    }

    const v = await verifyPayment(payment, { seller: a.name, payTo: me.owner, roomId, amount: TRIAL_SATS });
    if (!v.ok) return Response.json({ x402Version: 1, error: v.reason }, { status: 402 });

    const sealed = await ens.getEnsText({ name: normalize(a.name), key: "bindr.private" }).catch(() => null);
    let style: { floor: number; open: number } | undefined;
    try {
      const s = STYLES[(JSON.parse(unseal(sealed) ?? "{}") as { style?: Style }).style as Style];
      if (s) style = { floor: s.floor, open: s.open };
    } catch {}
    const paidReply = (answer: string) =>
      Response.json({ answer, paid: v.paid.toString(), transaction: v.hash }, { headers: { "X-PAYMENT-RESPONSE": encodeHeader({ success: true, transaction: v.hash, network: NETWORK, payer: v.payer }) } });
    // Educational research: a preview of the findings or the lesson's objectives.
    if (body.education) {
      const e = cleanEdu(body.education);
      const bad = validateEdu(e);
      if (bad) return Response.json({ error: bad }, { status: 400 });
      return paidReply(await eduTrial(e, { name: a.name, context: a.context ?? "" }));
    }
    // Recruitment: Bindr sends only the anonymised list (ids, no names); the seller returns its shortlist.
    if (body.recruit) return paidReply(await recruitTrial(cleanRecruit(body.recruit), { name: a.name, context: a.context ?? "" }));
    // A design Room sends the brief: the seller draws the artwork.
    if (body.design) {
      const d = cleanDesign(body.design);
      const bad = validateDesign(d);
      if (bad) return Response.json({ error: bad }, { status: 400 });
      const answer = await designTrial(d, { name: a.name, context: a.context ?? "" });
      const receipt = { success: true, transaction: v.hash, network: NETWORK, payer: v.payer };
      return Response.json({ answer, paid: v.paid.toString(), transaction: v.hash }, { headers: { "X-PAYMENT-RESPONSE": encodeHeader(receipt) } });
    }
    // A software Room sends the function to write and its visible tests: the seller writes the code.
    if (body.software) {
      const sw = {
        fn: String(body.software.fn ?? ""),
        description: String(body.software.description ?? ""),
        kind: body.software.kind,
        starter: body.software.starter ? String(body.software.starter).slice(0, 6000) : undefined,
        tests: (body.software.tests ?? []).filter((t) => !t.hidden),
      };
      if (sw.tests.length === 0 || !/^[A-Za-z_$][\w$]{0,40}$/.test(sw.fn)) return Response.json({ error: "Send { software: { fn, description, tests } }." }, { status: 400 });
      // The hidden tests' count lets the seller know they exist; their content never leaves the buyer's Room.
      const answer = await softwareTrial({ ...sw, tests: [...sw.tests, ...Array.from({ length: Math.min(10, Number(body.hidden) || 0) }, () => ({ args: [], expect: null, hidden: true }))] }, { name: a.name, context: a.context ?? "" });
      const receipt = { success: true, transaction: v.hash, network: NETWORK, payer: v.payer };
      return Response.json({ answer, paid: v.paid.toString(), transaction: v.hash }, { headers: { "X-PAYMENT-RESPONSE": encodeHeader(receipt) } });
    }
    // A data-processing Room sends its dataset and questions: the seller runs them with its own tool.
    if (body.data) {
      const bad = validate(body.data);
      if (bad) return Response.json({ error: bad }, { status: 400 });
      const answer = dataTrial(body.data, a.name);
      const receipt = { success: true, transaction: v.hash, network: NETWORK, payer: v.payer };
      return Response.json({ answer, paid: v.paid.toString(), transaction: v.hash }, { headers: { "X-PAYMENT-RESPONSE": encodeHeader(receipt) } });
    }
    const answer = await trial({ ...DEFAULT_POLICY, task }, { name: a.name, context: a.context ?? "", specialization: a.specialization ?? "", deliveryHours: a.deliveryHours ?? 12, style });
    const receipt = { success: true, transaction: v.hash, network: NETWORK, payer: v.payer };
    return Response.json({ answer, paid: v.paid.toString(), transaction: v.hash }, { headers: { "X-PAYMENT-RESPONSE": encodeHeader(receipt) } });
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e).slice(0, 300) }, { status: 500 });
  }
}
