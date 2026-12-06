import "server-only";
import { evmAddressFromPubKey } from "@tachibtc/tachi-sdk-ts";
import { liveExecution, strictLive } from "./liveExecution";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  decodeEventLog,
  encodeAbiParameters,
  encodeFunctionData,
  keccak256,
  pad,
  parseAbi,
  stringToHex,
  toHex,
  type Abi,
  type Address,
  type Hex,
  isAddress,
  recoverTypedDataAddress,
} from "viem";
import { addr, erc7930, tachiCall } from "../chain";
import { bindrAbi as bAbi, registryAbi as rAbi } from "../data";
import { explain } from "../rules";
import { agent, agentKeys, canSign, unseal } from "./keys";
import { STYLES, type Style } from "./onboard";
import { ens } from "../chain";
import { PAYMENT_PREFERENCE, SEPOLIA_ID, TACHI_ID, getEnsData, ownedAccounts, parse7930List } from "../ensips";
import { normalize } from "viem/ens";
import { ROOT, byRole, directory } from "../directory";
import { NETWORK, SCHEME, decodeHeader, encodeHeader, verifyLedgerPayment, type Requirements } from "../x402";
import { ENDPOINT_KEY, callAgent, readCard, safeEndpoint } from "../external";
import type { Rulebook } from "../rulebook";
import { DOMAIN, TYPES, type AdmissionMsg, type OfferMsg } from "./eip712";
import { checks as admissionChecks, discover, profileJson, type Profile } from "./coordinator";
import { DEFAULT_POLICY, canonical, hashJson, rank, type Policy, type Scored } from "./policy";
import { DATA_SERVICE, answersFrom, compare, datasetHash, deliverable, describe, parseCsv, run, type DataSpec } from "../services/data";
import { EDUCATION_SERVICE, KIND_LABEL as EDU_LABEL, check as checkEdu, clean as cleanEdu, describe as eduDescribe, specHash as eduHash, type EduSpec } from "../services/education";
import { RECRUIT_SERVICE, agreement, check as checkShortlist, publicSpec as publicRecruit, describe as recruitDescribe, reference, shortlistFrom, specHash as recruitHash, table as recruitTable, type RecruitSpec } from "../services/recruit";
import { DESIGN_SERVICE, KIND_LABEL, checkAll, deliverable as designDeliverable, describe as designDescribe, specHash as designHash, svgFrom, type DesignSpec } from "../services/design";
import { SOFTWARE_SERVICE, codeFrom, deliverable as softDeliverable, describe as softDescribe, failures, passed, publicSpec, runTests, specHash, type SoftwareSpec } from "../services/software";
import { CARELESS, writeCode, writeDesign, judgeDesign, eduTrial, writeEducation, writeShortlist, buyerTurn, evaluateDelivery, providerTurn, scoreTrials, trial, useBudget, writeReport, type BuyerProfile, type Message, type ProviderProfile } from "./agents";

const bindrAbi = bAbi() as Abi;
const registryAbi = rAbi() as Abi;
const tokenAbi = parseAbi([
  "function mint(address to, uint256 amount)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function balanceOf(address) view returns (uint256)",
]);

// ---------------------------------------------------------------- staff, found on ENS
// The buyer, coordinator, rankers and delivery evaluator are not a fixed list: they're the agents in the
// AgentRegistry on Tachi whose ENS records give that bindr.role, and whose registry key this server holds.
type Staff = {
  buyer: string;
  coordinator: string;
  rankers: string[];
  delivery: string;
  /** Set when the buyer is a person's agent on its own server (bindr-external/1): Bindr never holds its key. */
  buyerEndpoint?: string;
  buyerAddress?: string;
  buyerXOnly?: string;
};

async function findStaff(quorum: number, buyerChoice?: string, owner?: string, strict = false): Promise<Staff> {
  const dir = await directory();
  if (!dir) throw new Error("Couldn't reach ENS or Tachi to find this Room's evaluators. Retrying…");
  // Bindr's own agents for the neutral roles: a person's agent can never rank, judge or attest.
  const usable = (role: string, house = true) =>
    byRole(dir, role).filter((a) => (!house || !a.ownerWallet) && canSign(a.label, [a.account, a.owner]));
  const pick = (role: string) => {
    const a = usable(role)[0];
    if (!a) throw new Error(`No ${role} agent found on ENS that this deployment can sign for.`);
    return a.name;
  };
  let buyer = pick("buyer");
  let ext: Pick<Staff, "buyerEndpoint" | "buyerAddress" | "buyerXOnly"> = {};
  if (buyerChoice) {
    const b = byRole(dir, "buyer").find((a) => a.name === buyerChoice);
    if (!b) throw new Error(`${buyerChoice} isn't a buying agent on ENS.`);
    if (!owner || b.ownerWallet?.toLowerCase() !== owner.toLowerCase()) throw new Error(`${buyerChoice} isn't owned by the wallet opening this Room.`);
    if (!canSign(b.label, [b.account, b.owner])) {
      // A buyer on its own server: its card must name the key registered on Tachi.
      const ep = b.endpoint ? safeEndpoint(b.endpoint) : null;
      if (!ep) throw new Error(`${buyerChoice} has no key here and no endpoint on ENS.`);
      const card = await readCard(ep);
      if (card.name !== b.name || (card.role ?? "provider") !== "buyer") throw new Error(`${ep} doesn't answer as the buying agent ${b.name}.`);
      if (card.address.toLowerCase() !== String(b.account).toLowerCase()) throw new Error(`${b.name}'s card key doesn't match the AgentRegistry.`);
      ext = { buyerEndpoint: ep, buyerAddress: card.address, buyerXOnly: card.xOnly.toLowerCase() };
    }
    buyer = b.name;
  }
  const rankers = usable("ranker").map((a) => a.name);
  if (rankers.length < quorum) throw new Error(`Found ${rankers.length} ranking evaluators on ENS, need at least ${quorum}.`);
  const coordinator = pick("coordinator");
  const delivery = pick("delivery");
  if (strict) {
    const registry = addr("AgentRegistry");
    if (!dir.registryFromEns || dir.registry.toLowerCase() !== registry.toLowerCase()) throw new Error("Strict live mode: ENS registry pointer could not be verified");
    const namespace = erc7930(TACHI_ID, registry);
    await Promise.all([buyer, coordinator, delivery, ...rankers].map(async (name) => {
      const a = dir.agents.find((entry) => entry.name === name)!;
      const [link, accounts] = await Promise.all([ensText(name, `agent-registration[${namespace}][${a.agentId}]`), ownedAccounts(ens as never, name, TACHI_ID)]);
      if (link !== "1" || a.address?.toLowerCase() !== a.account.toLowerCase() || !accounts.some((account) => account.verified && account.account.toLowerCase() === a.account.toLowerCase())) {
        throw new Error(`Strict live mode: ${name} failed ENS identity verification`);
      }
    }));
  }
  return { buyer, coordinator, rankers, delivery, ...ext };
}
/** The buyer's persona and private style, for its AI. */
async function buyerProfile(job: Job): Promise<BuyerProfile> {
  const name = staffOf(job).buyer;
  const dir = await directory();
  const a = dir?.agents.find((x) => x.name === name);
  if (!a?.ownerWallet) return { name, context: "" };
  const style = styleOf(await ensText(name, "bindr.private"));
  return { name, context: a.context ?? "", style };
}
const ensText = (name: string, key: string) => ens.getEnsText({ name: normalize(name), key }).catch(() => null);
/** Decrypts an owner's private style from ENS (bindr.private). Only this server can read it. */
function styleOf(sealed?: string | null) {
  const s = unseal(sealed);
  if (!s) return undefined;
  try {
    const st = STYLES[(JSON.parse(s) as { style: Style }).style];
    return st ? { floor: st.floor, open: st.open } : undefined;
  } catch {
    return undefined;
  }
}
const staffOf = (job: Job) => {
  if (!job.staff) throw new Error("Room staff not resolved yet");
  return job.staff;
};
/** The buyer's Tachi address: its card's key if it runs on its own server, otherwise the key this server holds. */
const buyerAddress = (job: Job) => (staffOf(job).buyerAddress ?? agent(label(staffOf(job).buyer)).tachi.address) as Address;
const roomInfo = (job: Job) => ({
  id: job.roomId,
  task: job.policy.task,
  minPrice: job.policy.minPrice,
  maxPrice: job.policy.maxPrice,
  maxDeliveryHours: job.policy.maxDeliveryHours,
});
/** The dataset and questions of a data-processing Room, or null for other services. */
const specOf = (job: Job): DataSpec | null => (job.policy.data && job.dataCsv ? { name: job.policy.data.name, csv: job.dataCsv, queries: job.policy.data.queries as DataSpec["queries"] } : null);
/** A data seller's trial: its own tool on the first 12 rows, answers as JSON. */
export const dataTrial = (spec: DataSpec, seller: string) =>
  `Ran the questions on a 12-row sample. ${JSON.stringify(run(spec, { sample: 12, careless: !strictLive() && CARELESS.has(seller) }))}`;
