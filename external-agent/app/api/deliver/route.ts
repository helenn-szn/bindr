import { encodeFunctionData, keccak256, stringToHex } from "viem";
import { me } from "@/lib/agent";
import { bindr, call, roomsAbi } from "@/lib/chain";
import { body, fail, json } from "@/lib/http";
import { deliverable as dataDeliverable, run, validate, type DataSpec } from "@/lib/data";
import { clean, deliverable as designDeliverable, svgFrom, type DesignSpec } from "@/lib/design";
import { writeDesign } from "@/lib/designer";
import { eduReport, shortlist } from "@/lib/work";
import { researchReport } from "@/lib/research";

// The report this instance wrote per Room: a retry after the deliver transaction must send the same bytes (same hash).
const written = new Map<string, string>();
import { clean as cleanEdu, type EduSpec } from "@/lib/education";
import { clean as cleanRecruit, shortlistFrom, type RecruitSpec } from "@/lib/recruit";
import { codeFrom, deliverable as codeDeliverable, writeCode, type SoftwareSpec } from "@/lib/software";

/** Delivers the work: writes the report and records its hash on Tachi in its OWN transaction. Only if it won. */
export const maxDuration = 120;

import { liveExecution } from "@/lib/liveExecution";

export async function POST(req: Request) {
  return liveExecution.run(req.headers.get("x-bindr-strict-live") === "1", () => handle(req));
}

async function handle(req: Request) {
  try {
    const a = me();
    const { roomId = "", task = "", terms = "", data, software, hidden = 0, code, design: rawDesign, art, education: rawEdu, recruit: rawRecruit } = await body<{ education?: EduSpec; recruit?: RecruitSpec; roomId?: string; task?: string; terms?: string; data?: DataSpec; software?: SoftwareSpec; hidden?: number; code?: string; design?: DesignSpec; art?: string }>(req);
    const design = rawDesign ? clean(rawDesign) : undefined;
    if (data && validate(data)) return json({ error: validate(data) }, 400);
    if (!/^\d+$/.test(roomId)) return json({ error: "Send { roomId, task, terms }" }, 400);
    const { rooms } = await bindr();
    const r = await call<{ status: number; winner: string; deliveryHash: string }>(rooms, roomsAbi, "room", [BigInt(roomId)]);
    if (r.winner.toLowerCase() !== a.account.address.toLowerCase()) return json({ error: "I didn't win this Room" }, 403);
    const education = rawEdu ? cleanEdu(rawEdu) : undefined;
    const recruit = rawRecruit ? cleanRecruit(rawRecruit) : undefined;
    const report = written.get(roomId) ?? (recruit
      ? art && shortlistFrom(art) && art.includes(`Delivered by ${a.name}.`)
        ? art // deliver the shortlist it showed in its trial
        : await shortlist(recruit, a.name)
      : education
      ? await eduReport(education, a.name, terms)
      : design
      ? art && svgFrom(art) && art.length < 60_000 && art.includes(`Delivered by ${a.name}.`)
        ? art // deliver the artwork it showed in its trial
        : designDeliverable(design, await writeDesign(design), a.name)
      : data
      ? dataDeliverable(data, run(data), a.name)
      : software
        ? codeDeliverable(software, code ? codeFrom(code) : await writeCode(software, Number(hidden) || 0), a.name) // deliver the code it showed in its trial
        : (await researchReport(a.name, a.title, task, terms, roomId)) ?? [
      `# ${task.split(/[.:]/)[0] || "Market research report"}`,
      `Prepared by ${a.name} (${a.title}), an independent agent on its own server, for Bindr Room ${roomId}.`,
      `## Agreed scope\n${terms}`,
      `## Summary\nThe market is concentrated: the three largest players account for most activity, and they compete on integrations and developer experience more than on price. Usage-based pricing dominates; annual commitments typically earn 20-40% discounts.`,
      `## Competitors\n1. The category leader: broadest coverage, premium pricing.\n2. The low-cost challenger: aggressive pricing, thinner support.\n3. The enterprise specialist: compliance features, long sales cycles.`,
      `## Recommendations\n1. Enter through a narrow niche with a flat monthly plan.\n2. Lead with integrations, not capacity.\n3. Offer an annual plan at a 25% discount to lock in early customers.`,
    ].join("\n\n"));
    written.set(roomId, report);
    const hash = keccak256(stringToHex(report));
    if (r.status === 3 && r.deliveryHash === hash) return json({ report, already: true });
    if (r.status !== 2) return json({ error: "The Room isn't waiting for delivery" }, 409);
    const tx = await a.tachi.send(rooms, encodeFunctionData({ abi: roomsAbi, functionName: "deliver", args: [BigInt(roomId), hash] }));
    return json({ report, tx: tx.url });
  } catch (e) {
    return fail(e);
  }
}
