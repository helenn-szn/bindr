import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { decodeEventLog, encodeFunctionData, getAddress, isAddress, verifyMessage, type Abi, type Address, type Hex } from "viem";
import { addr, erc7930, tachiCall, TACHI_CHAIN_ID } from "../chain";
import { registryAbi as rAbi } from "../data";
import { agent, agentKeys, derivedAgent, seal } from "./keys";
import { createAgentMessage } from "../messages";
import { deployResolver, grantAgentKeys, labelFree, parentName, registerSubname, setAddress, setText } from "./ensAdmin";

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
  style: Style;
  owner: Address;
  issuedAt: number;
  signature: Hex;
}

export interface Onboarding {
  v: 1;
  id: string;
  stage: "fund" | "register" | "resolver" | "subname" | "address" | "records" | "grants" | "done" | "failed";
  cursor: number;
  input: Omit<NewAgent, "signature">;
  name: string;
  address: Address;
  agentId?: string;
  resolver?: Address;
  steps: { step: string; url?: string }[];
  error?: string;
  attempts: number;
}

const message = createAgentMessage;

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
  if (!STYLES[input.style]) return "Choose a negotiation style.";
  if (!isAddress(input.owner)) return "Connect a wallet first.";
  const title = String(input.title ?? "").trim().slice(0, 48);
  const context = String(input.context ?? "").trim().slice(0, 600);
  if (title.length < 2) return "Give your agent a display name.";
  if (context.length < 20) return "Describe what your agent does in a sentence or two.";
  if (Math.abs(Date.now() - Number(input.issuedAt)) > 10 * 60_000) return "That signature is too old. Try again.";
  const owner = getAddress(input.owner);
  const ok = await verifyMessage({ address: owner, message: message({ ...input, label, owner }, parent), signature: input.signature }).catch(() => false);
  if (!ok) return "The wallet signature doesn't match. Try again.";
  if (!(await labelFree(label))) return `${label}.${parent} is already taken.`;
  const hours = input.role === "provider" ? Math.max(1, Math.min(72, Math.round(Number(input.deliveryHours) || 12))) : undefined;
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
      style: input.style,
      owner,
      issuedAt: Number(input.issuedAt),
    },
    name: `${label}.${parent}`,
    address: derivedAgent(label).tachi.address,
    steps: [],
    attempts: 0,
  };
}

const registry = () => addr("AgentRegistry");
const regAbi = () => rAbi() as Abi;

function records(j: Onboarding): [string, string][] {
  const i = j.input;
  const r: [string, string][] = [
    ["description", i.title],
    ["bindr.role", i.role],
    ["agent-context", i.context],
    ["bindr.owner", i.owner],
    ["bindr.availability", "available"],
    ["agent-endpoint[web]", `${process.env.BINDR_URL ?? "https://bindr-lac.vercel.app"}/agents/${i.label}`],
    ["bindr.private", seal(JSON.stringify({ style: i.style }))],
  ];
  if (i.role === "provider") {
    r.push(["bindr.service", "market-research"]);
    r.push(["bindr.delivery-hours", String(i.deliveryHours ?? 12)]);
  }
  if (i.specialization) r.push(["bindr.specialization", i.specialization]);
  r.push([`agent-registration[${erc7930(TACHI_CHAIN_ID, registry())}][${j.agentId}]`, "1"]);
  return r;
}

export async function advanceOnboarding(j: Onboarding): Promise<Onboarding> {
  const next: Onboarding = JSON.parse(JSON.stringify(j));
  if (next.stage === "done" || next.stage === "failed") return next;
  try {
    await step(next);
    next.error = undefined;
    next.attempts = 0;
  } catch (e) {
    next.attempts++;
    next.error = String((e as Error).message ?? e).slice(0, 240);
    if (next.attempts >= 4) next.stage = "failed";
  }
  return next;
}

async function step(j: Onboarding) {
  const me = agent(j.input.label);
  switch (j.stage) {
    case "fund": {
      if ((await me.tachi.sats()) < GAS_SATS / 2n) {
        const treasury = agentKeys()?.treasury?.tachi;
        if (!treasury) throw new Error("No demo treasury on this deployment.");
        if ((await treasury.sats()) < GAS_SATS + 3_000n) throw new Error("The demo treasury is low on sats right now.");
        const r = await treasury.send(treasury.address, "0x", { pay: [{ owner: me.tachi.owner, amount: GAS_SATS }] });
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
        if (name === j.name && account.toLowerCase() === me.tachi.address.toLowerCase()) j.agentId = String(id);
      }
      if (j.agentId) {
        j.steps.push({ step: `Registered on Tachi as agent #${j.agentId}` });
        j.stage = "resolver";
        return;
      }
      const r = await me.tachi.send(registry(), encodeFunctionData({ abi: regAbi(), functionName: "register", args: [j.name, me.tachi.address] }));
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
      const list = records(j);
      for (let n = 0; n < 3 && j.cursor < list.length; n++, j.cursor++) {
        const [k, v] = list[j.cursor];
        const r = await setText(j.resolver!, j.name, k, v);
        j.steps.push({ step: k.startsWith("agent-registration") ? "ENSIP-25: linked to the AgentRegistry on Tachi" : k === "bindr.private" ? "Private style (encrypted)" : `${k}`, url: r.url });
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