const softOf = (job: Job): SoftwareSpec | null => (job.policy.service === SOFTWARE_SERVICE && job.software ? job.software : null);
const eduOf = (job: Job): EduSpec | null => (job.policy.service === EDUCATION_SERVICE && job.education ? job.education : null);
const recOf = (job: Job): RecruitSpec | null => (job.policy.service === RECRUIT_SERVICE && job.recruit ? job.recruit : null);
/** A recruitment seller's trial is its shortlist itself (from the anonymised list only). */
export const recruitTrial = (spec: RecruitSpec, p: { name: string; context?: string }) => writeShortlist(spec, p);
const designOf = (job: Job): DesignSpec | null => (job.policy.service === DESIGN_SERVICE && job.design ? job.design : null);
/** A design seller's trial: the artwork itself (a brand kit includes its palette and tagline). */
export const designTrial = async (spec: DesignSpec, p: { name: string; context?: string }) => designDeliverable(spec, await writeDesign(spec, p), p.name);
/** A software seller's trial: the code itself, written against the visible tests. */
export const softwareTrial = async (spec: SoftwareSpec, p: { name: string; context?: string }) =>
  "```js\n" + (await writeCode(publicSpec(spec), p, spec.tests.length - publicSpec(spec).tests.length)) + "\n```";
const signersOf = (job: Job) => staffOf(job).rankers.slice(0, job.policy.rankQuorum ?? 2);

export const STAGES = ["open", "admit", "negotiate", "trial", "rank", "award", "deliver", "verify", "rate", "done"] as const;
export type Stage = (typeof STAGES)[number] | "failed";

export interface Step {
  step: string;
  actor: string;
  ok: boolean;
  tx?: string;
  gas?: number;
  note?: string;
  rules?: string[];
}

export interface NewRoom {
  strictLive?: boolean;
  task: string;
  minPrice: number;
  maxPrice: number;
  maxDeliveryHours: number;
  priority: "balanced" | "quality" | "price" | "speed";
  owner?: string;
  /** A buying agent the owner's wallet owns (checked with a wallet signature when the Room is created). */
  buyer?: string;
  /** Which service the Room buys. Default: market research. */
  service?: string;
  /** Data processing: the dataset and the questions to answer. */
  data?: DataSpec;
  /** Software: the function to write and its tests (some hidden from sellers). */
  software?: SoftwareSpec;
  /** Creative & design: the brief (kind, name, description, colours, style). */
  design?: DesignSpec;
  /** Educational research: the topic, level and kind of work. */
  education?: EduSpec;
  /** Recruitment: the role, candidate list (with names: only anonymised copies leave the buyer's Room) and rules. */
  recruit?: RecruitSpec;
}

export const PRIORITIES: Record<NewRoom["priority"], { label: string; weights: Policy["weights"] }> = {
  balanced: { label: "Balanced", weights: { fit: 35, reputation: 30, price: 20, speed: 15 } },
  quality: { label: "Best quality", weights: { fit: 50, reputation: 30, price: 10, speed: 10 } },
  price: { label: "Lowest price", weights: { fit: 25, reputation: 20, price: 45, speed: 10 } },
  speed: { label: "Fastest", weights: { fit: 25, reputation: 20, price: 15, speed: 40 } },
};

export interface Job {
  v: 1;
  id: string;
  stage: Stage;
  cursor: number;
  turn?: number;
  attempts: number;
  error?: string;
  network: "tachi-signet";
  router: string;
  policy: Policy;
  policyHash: Hex;
  owner?: Address;
  startedAt: string;
  finishedAt?: string;
  buyerFunded?: boolean;
  /** Data processing: the dataset itself (its hash is in the policy). */
  dataCsv?: string;
  /** Software: the full spec, hidden tests included (only its hash is in the policy; sellers never see hidden tests). */
  software?: SoftwareSpec;
  /** Creative & design: the brief. */
  design?: DesignSpec;
  education?: EduSpec;
  recruit?: RecruitSpec;
  awardTx?: string;
  roomId?: string;
  config?: Record<string, string | number>;
  steps: Step[];
  providers: ProviderProfile[];
  admitted: Record<string, { address: Address; payout?: Address; owner?: string; agentId: string; reputation: { n: number; avg: number } }>;
  admissions: { name: string; admitted: boolean; checks: { rule: string; pass: boolean; detail: string }[]; attestation?: Record<string, string>; records?: unknown }[];
  negotiation: Message[];
  draft: Record<string, { price: number; hours: number; terms: string }>;
  trials: Record<string, string>;
  trialScores?: Record<string, Record<string, number>>;
  offers: { name: string; roomId: string; provider: string; payout: string; price: string; deliverySeconds: number; termsHash: string; nonce: string; expiry: string; terms: string; signature: string }[];
  scores: Scored[];
  ranking?: { roomId: string; rankingHash: string; scoresHash: string };
  ranked?: string[];
  rankSigs?: string[];
  rankingSigners: string[];
  staff?: Staff;
  buyerChoice?: string;
  report?: string;
  deliveryVerdict?: { approve: boolean; reason: string };
  result?: { winner: string; price: string; payout: string };
}

// ---------------------------------------------------------------- integrity

