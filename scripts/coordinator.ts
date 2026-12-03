/**
 * The Bindr coordinator.
 *
 * It finds provider agents without a hard-coded list, checks each one through ENS, and signs
 * an admission attestation that the Room contract on Tachi verifies before a provider can be
 * awarded anything.
 *
 *   Discovery   AgentRegistry on Tachi lists every registered agent and its ENS name.
 *   Identity    The ENS name's address record must equal the registry account, and the name
 *               must carry the ENSIP-25 record pointing back at that registry entry. Both
 *               directions have to agree, so neither side can claim the other alone.
 *   Capability  bindr.role, bindr.service and bindr.availability come from ENS (ENSIP-26 style
 *               records the agent can partly edit itself).
 *   Reputation  trustedScore from AgentRegistry, counting only raters the Room trusts.
 *
 * The attestation records the Ethereum block the records were read at and a hash of them,
 * so anyone can re-read ENS at that block and check the coordinator's decision.
 *
 * CLI:  npm run coordinator                      check every provider for market-research
 *       npm run coordinator -- insight.bindr.eth check one name
 */
import { keccak256, stringToHex, type Address, type Hex, type PrivateKeyAccount } from "viem";
import { normalize } from "viem/ens";
import { pathToFileURL } from "node:url";
import { Tachi } from "./tachi.js";
import {
  DOMAIN,
  REGISTRY,
  REGISTRY_7930,
  TYPES,
  call,
  ens,
  registryAbi,
  type AdmissionMsg,
} from "./bindr.js";
import { POLICY, canonical, type Policy } from "./policy.js";

export const RECORD_KEYS = [
  "bindr.role",
  "bindr.service",
  "bindr.availability",
  "bindr.specialization",
  "bindr.delivery-hours",
  "agent-context",
  "agent-endpoint[a2a]",
  "agent-endpoint[web]",
] as const;

export interface RegistryEntry {
  agentId: bigint;
  owner: Address;
  account: Address;
  name: string;
}

export interface Profile {
  name: string;
  agentId: bigint;
  address: Address | null; // ENS address record
  registryAccount: Address;
  registryOwner: Address; // the Tachi key that registered the agent (its msg.sender)
  records: Record<string, string>;
  ensip25: string | null; // value of agent-registration[<registry>][<agentId>]
  reputation: { n: number; avg: number };
  ethBlock: bigint;
  recordsHash: Hex;
}

export interface Check {
  rule: string;
  pass: boolean;
  detail: string;
}

/** Every agent in AgentRegistry on Tachi (id, owner, account, ENS name). */
export async function registryEntries(reader: Tachi): Promise<RegistryEntry[]> {
  const count = await call<bigint>(reader, REGISTRY, registryAbi, "count");
  const out: RegistryEntry[] = [];
  for (let id = 1n; id <= count; id++) {
    const [owner, account, name] = await call<[Address, Address, string]>(reader, REGISTRY, registryAbi, "agent", [id]);
    out.push({ agentId: id, owner, account, name });
  }
  return out;
}

const text = (name: string, key: string, blockNumber: bigint) =>
  ens.getEnsText({ name: normalize(name), key, blockNumber }).catch(() => null);

/** Reads an agent's ENS records at one Ethereum block, plus its trusted reputation on Tachi. */
export async function profile(
  reader: Tachi,
  entry: RegistryEntry,
  trustedRaters: Address[],
  ethBlock?: bigint,
): Promise<Profile> {
  const block = ethBlock ?? (await ens.getBlockNumber()) - 2n; // a couple of blocks back, so every RPC node has it
  const name = entry.name;
  const [address, ensip25, ...values] = await Promise.all([
    ens.getEnsAddress({ name: normalize(name), blockNumber: block }).catch(() => null),
    text(name, `agent-registration[${REGISTRY_7930}][${entry.agentId}]`, block),
    ...RECORD_KEYS.map((k) => text(name, k, block)),
  ]);
  const records: Record<string, string> = {};
  RECORD_KEYS.forEach((k, i) => {
    if (values[i] != null) records[k] = values[i] as string;
  });
  const [n, avg] = trustedRaters.length
    ? await call<[bigint, bigint]>(reader, REGISTRY, registryAbi, "trustedScore", [entry.agentId, trustedRaters])
    : [0n, 0n];

  const p = {
    name,
    agentId: entry.agentId,
    address: address ?? null,
    registryAccount: entry.account,
    registryOwner: entry.owner,
    records,
    ensip25: ensip25 ?? null,
    reputation: { n: Number(n), avg: Number(avg) },
    ethBlock: block,
  };
  return { ...p, recordsHash: hashProfile(p) };
}

