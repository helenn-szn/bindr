import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { decodeEventLog, encodeFunctionData, getAddress, isAddress, type Abi, type Address, type Hex } from "viem";
import { addr, erc7930, tachiCall, TACHI_CHAIN_ID, TACHI_RPC } from "../chain";
import { registryAbi as rAbi } from "../data";
import { agent, agentKeys, derivedAgent, seal } from "./keys";
import { ENDPOINT_KEY, callAgent, readCard, safeEndpoint, type Card } from "../external";
import { TachiClient } from "@tachibtc/tachi-sdk-ts";
import { PAYMENT_PREFERENCE, SEPOLIA_ID, TACHI_ID, accountsKey, consentTypedData, encodeAccounts, encodeProof, erc7930 as interop, paymentPreference, proofKey, verifyConsent } from "../ensips";
import { deployResolver, grantAgentKeys, labelFree, parentName, registerSubname, sepoliaPub, setAddress, setData, setText } from "./ensAdmin";

/**
 * Creating an agent for a person. Each call to advance() does one small step, so the browser can show progress:
 *   fund      the demo treasury pays the agent's new Tachi key some sats for gas
 *   register  the agent registers itself in the AgentRegistry on Tachi (its own transaction)
 *   resolver  an ENS resolver that the person's wallet co-owns
 *   subname   <label>.bindr.eth, owned by the person's wallet
 *   records   address, role, persona, owner, ENSIP-25 link to the registry, and the private style (encrypted)
 *   grants    the agent's key may update its own availability
 */
export type Role = "buyer" | "provider";
export type Style = "firm" | "balanced" | "flexible";
export const STYLES: Record<Style, { floor: number; open: number; label: string }> = {
  firm: { floor: 0.75, open: 0.95, label: "Firm" },
  balanced: { floor: 0.6, open: 0.85, label: "Balanced" },
  flexible: { floor: 0.45, open: 0.7, label: "Flexible" },
};
export const GAS_SATS = 5_000n;

export interface NewAgent {
  label: string;
  role: Role;
  title: string;
  context: string;
  specialization?: string;
  deliveryHours?: number;
  /** Services a selling agent offers, written to bindr.service (comma-separated). */
  services?: string[];
  style: Style;
  owner: Address;
  /** ENSIP-28 consent from the owner's wallet: expiry and EIP-712 signature over Consent{node, 11155111, owner, expiresAt}. */
  expiresAt: number;
  consentSig: Hex;
  /** "Run it yourself": the agent's own server (protocol bindr-external/1). Bindr never holds its key. */
  endpoint?: string;
}

export interface Onboarding {
  v: 1;
  id: string;
  stage: "fund" | "register" | "resolver" | "subname" | "address" | "records" | "grants" | "done" | "failed";
  cursor: number;
  input: Omit<NewAgent, "consentSig"> & { consentSig: Hex };
  name: string;
  address: Address;
  /** Set for external agents: their server, and their x-only Tachi key from their card. */
  external?: { endpoint: string; xOnly: string };
  agentId?: string;
  resolver?: Address;
  steps: { step: string; url?: string }[];
  error?: string;
  retryStage?: Exclude<Onboarding["stage"], "done" | "failed">;
  attempts: number;
}