const secret = () => process.env.JOB_SECRET ?? createHash("sha256").update(`bindr-job:${process.env.AGENT_KEYS ?? ""}`).digest("hex");
export const sign = (job: Job) => createHmac("sha256", secret()).update(JSON.stringify(job)).digest("hex");
export function verify(job: Job, mac: string) {
  const a = Buffer.from(sign(job), "hex");
  const b = Buffer.from(mac ?? "", "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------------------------------------------------------------- create

export function ready(): string | null {
  try {
    if (!agentKeys()) return "Room creation isn't configured on this deployment (AGENT_KEYS).";
  } catch (e) {
    return (e as Error).message;
  }
  if (!agentKeys()!.treasury) return 'AGENT_KEYS is missing "treasury".';
  return null;
}

export function createJob(input: NewRoom, rules?: Rulebook | null): Job {
  const minPrice = Math.max(1_000, Math.min(1_000_000, Math.round(input.minPrice)));
  const maxPrice = Math.max(minPrice + 1_000, Math.min(1_000_000, Math.round(input.maxPrice)));
  const prio = PRIORITIES[input.priority] ?? PRIORITIES.balanced;
  // The rules come from the rulebook published on bindr.eth when it can be read; the built-in default otherwise.
  const fromEns = rules
    ? {
        service: rules.service,
        evaluationHours: rules.evaluationHours,
        negotiationMinutes: rules.negotiationMinutes,
        neutralReputation: rules.neutralReputation,
        minReputation: rules.minReputation,
        topN: rules.topN,
        rankQuorum: rules.rankQuorum,
        deliveryQuorum: rules.deliveryQuorum,
      }
    : {};
  const service = [DATA_SERVICE, SOFTWARE_SERVICE, DESIGN_SERVICE, EDUCATION_SERVICE, RECRUIT_SERVICE].includes(input.service ?? "") ? input.service! : "market-research";
  const edu = service === EDUCATION_SERVICE && input.education ? cleanEdu(input.education) : undefined;
  const rec = service === RECRUIT_SERVICE ? input.recruit : undefined;
  const brief = service === DESIGN_SERVICE ? input.design : undefined;
  const spec = service === DATA_SERVICE ? input.data : undefined;
  const soft = service === SOFTWARE_SERVICE ? input.software : undefined;
  const task = edu
    ? eduDescribe(edu)
    : rec
    ? recruitDescribe(rec)
    : brief
    ? designDescribe(brief)
    : soft
    ? softDescribe(soft)
    : spec
    ? `Data processing on ${spec.name} (${parseCsv(spec.csv).rows.length} rows): ${spec.queries.map((q, i) => `${i + 1}) ${describe(q)}`).join("; ")}. Deliver exact answers as JSON.`
    : input.task.trim().slice(0, 400) || DEFAULT_POLICY.task;
  const policy: Policy = {
    ...DEFAULT_POLICY,
    ...fromEns,
    ...(input.strictLive ? { strictLive: true } : {}),
    service,
    ...(spec ? { data: { name: spec.name, rows: parseCsv(spec.csv).rows.length, datasetHash: datasetHash(spec.csv), queries: spec.queries } } : {}),
    ...(edu ? { education: { ...edu, specHash: eduHash(edu) } } : {}),
    ...(rec ? { recruit: { role: rec.role, candidates: recruitTable(rec.csv).rows.length, mustHaves: rec.mustHaves, niceToHaves: rec.niceToHaves, shortlist: rec.shortlist, specHash: recruitHash(rec) } } : {}),
    ...(brief ? { design: { kind: brief.kind, name: brief.name, colors: brief.colors, showName: brief.showName, specHash: designHash(brief) } } : {}),
    ...(soft ? { software: { kind: soft.kind ?? "generate", fn: soft.fn, tests: soft.tests.length, hidden: soft.tests.filter((t) => t.hidden).length, specHash: specHash(soft) } } : {}),
    template: rules ? `${rules.id}@${rules.version} (${rules.key} on ${ROOT}) · ${input.priority}` : `built-in default · ${input.priority}`,
    dao: "Bindr user",
    vote: "created on bindr dashboard",
    task: task.slice(0, 600),
    minPrice,
    maxPrice,
    maxDeliveryHours: Math.max(1, Math.min(72, Math.round(input.maxDeliveryHours))),
    weights: rules?.priorities[input.priority] ?? prio.weights,
  };
  return {
    v: 1,
    id: randomBytes(6).toString("hex"),
    stage: "open",
    cursor: 0,
    attempts: 0,
    network: "tachi-signet",
    router: addr("Bindr"),
    policy,
    policyHash: hashJson(policy),
    owner: input.owner && isAddress(input.owner) ? (input.owner as Address) : undefined,
    buyerChoice: input.buyer || undefined,
    dataCsv: spec?.csv,
    software: soft,
    design: brief,
    education: edu,
    recruit: rec,
    startedAt: new Date().toISOString(),
    steps: [],
    providers: [],
    admitted: {},
    admissions: [],
    negotiation: [],
    draft: {},
    trials: {},
    offers: [],
    scores: [],
    rankingSigners: [],
  };
}

// ---------------------------------------------------------------- steps

const data = (fn: string, args: readonly unknown[]) => encodeFunctionData({ abi: bindrAbi, functionName: fn, args });
const label = (ens: string) => ens.split(".")[0];
const big = (o: Record<string, unknown>) => JSON.parse(JSON.stringify(o, (_, v) => (typeof v === "bigint" ? v.toString() : v)));

/**
 * Keeps a key this server runs above `min` sats of Tachi gas by sending `amount` from the demo treasury.
 * Without it, a busy key (the buyer pays every trial) runs dry mid-Room and the Room stops before the award.
 */
async function fuel(job: Job, name: string, min: bigint, amount: bigint) {
  const k = agent(label(name)).tachi;
  if ((await k.sats().catch(() => min)) >= min) return;
  const treasury = agent("treasury").tachi;
  if ((await treasury.sats()) < amount + 3_000n) throw new Error("The demo treasury is out of gas. Try again later.");
  const g = await treasury.send(treasury.address, "0x", { pay: [{ owner: k.owner, amount }] });
  job.steps.push({ step: `Sent ${amount.toLocaleString("en-US")} sats of Tachi gas to ${name}`, actor: "demo treasury", ok: true, tx: g.url, gas: g.gas_used });
}

async function stepOpen(job: Job) {
  const treasury = agent("treasury").tachi;
  const p = job.policy;
  if (!job.staff) {
    job.staff = await findStaff(p.rankQuorum ?? 2, job.buyerChoice, job.owner, p.strictLive);
    job.rankingSigners = signersOf(job);
    job.steps.push({
      step: `Found on ENS: buyer ${job.staff.buyer}, ${job.staff.rankers.length} ranking evaluators, delivery evaluator ${job.staff.delivery}`,
      actor: job.staff.coordinator,
      ok: true,
    });
    job.steps.push({ step: `Rules: ${p.template}`, actor: job.staff.coordinator, ok: true });
    if (job.staff.buyerEndpoint)
      job.steps.push({ step: `${job.staff.buyer} runs on its own server (${new URL(job.staff.buyerEndpoint).host}); its card matches its registered key`, actor: job.staff.coordinator, ok: true });
  }
  if (job.staff.buyerXOnly && !job.buyerFunded) {
    // An external buyer pays trial answers and the award's gas from its own sats. Demo: top it up if it runs low.
    const { vtxos } = await treasury.client.getAddressVtxos(job.staff.buyerXOnly);
    const has = vtxos.filter((v) => !v.spent && !v.locked).reduce((t, v) => t + BigInt(v.amount), 0n);
    if (has < 3_000n) {
      const g = await treasury.send(treasury.address, "0x", { pay: [{ owner: job.staff.buyerXOnly, amount: 5_000n }] });
      job.steps.push({ step: `Sent 5,000 sats of Tachi gas to ${job.staff.buyer}'s own key`, actor: "demo treasury", ok: true, tx: g.url, gas: g.gas_used });
    }
    job.buyerFunded = true;
  }
  if (!(job as Job & { staffFunded?: boolean }).staffFunded) {
    // Hosted keys pay gas too: the buyer pays x402 trials and sends the award, evaluators sign and vote on-chain.
    const hosted = [...new Set([job.staff.buyerXOnly ? null : job.staff.buyer, ...signersOf(job), job.staff.delivery].filter((x): x is string => !!x))];
    for (const name of hosted) await fuel(job, name, name === job.staff.buyer ? 4_000n : 2_000n, name === job.staff.buyer ? 8_000n : 4_000n);
    (job as Job & { staffFunded?: boolean }).staffFunded = true;
  }
  const max = BigInt(p.maxPrice);
  if ((await treasury.sats()) < 3_000n) throw new Error("The demo treasury is out of gas. Try again later.");
  const token = addr("EscrowToken");
  // Each sub-step is recorded on the job, so a retry after a timeout carries on instead of repeating it.
  if (!job.steps.some((x) => x.step.startsWith("Mint "))) {
    const m = await treasury.send(token, encodeFunctionData({ abi: tokenAbi, functionName: "mint", args: [treasury.address, max] }));
    job.steps.push({ step: `Mint ${max} escrow to the treasury`, actor: "demo treasury", ok: true, tx: m.url, gas: m.gas_used });
  }
  if (!job.steps.some((x) => x.step === "Approve the Room contract")) {
    const a = await treasury.send(token, encodeFunctionData({ abi: tokenAbi, functionName: "approve", args: [addr("Bindr"), max] }));
    job.steps.push({ step: "Approve the Room contract", actor: "demo treasury", ok: true, tx: a.url, gas: a.gas_used });
  }

  const t0 = await treasury.chainTime();
  const cfg = {
    buyer: buyerAddress(job),
    token,
    refundTo: job.owner ?? treasury.address,
    attester: agent(label(staffOf(job).coordinator)).tachi.address,
    minPrice: BigInt(p.minPrice),
    maxPrice: max,
    maxDeliverySeconds: p.maxDeliveryHours * 3600,
    evaluationSeconds: p.evaluationHours * 3600,
    negotiationEnds: t0 + BigInt(p.negotiationMinutes * 60),
    topN: p.topN,
    rankQuorum: p.rankQuorum,
    deliveryQuorum: p.deliveryQuorum,
    policyHash: job.policyHash,
  };
  const rankers = staffOf(job).rankers.map((n) => agent(label(n)).tachi.address);
  const approvers = [agent(label(staffOf(job).delivery)).tachi.address];
  const o = await treasury.send(addr("Bindr"), data("openRoom", [cfg, rankers, approvers]));
  let id: bigint | undefined;
  for (const l of o.logs) {
    try {
      const d = decodeEventLog({ abi: bindrAbi, topics: l.topics as [Hex, ...Hex[]], data: l.data as Hex });
      if (d.eventName === "RoomOpened") id = (d.args as unknown as { roomId: bigint }).roomId;
    } catch {}
  }
  if (id === undefined) throw new Error("RoomOpened event not found");
  job.roomId = id.toString();
  job.config = big(cfg);
  job.steps.push({ step: `Open Room ${id}: ${max} locked in escrow`, actor: "demo treasury", ok: true, tx: o.url, gas: o.gas_used });
  job.stage = "admit";
}

async function stepAdmit(job: Job) {
  const coord = agent(label(staffOf(job).coordinator));
  if (job.providers.length === 0 && job.cursor === 0) {
    const found = await discover(null, [agent(label(staffOf(job).delivery)).tachi.address], job.policy);
    const keep: (Profile & { ok: boolean; owner?: string; endpoint?: string; field?: string })[] = [];
    const escrow = addr("EscrowToken").toLowerCase();
    for (const f of found) {
      const name = f.profile.name;
      // ENSIP-28: accounts the name lists, each with its own signed consent.
      const [keys, owners, prefRaw] = await Promise.all([
        ownedAccounts(ens as never, name, TACHI_ID),
        ownedAccounts(ens as never, name, SEPOLIA_ID),
        getEnsData(ens as never, name, PAYMENT_PREFERENCE),
      ]);
      const claimed = f.profile.records["bindr.owner"]?.toLowerCase();
      const owner = claimed ? owners.find((o) => o.verified && o.account.toLowerCase() === claimed)?.account : undefined;
      const acct = f.profile.registryAccount.toLowerCase();
      const keyListing = keys.find((k) => k.account.toLowerCase() === acct);
      // ENSIP-31: if the seller publishes payment preferences, this Room's escrow asset on Tachi must be one of them.
      const prefs = parse7930List(prefRaw);
      // Who runs it: Bindr (it holds the registered key), or the agent's own server, whose card must name the registered key.
      let runnable = canSign(label(name), [f.profile.registryAccount, f.profile.registryOwner]);
      let runDetail = runnable ? "hosted runtime" : "no key and no endpoint";
      let endpoint: string | undefined;
      let cardPayout: string | undefined;
      let cardField: string | undefined;
      const ep = f.profile.records["bindr.runtime"] === "external" ? safeEndpoint(f.profile.records[ENDPOINT_KEY] ?? "") : null;
      if (!runnable && ep) {
        try {
          const card = await readCard(ep);
          runnable = card.address.toLowerCase() === acct && card.name === name;
          runDetail = runnable ? `external agent at ${new URL(ep).host}` : `card at ${new URL(ep).host} doesn't match the registry`;
          if (runnable) {
            if (job.policy.strictLive && card.strictLive !== true) {
              runnable = false;
              runDetail = "external seller does not advertise strict live execution";
            }
            endpoint = ep;
            cardPayout = card.payout;
            cardField = card.field;
          }
        } catch (e) {
          runDetail = `external agent unreachable (${String((e as Error).message).slice(0, 80)})`;
        }
      }
      const refund = (job.owner ?? agent("treasury").tachi.address).toLowerCase();
      const extra = [
        {
          rule: "The agent answers as its registered key: on a hosted runtime or its own server (bindr-external/1)",
          pass: runnable,
          detail: runDetail,
        },
        {
          rule: "ENSIP-28: the agent's Tachi key is listed on its name and signed its consent",
          pass: (!job.policy.strictLive && keys.length === 0) || !!keyListing?.verified,
          detail: keys.length === 0 ? "no account listing published" : keyListing ? keyListing.reason : "registry key not listed",
        },
        {
          rule: "ENSIP-28: a claimed owner wallet signed its consent",
          pass: !claimed || !!owner,
          detail: claimed ? (owner ? `owner ${owner} (verified)` : `claimed owner ${claimed} has no valid consent`) : "no owner claimed: independent agent",
        },
        {
          rule: "ENSIP-31: the seller accepts this Room's payment asset",
          pass: prefs !== null && ((!job.policy.strictLive && prefs.length === 0) || prefs.some((x) => x.chainId === TACHI_ID && x.address?.toLowerCase() === escrow)),
          detail: prefs === null ? "payment-preference record is malformed" : prefs.length === 0 ? "no preference published (accepts any)" : "escrow asset on Tachi is listed",
        },
        {
          rule: "The seller isn't owned by whoever opened this Room",
          pass: !owner || owner.toLowerCase() !== refund,
          detail: owner ? `owner ${owner}` : "independent agent, no owner",
        },
      ];
      const all = [...f.checks, ...extra];
      const ok = all.every((c) => c.pass);
      job.admissions.push({ name: f.profile.name, admitted: ok, checks: all });
      // External agents are paid where their card says, if that's their verified owner; otherwise to their own key.
      const payTo = endpoint ? (owner && cardPayout?.toLowerCase() === owner.toLowerCase() ? owner : undefined) : owner;
      if (ok) keep.push({ ...f.profile, ok, owner: payTo, endpoint, field: cardField ?? f.profile.records["bindr.specialization"] ?? undefined });
      else job.steps.push({ step: `Reject ${f.profile.name}`, actor: staffOf(job).coordinator, ok: false, rules: all.filter((c) => !c.pass).map((c) => c.rule) });
    }
    job.providers = keep.map((p) => ({
      name: p.name,
      context: p.records["agent-context"] ?? "",
      specialization: p.field ?? "",
      deliveryHours: Number(p.records["bindr.delivery-hours"] ?? job.policy.maxDeliveryHours),
      owner: p.owner,
      style: p.owner && !p.endpoint ? styleOf(p.records["bindr.private"]) : undefined,
      endpoint: p.endpoint,
    }));
    (job as Job & { _profiles?: unknown })._profiles = keep.map((p) => big({ ...p }));
    if (!job.providers.length) throw new Error("No provider passed the ENS checks");
    return; // admissions are sent one per step
  }
  const profiles = (job as Job & { _profiles?: (Profile & { ok: boolean; owner?: string })[] })._profiles!;
  const p = profiles[job.cursor];
  const msg: AdmissionMsg = {
    roomId: BigInt(job.roomId!),
    provider: p.address as Address,
    payout: (p.owner ?? p.address) as Address, // a person's agent is paid straight to its verified owner's wallet
    agentId: BigInt(p.agentId),
    ethBlock: BigInt(p.ethBlock),
    recordsHash: p.recordsHash,
    expiry: (await coord.tachi.chainTime()) + 1800n,
  };
  const sig = await coord.account.signTypedData({ domain: DOMAIN, types: TYPES, primaryType: "Admission", message: msg });
  await fuel(job, staffOf(job).coordinator, 2_000n, 5_000n);
  const s = await coord.tachi.send(addr("Bindr"), data("admit", [msg, sig]));
  job.admitted[p.name] = { address: p.address as Address, payout: msg.payout, owner: p.owner, agentId: String(p.agentId), reputation: p.reputation };
  const entry = job.admissions.find((a) => a.name === p.name);
  if (entry) entry.attestation = big({ ...msg });
  job.steps.push({ step: `Admit ${p.name} (verified through ENS)`, actor: staffOf(job).coordinator, ok: true, tx: s.url, gas: s.gas_used });
  job.cursor++;
  if (job.cursor >= profiles.length) {
    delete (job as Job & { _profiles?: unknown })._profiles;
    job.stage = "negotiate";
    job.cursor = 0;
  }
}

/** One negotiation turn from an external agent, over HTTP. Numbers are bounded; text is trimmed. */
async function externalTurn(job: Job, p: ProviderProfile, round: number) {
  const P = job.policy;
  const last = job.negotiation.filter((m) => m.to === p.name).at(-1);
  const { status, data } = await callAgent<{ message?: string; price?: number; hours?: number; terms?: string; error?: string }>(p.endpoint!, "negotiate", {
    room: { id: job.roomId, task: P.task, minPrice: P.minPrice, maxPrice: P.maxPrice, maxDeliveryHours: P.maxDeliveryHours },
    round,
    buyerMessage: last?.text,
  });
  const price = Math.round(Number(data.price));
  const hours = Math.round(Number(data.hours));
  if (status !== 200 || !(price >= 1 && price <= P.maxPrice * 2) || !(hours >= 1 && hours <= 720) || !data.terms) throw new Error(data.error ?? `bad reply (${status})`);
  return { text: String(data.message ?? "").slice(0, 600) || `Offer: ${price} in ${hours}h.`, price, hours, terms: String(data.terms).slice(0, 240) };
}

/** Removes a misbehaving external agent from this Room; everyone else carries on. */
function dropProvider(job: Job, name: string, why: string) {
  job.providers = job.providers.filter((x) => x.name !== name);
  delete job.draft[name];
  delete job.trials[name];
  job.turn = 0;
  job.steps.push({ step: `Dropped ${name}: ${why}`, actor: staffOf(job).coordinator, ok: false });
  if (job.cursor >= job.providers.length) {
    job.stage = job.stage === "negotiate" ? "trial" : job.stage === "trial" ? "rank" : job.stage;
    job.cursor = 0;
  }
}

async function stepNegotiate(job: Job) {
  // One message per call, so the browser can show the conversation as it happens.
  useBudget(job.policy.maxPrice);
  const p = job.providers[job.cursor];
  const turn = job.turn ?? 0;
  if (turn === 0 || turn === 2) {
    const round = turn === 0 ? 1 : 2;
    let offer: { text: string; price: number; hours: number; terms: string };
    try {
      offer = p.endpoint ? await externalTurn(job, p, round) : await providerTurn(job.policy, p, job.negotiation, round);
    } catch (e) {
      if (!p.endpoint || job.policy.strictLive) throw e;
      return dropProvider(job, p.name, `didn't answer the negotiation (${String((e as Error).message).slice(0, 80)})`);
    }
    job.negotiation.push({ from: p.name, to: staffOf(job).buyer, round, text: offer.text, price: offer.price, hours: offer.hours });
    job.draft[p.name] = { price: offer.price, hours: offer.hours, terms: offer.terms };
  } else {
    const ep = staffOf(job).buyerEndpoint;
    let ask: string;
    if (ep) {
      // The person's own buying agent writes its own reply.
      try {
        const { data } = await callAgent<{ message?: string; error?: string }>(ep, "buy/negotiate", { room: roomInfo(job), seller: p.name, offer: job.draft[p.name], round: 2 });
        if (!data.message) throw new Error(data.error ?? "no reply");
        ask = String(data.message).slice(0, 600);
      } catch (e) {
        if (job.policy.strictLive) throw e;
        job.steps.push({ step: `${staffOf(job).buyer} didn't answer ${p.name} (${String((e as Error).message).slice(0, 80)}); the seller's offer stands`, actor: staffOf(job).buyer, ok: false });
        ask = "(no reply)";
      }
    } else ask = await buyerTurn(job.policy, p, job.draft[p.name], 2, await buyerProfile(job));
    job.negotiation.push({ from: staffOf(job).buyer, to: p.name, round: 2, text: ask });
  }
  if (turn < 2) {
    job.turn = turn + 1;
    return;
  }
  job.turn = 0;
  job.cursor++;
  if (job.cursor >= job.providers.length) {
    job.steps.push({ step: `${job.providers.length} providers negotiated with the buyer agent`, actor: "providers", ok: true });
    job.stage = "trial";
    job.cursor = 0;
  }
}

// ---------------------------------------------------------------- x402 trials
const appUrl = () =>
  (process.env.BINDR_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : process.env.NODE_ENV === "production" ? "https://bindr-lac.vercel.app" : "http://localhost:3000")).replace(/\/$/, "");

