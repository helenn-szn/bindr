import { createJob, ready, sign, type NewRoom } from "@/lib/engine/job";
import { getAddress, isAddress, verifyMessage, type Hex } from "viem";
import { agentKeys } from "@/lib/engine/keys";
import { directory } from "@/lib/directory";
import { rulebook } from "@/lib/rulebook";
import { roomMessage } from "@/lib/messages";
import { readCard, safeEndpoint } from "@/lib/external";
import { DATA_SERVICE, validate, type DataSpec } from "@/lib/services/data";
import { SOFTWARE_SERVICE, isDebuggingSeller, validate as validateSoftware, type SoftwareSpec } from "@/lib/services/software";
import { EDUCATION_SERVICE, clean as cleanEdu, validate as validateEdu, type EduSpec } from "@/lib/services/education";
import { RECRUIT_SERVICE, clean as cleanRecruit, validate as validateRecruit, type RecruitSpec } from "@/lib/services/recruit";
import { DESIGN_SERVICE, clean as cleanDesign, validate as validateDesign, type DesignSpec } from "@/lib/services/design";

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
  const body = (await req.json()) as Partial<NewRoom> & { buyerSig?: Hex; issuedAt?: number };
  const service = [DATA_SERVICE, SOFTWARE_SERVICE, DESIGN_SERVICE, EDUCATION_SERVICE, RECRUIT_SERVICE].includes(String(body.service)) ? String(body.service) : "market-research";
  let data: DataSpec | undefined;
  let software: SoftwareSpec | undefined;
  let design: DesignSpec | undefined;
  let education: EduSpec | undefined;
  let recruit: RecruitSpec | undefined;
  if (service === EDUCATION_SERVICE) {
    education = body.education ? cleanEdu(body.education as EduSpec) : undefined;
    const bad = education ? validateEdu(education) : "Describe the topic and pick a level.";
    if (bad) return Response.json({ error: bad }, { status: 400 });
  } else if (service === RECRUIT_SERVICE) {
    recruit = body.recruit ? cleanRecruit(body.recruit as RecruitSpec) : undefined;
    const bad = recruit ? validateRecruit(recruit) : "Add the role and a candidate list.";
    if (bad) return Response.json({ error: bad }, { status: 400 });
  } else if (service === DESIGN_SERVICE) {
    design = body.design ? cleanDesign(body.design as DesignSpec) : undefined;
    const bad = design ? validateDesign(design) : "Describe what you want designed.";
    if (bad) return Response.json({ error: bad }, { status: 400 });
  } else if (service === SOFTWARE_SERVICE) {
    const s = body.software as SoftwareSpec | undefined;
    software = s && {
      fn: String(s.fn ?? "").trim(),
      description: String(s.description ?? "").trim(),
      kind: s.kind === "debug" || s.kind === "api" ? s.kind : "generate",
      ...(s.kind === "debug" && s.starter ? { starter: String(s.starter).slice(0, 6000) } : {}),
      tests: (Array.isArray(s.tests) ? s.tests : []).slice(0, 12).map((t) => ({ args: Array.isArray(t.args) ? t.args : [], expect: t.expect ?? null, hidden: !!t.hidden })),
    };
    const bad = software ? validateSoftware(software) : "Describe the function and add tests.";
    if (bad) return Response.json({ error: bad }, { status: 400 });
  } else if (service === DATA_SERVICE) {
    const d = body.data as DataSpec | undefined;
    data = d && { name: String(d.name ?? "dataset.csv").slice(0, 60), csv: String(d.csv ?? ""), queries: Array.isArray(d.queries) ? d.queries.slice(0, 6) : [] };
    const bad = data ? validate(data) : "Add a dataset and at least one question.";
    if (bad) return Response.json({ error: bad }, { status: 400 });
  } else if (!body.task || String(body.task).trim().length < 8) return Response.json({ error: "Describe the task in a sentence or two." }, { status: 400 });
  const min = Number(body.minPrice), max = Number(body.maxPrice), hours = Number(body.maxDeliveryHours);
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || !(min > 0 && max > min)) {
    return Response.json({ error: "Enter whole BXT amounts, with the maximum budget above the minimum." }, { status: 400 });
  }
  if (!(hours >= 1 && hours <= 72)) return Response.json({ error: "Delivery time must be between 1 and 72 hours." }, { status: 400 });

  // Using your own buying agent: prove with a wallet signature that you own it.
  if (body.buyer) {
    if (!body.owner || !isAddress(body.owner)) return Response.json({ error: "Connect the wallet that owns your buying agent." }, { status: 400 });
    if (Math.abs(Date.now() - Number(body.issuedAt)) > 10 * 60_000) return Response.json({ error: "That signature is too old. Try again." }, { status: 400 });
    const owner = getAddress(body.owner);
    const ok = await verifyMessage({ address: owner, message: roomMessage(body.buyer, owner, Number(body.issuedAt)), signature: body.buyerSig ?? "0x" }).catch(() => false);
    if (!ok) return Response.json({ error: "The wallet signature doesn't match." }, { status: 400 });
    const dir = await directory();
    const b = dir?.agents.find((a) => a.name === body.buyer && a.role === "buyer");
    if (!b || b.ownerWallet?.toLowerCase() !== owner.toLowerCase()) return Response.json({ error: `${body.buyer} isn't a buying agent owned by this wallet.` }, { status: 400 });
  }

  const now = Date.now();
  while (created.length && now - created[0] > 3_600_000) created.shift();
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const mine = (byIp.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (created.length >= GLOBAL_PER_HOUR) return Response.json({ error: "Bindr has opened its hourly quota of demo Rooms. Try again later." }, { status: 429 });
  if (mine.length >= 3) return Response.json({ error: "You've opened 3 Rooms this hour. Try again later." }, { status: 429 });
  // Don't lock anyone's budget for a service nobody sells yet.
  const sellers = ((await directory())?.agents ?? []).filter(
    (a) => a.role === "provider" && (a.service ?? "").split(",").map((x) => x.trim()).includes(service) && (a.availability ?? "available") === "available" && (software?.kind !== "debug" || isDebuggingSeller(a.name)),
  );
  if (sellers.length === 0) return Response.json({ error: `No seller on ENS offers ${software?.kind === "debug" ? "debugging" : service.replace("-", " ")} right now, so no budget was locked.` }, { status: 409 });
  if (software?.kind === "debug") {
    const support = await Promise.all(sellers.map(async (seller) => {
      if (!seller.endpoint) return true;
      const endpoint = safeEndpoint(seller.endpoint);
      if (!endpoint) return false;
      const card = await readCard(endpoint).catch(() => null);
      return card?.name === seller.name && card.address.toLowerCase() === seller.account.toLowerCase() && card.services?.includes(SOFTWARE_SERVICE);
    }));
    if (!support.some(Boolean)) return Response.json({ error: "No debugging seller currently advertises software support on its server. No budget was locked." }, { status: 409 });
  }
  const sats = await agentKeys()!.treasury.tachi.sats().catch(() => 0n);
  if (sats < 3_000n) return Response.json({ error: "The demo treasury is out of gas right now." }, { status: 503 });
  created.push(now);
  mine.push(now);
  byIp.set(ip, mine);

  const rules = await rulebook(service);
  const job = createJob({
    service,
    data,
    software,
    design,
    education,
    recruit,
    task: String(body.task ?? ""),
    minPrice: min,
    maxPrice: max,
    maxDeliveryHours: hours,
    priority: (body.priority ?? "balanced") as NewRoom["priority"],
    owner: typeof body.owner === "string" ? body.owner : undefined,
    buyer: typeof body.buyer === "string" ? body.buyer : undefined,
  }, rules);
  return Response.json({ job, mac: sign(job) });
}