const secret = () => process.env.JOB_SECRET ?? createHash("sha256").update(`bindr-onboard:${process.env.AGENT_KEYS ?? ""}`).digest("hex");
export const signJob = (j: Onboarding) => createHmac("sha256", secret()).update(JSON.stringify(j)).digest("hex");
export function verifyJob(j: Onboarding, mac: string) {
  const a = Buffer.from(signJob(j), "hex");
  const b = Buffer.from(mac ?? "", "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export const LABEL_RE = /^[a-z0-9][a-z0-9-]{2,23}$/;

/** Checks the request and the wallet signature. Returns an error message, or the job to run. */
export async function createOnboarding(input: NewAgent): Promise<Onboarding | string> {
  const parent = parentName();
  const label = String(input.label ?? "").toLowerCase().trim();
  if (!LABEL_RE.test(label)) return "Pick a name of 3-24 lowercase letters, numbers or dashes.";
  if (agentKeys()?.[label] || ["treasury", "bindr", "admin", "team", "create", "mine", "new"].includes(label)) return `${label}.${parent} is reserved.`;
  if (input.role !== "buyer" && input.role !== "provider") return "Choose buyer or seller.";
  let external: Onboarding["external"];
  let card: Card | undefined;
  if (input.endpoint) {
    const ep = safeEndpoint(String(input.endpoint));
    if (!ep) return "The agent's URL must be a public https address.";
    try {
      card = await readCard(ep);
    } catch (e) {
      return `Couldn't reach your agent: ${(e as Error).message}`;
    }
    if (card.name !== `${label}.${parentName()}`) return `Your agent says its name is ${card.name}; set AGENT_LABEL=${label} on its server.`;
    if ((card.role ?? "provider") !== input.role) return `Your agent says it's a ${card.role === "buyer" ? "buying" : "selling"} agent; set AGENT_ROLE=${input.role} on its server.`;
    external = { endpoint: ep, xOnly: card.xOnly.toLowerCase() };
  } else if (!STYLES[input.style]) return "Choose a negotiation style.";
  if (!isAddress(input.owner)) return "Connect a wallet first.";
  const title = String(input.title || card?.title || "").trim().slice(0, 48);
  const context = String(input.context || card?.persona || "").trim().slice(0, 600);
  if (title.length < 2) return "Give your agent a display name.";
  if (context.length < 20) return "Describe what your agent does in a sentence or two.";
  // The owner's ENSIP-28 consent doubles as the request's authorisation: it names this exact ENS name and wallet,
  // and a fresh one-year expiry means it was signed just now.
  const owner = getAddress(input.owner);
  const exp = Number(input.expiresAt);
  const left = exp - Date.now() / 1000;
  if (!(left > 360 * 86400 && left < 366 * 86400)) return "That signature is too old. Try again.";
  const v = await verifyConsent(`${label}.${parent}`, SEPOLIA_ID, owner, { expiresAt: BigInt(exp), signature: input.consentSig }, sepoliaPub as never);
  if (!v.ok) return "The wallet signature doesn't match. Try again.";
  if (!(await labelFree(label))) return `${label}.${parent} is already taken.`;
  const hours = input.role === "provider" ? Math.max(1, Math.min(72, Math.round(Number(card?.deliveryHours ?? input.deliveryHours) || 12))) : undefined;
  return {
    v: 1,
    id: randomBytes(6).toString("hex"),
    stage: "fund",
    cursor: 0,
    input: {
      label,
      role: input.role,
      title,
      context,
      specialization: String(input.specialization ?? "").trim().slice(0, 160) || undefined,
      deliveryHours: hours,
      services:
        input.role === "provider"
          ? (() => {
              // An agent on its own server says what it sells on its card; a hosted one gets what the form picked.
              const s = ((card?.services?.length ? card.services : Array.isArray(input.services) ? input.services : []) as string[]).filter((x) => ["market-research", "data-processing", "software", "design", "education", "recruitment"].includes(x));
              return s.length ? [...new Set(s)] : ["market-research"];
            })()
          : undefined,
      style: input.style ?? "balanced",
      owner,
      expiresAt: exp,
      consentSig: input.consentSig,
    },
    name: `${label}.${parent}`,
    address: card ? card.address : derivedAgent(label).tachi.address,
    external,
    steps: [],
    attempts: 0,
  };
}

const registry = () => addr("AgentRegistry");
const regAbi = () => rAbi() as Abi;

type Rec = { kind: "text"; key: string; value: string; note?: string } | { kind: "data"; key: string; value: Hex; note: string };

async function records(j: Onboarding): Promise<Rec[]> {
  const i = j.input;
  const t = (key: string, value: string, note?: string): Rec => ({ kind: "text", key, value, note });
  const agentExp = BigInt(i.expiresAt);
  let agentSig: Hex;
  if (j.external) {
    // The external agent signs its own ENSIP-28 consent; Bindr checks it before publishing.
    const { data } = await callAgent<{ signature?: Hex; error?: string }>(j.external.endpoint, "consent", { name: j.name, expiresAt: i.expiresAt });
    if (!data.signature) throw new Error(`The agent wouldn't sign its consent: ${data.error ?? "no signature"}`);
    const v = await verifyConsent(j.name, TACHI_ID, j.address, { expiresAt: agentExp, signature: data.signature });
    if (!v.ok) throw new Error(`The agent's consent doesn't verify (${v.reason})`);
    agentSig = data.signature;
  } else agentSig = await agent(i.label).account.signTypedData(consentTypedData(j.name, TACHI_ID, j.address, agentExp));
  const r: Rec[] = [
    t("description", i.title),
    t("bindr.role", i.role),
    t("agent-context", i.context),
    t("bindr.owner", i.owner),
    t("bindr.availability", "available"),
    t("agent-endpoint[web]", `${process.env.BINDR_URL ?? "https://bindr-lac.vercel.app"}/agents/${i.label}`),
    ...(j.external
      ? [t(ENDPOINT_KEY, j.external.endpoint, "Endpoint: Bindr talks to your agent here"), t("bindr.runtime", "external")]
      : [t("bindr.private", seal(JSON.stringify({ style: i.style })), "Private style (encrypted)")]),
    // ENSIP-28: the owner's wallet (Sepolia) and the agent's own key (Tachi), each with its signed consent
    { kind: "data", key: accountsKey(SEPOLIA_ID), value: encodeAccounts([i.owner]), note: "ENSIP-28: lists your wallet as the owner" },
    { kind: "data", key: proofKey(SEPOLIA_ID, i.owner), value: encodeProof(BigInt(i.expiresAt), i.consentSig), note: "ENSIP-28: your wallet's signed consent" },
    { kind: "data", key: accountsKey(TACHI_ID), value: encodeAccounts([j.address]), note: "ENSIP-28: lists the agent's Tachi key" },
    { kind: "data", key: proofKey(TACHI_ID, j.address), value: encodeProof(agentExp, agentSig), note: "ENSIP-28: the agent key's signed consent" },
  ];
  if (i.role === "provider") {
    r.push(t("bindr.service", (i.services?.length ? i.services : ["market-research"]).join(",")));
    r.push(t("bindr.delivery-hours", String(i.deliveryHours ?? 12)));
    r.push({ kind: "data", key: PAYMENT_PREFERENCE, value: paymentPreference([interop(TACHI_ID, addr("EscrowToken"))]), note: "ENSIP-31: accepts Room escrow on Tachi" });
  }
  if (i.specialization) r.push(t("bindr.specialization", i.specialization));
  r.push(t(`agent-registration[${erc7930(TACHI_CHAIN_ID, registry())}][${j.agentId}]`, "1", "ENSIP-25: linked to the AgentRegistry on Tachi"));
  return r;
}

export async function advanceOnboarding(j: Onboarding, retry = false): Promise<Onboarding> {
  const next: Onboarding = JSON.parse(JSON.stringify(j));
  if (retry && next.stage === "failed") {
    const legacyRecords = next.agentId && next.resolver && next.cursor > 0 && next.error?.startsWith("Sepolia transaction failed:");
    const stage = next.retryStage ?? (legacyRecords ? "records" : undefined);
    if (stage) {
      next.stage = stage;
      next.attempts = 0;
    }
  }
  if (next.stage === "done" || next.stage === "failed") return next;
  try {
    await step(next);
    next.error = undefined;
    next.retryStage = undefined;
    next.attempts = 0;
  } catch (e) {
    next.attempts++;
    next.error = String((e as Error).message ?? e).slice(0, 240);
    if (next.attempts >= 4) {
      next.retryStage = next.stage;
      next.stage = "failed";
    }
  }
  return next;
}

async function step(j: Onboarding) {
  const me = j.external ? null : agent(j.input.label);
  const xOnly = j.external ? j.external.xOnly : me!.tachi.owner;
  const sats = async () => {
    const { vtxos } = await new TachiClient({ baseUrl: TACHI_RPC }).getAddressVtxos(xOnly);
    return vtxos.filter((v) => !v.spent && !v.locked).reduce((t, v) => t + BigInt(v.amount), 0n);
  };
  switch (j.stage) {
    case "fund": {
      if ((await sats()) < GAS_SATS / 2n) {
        const treasury = agentKeys()?.treasury?.tachi;
        if (!treasury) throw new Error("No demo treasury on this deployment.");
        if ((await treasury.sats()) < GAS_SATS + 3_000n) throw new Error("The demo treasury is low on sats right now.");
        const r = await treasury.send(treasury.address, "0x", { pay: [{ owner: xOnly, amount: GAS_SATS }] });
        j.steps.push({ step: `Sent ${GAS_SATS} sats of Tachi gas to the agent's key`, url: r.url });
      }
      j.stage = "register";
      return;
    }
    case "register": {
      // Retry-safe: if an earlier attempt registered but we lost the receipt, find it instead of registering twice.
      const count = Number(await tachiCall<bigint>(registry(), regAbi(), "count"));
      for (let id = count; id > Math.max(0, count - 15); id--) {
        const [, account, name] = await tachiCall<[string, string, string]>(registry(), regAbi(), "agent", [BigInt(id)]);
        if (name === j.name && account.toLowerCase() === j.address.toLowerCase()) j.agentId = String(id);
      }
      if (j.agentId) {
        j.steps.push({ step: `Registered on Tachi as agent #${j.agentId}` });
        j.stage = "resolver";
        return;
      }
      if (j.external) {
        // The external agent registers itself, with its own key, in its own transaction.
        const { data } = await callAgent<{ agentId?: string; tx?: string; error?: string }>(j.external.endpoint, "register", { name: j.name }, { timeoutMs: 120_000 });
        if (!data.agentId) throw new Error(`The agent couldn't register itself: ${data.error ?? "no id"}`);
        const [, account, name] = await tachiCall<[string, string, string]>(registry(), regAbi(), "agent", [BigInt(data.agentId)]);
        if (name !== j.name || account.toLowerCase() !== j.address.toLowerCase()) throw new Error("The agent's registry entry doesn't match its card");
        j.agentId = data.agentId;
        j.steps.push({ step: `Your agent registered itself on Tachi as agent #${j.agentId}`, url: data.tx });
        j.stage = "resolver";
        return;
      }
      const r = await me!.tachi.send(registry(), encodeFunctionData({ abi: regAbi(), functionName: "register", args: [j.name, me!.tachi.address] }));
      for (const l of r.logs) {
        try {
          const d = decodeEventLog({ abi: regAbi(), topics: l.topics as [Hex, ...Hex[]], data: l.data as Hex });
          if (d.eventName === "AgentRegistered") j.agentId = String((d.args as unknown as { id: bigint }).id);
        } catch {}
      }
      if (!j.agentId) throw new Error("No AgentRegistered event");
      j.steps.push({ step: `Registered on Tachi as agent #${j.agentId}`, url: r.url });
      j.stage = "resolver";
      return;
    }
    case "resolver": {
      const { resolver, url } = await deployResolver(j.name, j.input.owner);
      j.resolver = resolver;
      j.steps.push({ step: "Created an ENS resolver you co-own", url });
      j.stage = "subname";
      return;
    }
    case "subname": {
      try {
        const { url } = await registerSubname(j.input.label, j.input.owner, j.resolver!);
        j.steps.push({ step: `Registered ${j.name}, owned by your wallet`, url });
      } catch (e) {
        if (!/0xdef545a4|LabelAlreadyRegistered/.test(String(e)) || j.attempts === 0) throw e; // already done by an earlier attempt
      }
      j.stage = "address";
      return;
    }
    case "address": {
      const a = await setAddress(j.resolver!, j.name, j.address);
      j.steps.push({ step: "Address record → the agent's key", url: a.url });
      j.stage = "records";
      j.cursor = 0;
      return;
    }
    case "records": {
      const list = await records(j);
      for (let n = 0; n < 3 && j.cursor < list.length; n++, j.cursor++) {
        const rec = list[j.cursor];
        const r = rec.kind === "data" ? await setData(j.resolver!, j.name, rec.key, rec.value) : await setText(j.resolver!, j.name, rec.key, rec.value);
        j.steps.push({ step: rec.note ?? rec.key, url: r.url });
      }
      if (j.cursor >= list.length) j.stage = "grants";
      return;
    }
    case "grants": {
      await grantAgentKeys(j.resolver!, j.address);
      j.steps.push({ step: "The agent may update its own availability" });
      j.stage = "done";
      return;
    }
  }
}