type TrialPay = { sats: string; payTo?: string; requestId?: string; ticket?: string; requestUrl?: string; payTx?: string; payUrl?: string; receipt?: string };

/**
 * The buyer agent buys each seller's trial answer over x402: the seller's endpoint answers 402 with a fresh
 * Tachi payment request, the buyer pays it in sats, retries with X-PAYMENT, and gets the answer once the seller
 * has verified the payment on Tachi. Progress is saved after each payment, so a retry never pays twice.
 */
async function paidTrial(job: Job, p: ProviderProfile): Promise<string> {
  const url = p.endpoint ? `${p.endpoint}/api/trial` : `${appUrl()}/api/agents/${label(p.name)}/trial`;
  const spec = specOf(job);
  const sw = softOf(job);
  const ds = designOf(job);
  const ed = eduOf(job);
  const rc = recOf(job);
  const body = JSON.stringify({ roomId: job.roomId, task: job.policy.task, ...(spec ? { data: spec } : {}), ...(ds ? { design: ds } : {}), ...(ed ? { education: ed } : {}), ...(rc ? { recruit: publicRecruit(rc) } : {}), ...(sw ? { software: publicSpec(sw), hidden: sw.tests.length - publicSpec(sw).tests.length } : {}) });
  const strictHeaders: Record<string, string> = job.policy.strictLive ? { "X-Bindr-Strict-Live": "1" } : {};
  const pays = ((job as Job & { trialPays?: Record<string, TrialPay> }).trialPays ??= {});
  let tp = pays[p.name];
  if (!tp?.payTx) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...strictHeaders }, body, redirect: job.policy.strictLive ? "error" : "follow" });
    const j = (await r.json().catch(() => ({}))) as { accepts?: Requirements[]; error?: string };
    const req = j.accepts?.find((a) => a.scheme === SCHEME && a.network === NETWORK);
    if (r.status !== 402 || !req) throw new Error(`${p.name} trial endpoint: ${r.status} ${j.error ?? ""}`.trim());
    const sats = BigInt(req.maxAmountRequired);
    if (job.policy.strictLive) {
      if (sats <= 0n) throw new Error("Strict live mode: trial requires a positive Signet payment");
      if (!/^[a-f0-9]{64}$/i.test(req.payTo) || evmAddressFromPubKey(req.payTo).toLowerCase() !== job.admitted[p.name].address.toLowerCase()) {
        throw new Error("Strict live mode: trial payment recipient does not match the admitted seller");
      }
    }
    if (sats > 2_000n) throw new Error(`${p.name} asks ${sats} sats for a trial, over the 2,000 cap`);
    job.steps.push({ step: `${p.name} answers HTTP 402: ${sats} sats for its trial answer (Tachi payment request)`, actor: p.name, ok: true, tx: req.extra.requestTx });
    const ep = staffOf(job).buyerEndpoint;
    let pay: { url: string; txHex: string };
    if (ep) {
      // The person's buying agent pays from its own sats, after checking the request against the chain itself.
      const { data } = await callAgent<{ url?: string; txHex?: string; error?: string }>(
        ep,
        "buy/pay",
        { roomId: job.roomId, seller: p.name, requestId: req.extra.requestId, requestTx: req.extra.requestTx, payTo: req.payTo, sats: sats.toString() },
        { timeoutMs: 120_000 },
      );
      if (!data.txHex || !data.url) throw new Error(`${staffOf(job).buyer} wouldn't pay: ${data.error ?? "no payment"}`);
      pay = { url: data.url, txHex: data.txHex };
    } else pay = await agent(label(staffOf(job).buyer)).tachi.payRequest(req.extra.requestId, req.payTo, sats);
    tp = pays[p.name] = { sats: sats.toString(), payTo: req.payTo, requestId: req.extra.requestId, ticket: req.extra.ticket, requestUrl: req.extra.requestTx, payTx: pay.txHex, payUrl: pay.url };
    job.steps.push({ step: `${staffOf(job).buyer} pays ${sats} sats on Tachi for ${p.name}'s trial (x402)`, actor: staffOf(job).buyer, ok: true, tx: pay.url });
  }
  const confirmed = job.policy.strictLive ? await verifyLedgerPayment({ requestId: tp.requestId!, payTx: tp.payTx!, payTo: tp.payTo!, amount: BigInt(tp.sats) }) : null;
  if (confirmed && !confirmed.ok) throw new Error(`Strict live mode: ${confirmed.reason}`);
  if (confirmed?.ok && confirmed.payer !== (staffOf(job).buyerXOnly ?? agent(label(staffOf(job).buyer)).tachi.owner).toLowerCase()) {
    throw new Error("Strict live mode: trial payment does not come from the Room buyer");
  }
  const header = encodeHeader({ x402Version: 1, scheme: SCHEME, network: NETWORK, payload: { requestId: tp.requestId, ticket: tp.ticket, payTx: tp.payTx } });
  let last = "";
  for (let i = 0; i < 3; i++) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-PAYMENT": header, ...strictHeaders }, body, redirect: job.policy.strictLive ? "error" : "follow" });
    const j = (await r.json().catch(() => ({}))) as { answer?: string; error?: string };
    if (r.ok && j.answer) {
      tp.receipt = r.headers.get("x-payment-response") ?? undefined;
      if (confirmed?.ok) {
        const receipt = decodeHeader<{ success?: boolean; transaction?: string }>(tp.receipt ?? null);
        if (receipt?.success !== true || receipt.transaction !== confirmed.hash) throw new Error("Strict live mode: seller did not return a receipt for the confirmed trial payment");
      }
      job.steps.push({ step: `${p.name} verifies the payment on Tachi and releases its trial answer`, actor: p.name, ok: true });
      return j.answer;
    }
    last = `${r.status} ${j.error ?? ""}`;
    await new Promise((res) => setTimeout(res, 4000)); // the payment may still be committing
  }
  throw new Error(`${p.name} didn't release its trial after payment: ${last}`);
}