/** The exact JSON the records hash covers. Published with each admission so anyone can recompute it. */
export function profileJson(p: Omit<Profile, "recordsHash">) {
  return canonical({
    name: p.name,
    agentId: p.agentId.toString(),
    address: p.address?.toLowerCase() ?? null,
    ensip25: p.ensip25,
    records: p.records,
    ethBlock: p.ethBlock.toString(),
    registry: REGISTRY_7930,
  });
}
export const hashProfile = (p: Omit<Profile, "recordsHash">): Hex => keccak256(stringToHex(profileJson(p)));

/** The admission checks, in plain language. All must pass. */
export function checks(p: Profile, policy: Policy = POLICY): Check[] {
  const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
  const r = p.records;
  return [
    {
      rule: "ENS name resolves to an address",
      pass: !!p.address,
      detail: p.address ?? "no address record",
    },
    {
      rule: "ENS address matches the AgentRegistry account",
      pass: same(p.address, p.registryAccount),
      detail: `ENS ${p.address ?? "-"} / registry ${p.registryAccount}`,
    },
    {
      rule: "ENS address is the key that controls the registry entry on Tachi",
      pass: same(p.address, p.registryOwner),
      detail: `registry owner ${p.registryOwner}`,
    },
    {
      rule: "ENS name links back to its registry entry (ENSIP-25)",
      pass: p.ensip25 === "1",
      detail: `agent-registration[…][${p.agentId}] = ${p.ensip25 ?? "missing"}`,
    },
    {
      rule: "Registered as a provider",
      pass: r["bindr.role"] === "provider",
      detail: `bindr.role = ${r["bindr.role"] ?? "missing"}`,
    },
    {
      rule: `Offers the Room's service (${policy.service})`,
      pass: r["bindr.service"] === policy.service,
      detail: `bindr.service = ${r["bindr.service"] ?? "missing"}`,
    },
    {
      rule: "Available for work",
      pass: r["bindr.availability"] === "available",
      detail: `bindr.availability = ${r["bindr.availability"] ?? "missing"}`,
    },
    {
      rule: `Trusted reputation at least ${policy.minReputation} (new agents allowed)`,
      pass: p.reputation.n === 0 || p.reputation.avg >= policy.minReputation,
      detail: p.reputation.n ? `${p.reputation.avg}/100 from ${p.reputation.n} trusted ratings` : "no trusted ratings yet",
    },
  ];
}

/** Signs the attestation the Room contract checks in admit(). */
export function signAdmission(coordinator: PrivateKeyAccount, a: AdmissionMsg): Promise<Hex> {
  return coordinator.signTypedData({ domain: DOMAIN, types: TYPES, primaryType: "Admission", message: a });
}

/** Discovery: providers in the registry whose ENS records say they offer the policy's service. */
export async function discover(reader: Tachi, trustedRaters: Address[], policy: Policy = POLICY) {
  const entries = await registryEntries(reader);
  const ethBlock = (await ens.getBlockNumber()) - 2n;
  const profiles = await Promise.all(entries.map((e) => profile(reader, e, trustedRaters, ethBlock)));
  return profiles
    .filter((p) => p.records["bindr.role"] === "provider" && p.records["bindr.service"] === policy.service)
    .map((p) => ({ profile: p, checks: checks(p, policy) }));
}

// ---------------------------------------------------------------- CLI

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { readEnv } = await import("./wallet.js");
  const { keyAt } = await import("./fleet.js");
  const env = readEnv();
  if (!env.MNEMONIC) throw new Error("Run `npm run wallet` first.");
  const reader = new Tachi(keyAt(env.MNEMONIC, 11));
  const { accountAt } = await import("./fleet.js");
  const trusted = [accountAt(env.MNEMONIC, 10).address]; // the DAO's delivery evaluator
  const only = process.argv[2];

  const entries = await registryEntries(reader);
  console.log(`AgentRegistry on Tachi lists ${entries.length} agents.\n`);
  const chosen = only ? entries.filter((e) => e.name === only) : entries;
  if (only && !chosen.length) throw new Error(`${only} is not in AgentRegistry`);

  for (const e of chosen) {
    const p = await profile(reader, e, trusted);
    if (!only && p.records["bindr.role"] !== "provider") continue;
    const cs = checks(p);
    const ok = cs.every((c) => c.pass);
    console.log(`${ok ? "ADMIT " : "REJECT"}  ${p.name}  (agentId ${p.agentId}, ENS read at Sepolia block ${p.ethBlock})`);
    for (const c of cs) console.log(`   ${c.pass ? "ok" : "!!"}  ${c.rule.padEnd(58)} ${c.detail}`);
    console.log(`   records hash ${p.recordsHash}\n`);
  }
}