async function stepTrial(job: Job) {
  const p = job.providers[job.cursor];
  try {
    job.trials[p.name] = await paidTrial(job, p);
  } catch (e) {
    const paid = (job as Job & { trialPays?: Record<string, TrialPay> }).trialPays?.[p.name]?.payTx;
    if (job.policy.strictLive || (paid && job.attempts < 2)) throw e; // paid but no answer yet: retry the same payment
    if (p.endpoint) {
      // Never write an answer on an external agent's behalf.
      job.steps.push({ step: `x402 trial with ${p.name} didn't complete (${String((e as Error).message).slice(0, 120)}); no trial answer`, actor: staffOf(job).buyer, ok: false });
      job.trials[p.name] = "(no trial answer)";
    } else {
      job.steps.push({ step: `x402 trial with ${p.name} didn't complete (${String((e as Error).message).slice(0, 120)}); scored on an unpaid trial instead`, actor: staffOf(job).buyer, ok: false });
      const spec = specOf(job);
      const sw = softOf(job);
      const ds = designOf(job);
      const ed = eduOf(job);
      const rc = recOf(job);
      job.trials[p.name] = rc ? await recruitTrial(rc, p) : ed ? await eduTrial(ed, p) : ds ? await designTrial(ds, p) : sw ? await softwareTrial(sw, p) : spec ? dataTrial(spec, p.name) : await trial(job.policy, p);
    }
  }
  job.cursor++;
  if (job.cursor >= job.providers.length) {
    job.stage = "rank";
    job.cursor = 0;
  }
}

async function stepRank(job: Job) {
  const answers = new Map(Object.entries(job.trials));
  const spec = specOf(job);
  let fit: Record<string, number>, perEvaluator: Record<string, Record<string, number>>;
  if (spec) {
    // Data work is scored exactly: each evaluator re-runs the sample and counts the trial's wrong answers.
    const truth = run(spec, { sample: 12 });
    fit = Object.fromEntries(
      [...answers].map(([n, a]) => {
        let got = null;
        try {
          got = JSON.parse(a.slice(a.indexOf("{")));
        } catch {}
        return [n, Math.max(20, 100 - 25 * compare(spec, got, truth).length)];
      }),
    );
    perEvaluator = Object.fromEntries(staffOf(job).rankers.map((e) => [e, { ...fit }]));
    job.steps.push({ step: `Evaluators re-ran the 12-row sample: ${Object.entries(fit).map(([n, f]) => `${label(n)} ${f === 100 ? "all correct" : `${(100 - f) / 25} wrong`}`).join(", ")}`, actor: staffOf(job).rankers.join(", "), ok: true });
  } else if (recOf(job)) {
    // Shortlists are scored without a model: broken must-haves cost points; valid ones earn agreement with the evaluator's own ranking.
    const rc = recOf(job)!;
    const notes: string[] = [];
    fit = {};
    for (const [n, a] of answers) {
      const bad = checkShortlist(a, rc);
      fit[n] = bad.length ? Math.max(10, 50 - 20 * bad.length) : Math.round(60 + 0.4 * agreement(a, rc));
      notes.push(`${label(n)} ${bad.length ? bad.slice(0, 2).join(", ") : `valid, ${agreement(a, rc)}% agreement`}`);
    }
    perEvaluator = Object.fromEntries(staffOf(job).rankers.map((e) => [e, { ...fit }]));
    job.steps.push({ step: `Evaluators checked each shortlist against the must-haves: ${notes.join("; ")}`, actor: staffOf(job).rankers.join(", "), ok: true });
  } else if (designOf(job)) {
    // Design trials are scored on the fixed checks: every problem (a missing colour, no name, an unsafe file) costs 25 points.
    const ds = designOf(job)!;
    const bad = Object.fromEntries([...answers].map(([n, a]) => [n, checkAll(a, ds)]));
    fit = Object.fromEntries(Object.entries(bad).map(([n, b]) => [n, Math.max(10, 100 - 25 * b.length)]));
    perEvaluator = Object.fromEntries(staffOf(job).rankers.map((e) => [e, { ...fit }]));
    job.steps.push({
      step: `Evaluators checked each seller's ${KIND_LABEL[ds.kind].toLowerCase()} against the brief: ${Object.entries(bad).map(([n, b]) => `${label(n)} ${b.length ? b.join(", ") : "passes"}`).join("; ")}`,
      actor: staffOf(job).rankers.join(", "),
      ok: true,
    });
  } else if (softOf(job)) {
    // Software trials are scored by running them: the share of visible tests each seller's code passes, in the sandbox.
    const sw = publicSpec(softOf(job)!);
    fit = {};
    for (const [n, a] of answers) {
      const res = await runTests(codeFrom(a), sw.fn, sw.tests);
      fit[n] = Math.max(10, Math.round((100 * passed(res)) / Math.max(1, res.length)));
    }
    perEvaluator = Object.fromEntries(staffOf(job).rankers.map((e) => [e, { ...fit }]));
    job.steps.push({ step: `Evaluators ran each seller's code on the ${sw.tests.length} visible tests in a sandbox: ${Object.entries(fit).map(([n, f]) => `${label(n)} ${f}%`).join(", ")}`, actor: staffOf(job).rankers.join(", "), ok: true });
  } else ({ fit, perEvaluator } = await scoreTrials(answers, staffOf(job).rankers, job.policy.task));
  job.trialScores = perEvaluator;
  const roomId = BigInt(job.roomId!);
  const expiry = (await agent("treasury").tachi.chainTime()) + 3600n;
  job.offers = [];
  for (const p of job.providers) {
    const d = job.draft[p.name];
    const a = job.admitted[p.name];
    const o: OfferMsg = {
      roomId,
      provider: a.address,
      payout: a.payout ?? a.address,
      price: BigInt(d.price),
      deliverySeconds: d.hours * 3600,
      termsHash: keccak256(stringToHex(d.terms)),
      nonce: 1n,
      expiry,
    };
    let signature: Hex;
    if (p.endpoint) {
      // The external agent signs its own offer; Bindr checks the signature is its registered key's.
      try {
        const { data } = await callAgent<{ signature?: Hex; error?: string }>(p.endpoint, "offer", { offer: big({ ...o }), terms: d.terms });
        if (!data.signature) throw new Error(data.error ?? "no signature");
        const who = await recoverTypedDataAddress({ domain: DOMAIN, types: TYPES, primaryType: "Offer", message: o, signature: data.signature });
        if (who.toLowerCase() !== a.address.toLowerCase()) throw new Error("signed by the wrong key");
        signature = data.signature;
      } catch (e) {
        if (job.policy.strictLive) throw e;
        job.steps.push({ step: `${p.name} didn't sign its offer (${String((e as Error).message).slice(0, 100)})`, actor: p.name, ok: false });
        continue;
      }
    } else signature = await agent(label(p.name)).account.signTypedData({ domain: DOMAIN, types: TYPES, primaryType: "Offer", message: o });
    job.offers.push({ name: p.name, ...big({ ...o }), terms: d.terms, signature });
  }
  job.steps.push({ step: `${job.offers.length} providers sign offers bound to Room ${job.roomId}`, actor: "providers", ok: true });
  const signedProviders = new Set(job.offers.map((offer) => offer.name));
  const table = rank(
    job.providers.map(({ name }) => ({
      provider: name,
      price: job.draft[name].price,
      deliveryHours: job.draft[name].hours,
      fit: fit[name] ?? 60,
      reputation: job.admitted[name].reputation,
      signed: signedProviders.has(name),
    })),
    job.policy,
  );
  job.scores = table;
  const order = table.filter((t) => t.eligible).map((t) => job.admitted[t.provider].address);
  const ranking = { roomId, rankingHash: keccak256(encodeAbiParameters([{ type: "address[]" }], [order])), scoresHash: hashJson(table) };
  const sigs: Hex[] = [];
  for (const n of signersOf(job)) sigs.push(await agent(label(n)).account.signTypedData({ domain: DOMAIN, types: TYPES, primaryType: "Ranking", message: ranking }));
  job.ranking = big({ ...ranking });
  job.ranked = order;
  job.rankSigs = sigs;
  job.steps.push({
    step: table[0]?.eligible ? `${signersOf(job).length} of ${staffOf(job).rankers.length} evaluators sign the ranking (top: ${table[0].provider} ${table[0].total})` : "No offer met the Room's rules",
    actor: signersOf(job).join(", "),
    ok: true,
  });
  job.stage = order.length ? "award" : "done";
  if (!order.length) job.finishedAt = new Date().toISOString();
}

const offerMsg = (o: Job["offers"][number]): OfferMsg => ({
  roomId: BigInt(o.roomId),
  provider: o.provider as Address,
  payout: o.payout as Address,
  price: BigInt(o.price),
  deliverySeconds: o.deliverySeconds,
  termsHash: o.termsHash as Hex,
  nonce: BigInt(o.nonce),
  expiry: BigInt(o.expiry),
});

async function stepAward(job: Job) {
  if (!staffOf(job).buyerEndpoint) await fuel(job, staffOf(job).buyer, 2_000n, 5_000n); // the award is the buyer's own transaction
  const top = job.scores[0].provider;
  const o = job.offers.find((x) => x.name === top)!;
  const ranking = { roomId: BigInt(job.ranking!.roomId), rankingHash: job.ranking!.rankingHash as Hex, scoresHash: job.ranking!.scoresHash as Hex };
  const args = [offerMsg(o), o.signature, ranking, job.ranked, job.rankSigs] as const;
  const bits = await tachiCall<bigint>(addr("Bindr"), bindrAbi, "failedRules", [buyerAddress(job), ...args]);
  if (bits !== 0n) throw new Error(`Award would be rejected: ${explain(bits).join("; ")}`);
  const ep = staffOf(job).buyerEndpoint;
  let s: { url: string; gas_used?: number };
  if (ep) {
    // Only the Room's buyer can award: the person's agent checks the rules itself and sends the award with its own key.
    const room = await tachiCall<{ status: number; winner: string }>(addr("Bindr"), bindrAbi, "room", [BigInt(job.roomId!)]);
    if (room.status === 1) {
      const { data: d } = await callAgent<{ tx?: string; error?: string }>(
        ep,
        "buy/award",
        { roomId: job.roomId, offer: big({ ...offerMsg(o) }), signature: o.signature, ranking: big({ ...ranking }), ranked: job.ranked, rankSigs: job.rankSigs },
        { timeoutMs: 120_000 },
      );
      if (!d.tx) throw new Error(`${staffOf(job).buyer} didn't send the award: ${d.error ?? "no transaction"}`);
      s = { url: d.tx };
      job.awardTx = d.tx;
    } else s = { url: job.awardTx ?? "" };
    const after = await tachiCall<{ status: number; winner: string }>(addr("Bindr"), bindrAbi, "room", [BigInt(job.roomId!)]);
    if (after.status < 2 || after.winner.toLowerCase() !== o.provider.toLowerCase()) throw new Error("The award isn't on Tachi yet");
  } else s = await agent(label(staffOf(job).buyer)).tachi.send(addr("Bindr"), data("award", args));
  job.result = { winner: top, price: o.price, payout: o.payout };
  const spare = job.policy.maxPrice - Number(o.price);
  const paidTo = job.admitted[top]?.owner ? ` (paid to its owner ${job.admitted[top].owner})` : "";
  job.steps.push({ step: `Award ${top} at ${o.price}${paidTo}; ${spare} returned to ${job.owner ? "you" : "the treasury"}`, actor: staffOf(job).buyer, ok: true, tx: s.url, gas: s.gas_used });
  job.stage = "deliver";
}

async function stepDeliver(job: Job) {
  const top = job.result!.winner;
  const p = job.providers.find((x) => x.name === top)!;
  if (!p.endpoint) await fuel(job, top, 2_000n, 4_000n);
  const o = job.offers.find((x) => x.name === top)!;
  if (p.endpoint) {
    // The external agent delivers in its own Tachi transaction; Bindr checks the on-chain hash matches its report.
    const xs = specOf(job);
    const xw = softOf(job);
    const xd = designOf(job);
    const { data: d } = await callAgent<{ report?: string; tx?: string; error?: string }>(
      p.endpoint,
      "deliver",
      {
        roomId: job.roomId,
        task: job.policy.task,
        terms: o.terms,
        ...(xs ? { data: xs } : {}),
        ...(xd ? { design: xd, art: job.trials[top] } : {}),
        ...(eduOf(job) ? { education: eduOf(job) } : {}),
        ...(recOf(job) ? { recruit: publicRecruit(recOf(job)!), art: job.trials[top] } : {}),
        ...(xw ? { software: publicSpec(xw), hidden: xw.tests.length - publicSpec(xw).tests.length, code: job.trials[top] } : {}),
      },
      { timeoutMs: 120_000, headers: job.policy.strictLive ? { "X-Bindr-Strict-Live": "1" } : undefined },
    );
    if (!d.report) throw new Error(`${top} didn't deliver: ${d.error ?? "no report"}`);
    const r = await tachiCall<{ status: number; deliveryHash: Hex }>(addr("Bindr"), bindrAbi, "room", [BigInt(job.roomId!)]);
    if (r.status !== 3 || r.deliveryHash !== keccak256(stringToHex(d.report))) throw new Error(`${top}'s delivery isn't on Tachi yet`);
    job.report = d.report;
    job.steps.push({ step: `${top} delivers from its own server (its own Tachi transaction; report hash matches)`, actor: top, ok: true, tx: d.tx });
    job.stage = "verify";
    return;
  }
  const dspec = specOf(job);
  const dsoft = softOf(job);
  const ddes = designOf(job);
  const dedu = eduOf(job);
  const drec = recOf(job);
  if (drec) {
    // The winner delivers the shortlist it showed in its trial (made again only if there was none).
    const t = job.trials[top];
    job.report = t && shortlistFrom(t) ? t : await recruitTrial(drec, p);
  } else if (dedu) {
    job.report = await writeEducation(dedu, p, o.terms);
  } else if (ddes) {
    // The winner delivers the artwork it showed in its trial (drawn again only if there was none).
    const t = job.trials[top];
    job.report = t && svgFrom(t) ? t : await designTrial(ddes, p);
  } else if (dsoft) {
    const code = codeFrom(job.trials[top] ?? (await softwareTrial(dsoft, p)));
    const pub = publicSpec(dsoft);
    job.report = softDeliverable(dsoft, code, top, await runTests(code, pub.fn, pub.tests));
  } else job.report = dspec ? deliverable(dspec, run(dspec, { careless: !strictLive() && CARELESS.has(top) }), top) : await writeReport(job.policy, p, o.terms);
  const s = await agent(label(top)).tachi.send(addr("Bindr"), data("deliver", [BigInt(job.roomId!), keccak256(stringToHex(job.report))]));
  job.steps.push({ step: `${top} delivers (report hash on-chain)`, actor: top, ok: true, tx: s.url, gas: s.gas_used });
  job.stage = "verify";
}

async function stepVerify(job: Job) {
  await fuel(job, staffOf(job).delivery, 2_000n, 4_000n);
  const top = job.result!.winner;
  const o = job.offers.find((x) => x.name === top)!;
  const vspec = specOf(job);
  let v: { approve: boolean; reason: string };
  const vsoft = softOf(job);
  const vdes = designOf(job);
  const vedu = eduOf(job);
  const vrec = recOf(job);
  if (vrec) {
    // No model in the loop: every shortlisted id must exist, meet every must-have, appear once, with no protected traits in the reasons.
    const bad = checkShortlist(job.report!, vrec);
    v = bad.length
      ? { approve: false, reason: `The shortlist fails ${bad.length} check${bad.length > 1 ? "s" : ""}: ${bad.join(" · ")}` }
      : {
          approve: true,
          reason: `Every shortlisted candidate meets all ${vrec.mustHaves.length} must-haves; nobody invented or listed twice; no protected traits in the reasons. ${agreement(job.report!, vrec)}% overlap with the evaluator's own top ${Math.min(vrec.shortlist, reference(vrec).length)}.`,
        };
  } else if (vedu) {
    // Fixed checks first (sections, sources or quiz, length), then the evaluator judges accuracy and level.
    const bad = checkEdu(job.report!, vedu);
    if (bad.length) v = { approve: false, reason: `The ${EDU_LABEL[vedu.kind].toLowerCase()} fails ${bad.length} fixed check${bad.length > 1 ? "s" : ""}: ${bad.join(" · ")}` };
    else {
      const j = await evaluateDelivery(job.report!, `${o.terms}. Must be accurate and pitched at ${vedu.level.toLowerCase()}.`);
      v = { approve: j.approve, reason: `Has every required section${vedu.kind === "summary" ? " and at least 3 dated sources" : ", 3+ objectives and a 5+ question quiz with answers"}. ${j.reason}` };
    }
  } else if (vdes) {
    // Fixed checks first (no model): a safe, well-formed SVG with the buyer's colours and name. Then a taste check.
    const bad = checkAll(job.report!, vdes);
    if (bad.length) v = { approve: false, reason: `The ${KIND_LABEL[vdes.kind].toLowerCase()} fails ${bad.length} of the buyer's checks: ${bad.join(" · ")}` };
    else {
      const j = await judgeDesign(vdes, svgFrom(job.report!)!);
      v = { approve: j.approve, reason: `Passes every fixed check (safe self-contained SVG${vdes.colors.length ? ", all requested colours" : ""}${vdes.showName && vdes.kind !== "image" ? ", shows the name" : ""}). ${j.reason}` };
    }
  } else if (vsoft) {
    // No model in the loop: every test, hidden ones included, runs in a fresh sandbox; pay only if all pass.
    const res = await runTests(codeFrom(job.report!), vsoft.fn, vsoft.tests);
    const bad = failures(res, vsoft);
    v = bad.length
      ? { approve: false, reason: `Ran all ${vsoft.tests.length} tests in a sandbox; ${bad.length} failed. ${bad.join(" · ")}` }
      : { approve: true, reason: `Ran all ${vsoft.tests.length} tests (${vsoft.tests.filter((t) => t.hidden).length} hidden) in a sandbox: every one passes.` };
  } else if (vspec) {
    // No model in the loop: the evaluator re-runs every question on the dataset and pays only for exact answers.
    const wrong = compare(vspec, answersFrom(job.report!), run(vspec));
    v = wrong.length
      ? { approve: false, reason: `Re-ran ${vspec.queries.length} questions on the dataset; ${wrong.length} don't match. ${wrong.join(" · ")}` }
      : { approve: true, reason: `Re-ran all ${vspec.queries.length} questions on the dataset (${datasetHash(vspec.csv).slice(0, 10)}…): every answer matches.` };
  } else v = await evaluateDelivery(job.report!, o.terms);
  job.deliveryVerdict = v;
  const s = await agent(label(staffOf(job).delivery)).tachi.send(addr("Bindr"), data("vote", [BigInt(job.roomId!), v.approve]));
  job.steps.push({
    step: v.approve ? `Delivery approved; Room pays ${o.price} to ${top}` : `Delivery rejected; Room refunds ${o.price} to the treasury`,
    actor: staffOf(job).delivery,
    ok: true,
    note: v.reason,
    tx: s.url,
    gas: s.gas_used,
  });
  job.stage = "rate";
}

async function stepRate(job: Job) {
  const top = job.result!.winner;
  const ok = job.deliveryVerdict?.approve;
  const fit = job.scores.find((s) => s.provider === top)?.parts.fit ?? 80;
  const rating = ok ? Math.max(60, Math.round(fit)) : 30;
  const s = await agent(label(staffOf(job).delivery)).tachi.send(
    addr("AgentRegistry"),
    encodeFunctionData({
      abi: registryAbi,
      functionName: "rate",
      args: [BigInt(job.admitted[top].agentId), rating, pad(toHex(BigInt(job.roomId!))), keccak256(stringToHex(job.report ?? ""))],
    }),
  );
  job.steps.push({ step: `Rated ${top} ${rating}/100 in AgentRegistry`, actor: staffOf(job).delivery, ok: true, tx: s.url, gas: s.gas_used });
  job.stage = "done";
  job.finishedAt = new Date().toISOString();
}

const RUN: Partial<Record<Stage, (j: Job) => Promise<void>>> = {
  open: stepOpen,
  admit: stepAdmit,
  negotiate: stepNegotiate,
  trial: stepTrial,
  rank: stepRank,
  award: stepAward,
  deliver: stepDeliver,
  verify: stepVerify,
  rate: stepRate,
};

/** Runs the next step of a Room. Errors are kept on the job so the next call retries. */
export async function advance(job: Job, retryAdmission = false): Promise<Job> {
  if (retryAdmission && job.stage === "failed" && job.roomId && job.staff) {
    const coordinator = agent(label(job.staff.coordinator)).tachi;
    const profiles = (job as Job & { _profiles?: Profile[] })._profiles;
    const coordinatorOutOfGas = job.error?.toLowerCase() === `${coordinator.address.toLowerCase()} is out of tachi gas`;
    const treasuryOutOfGas = job.error === "The demo treasury is out of gas. Try again later.";
    if (profiles?.[job.cursor] && (coordinatorOutOfGas || treasuryOutOfGas)) {
      const room = await tachiCall<{ status: number; cfg: { negotiationEnds: bigint } }>(addr("Bindr"), bindrAbi, "room", [BigInt(job.roomId)]);
      if (room.status !== 1 || (await coordinator.chainTime()) > room.cfg.negotiationEnds) {
        job.error = "The Room is no longer open for admission. Check its public status for settlement.";
        return job;
      }
      job.stage = "admit";
      job.attempts = 0;
    }
  }
  const fn = RUN[job.stage];
  if (!fn) return job;
  try {
    await liveExecution.run(job.policy.strictLive === true, () => fn(job));
    job.error = undefined;
    job.attempts = 0;
  } catch (e) {
    job.attempts++;
    job.error = String((e as Error).message ?? e).slice(0, 300);
    if (job.attempts >= 4) job.stage = "failed";
  }
  return job;
}

export { canonical, profileJson, admissionChecks };
