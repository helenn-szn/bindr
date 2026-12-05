/**
 * More services on Bindr: data processing, software development, and creative & design.
 *
 *   1. bindr.eth publishes a versioned rulebook for each: bindr.rulebook[data-processing][1], [software][1], [design][1]
 *   2. Sellers list what they sell in bindr.service (comma-separated):
 *        Insight  research + software           Oracle  research + software + design
 *        Atlas    research + data + design      Nexus, Scout, freelance (a person's agent)  all four
 *
 * Usage: npm run ens:services            (shows what it would write)
 *        npm run ens:services -- --send  (writes on Sepolia with the team key; safe to re-run)
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseAbi, toHex, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";
import { readEnv } from "./wallet.js";
import { accountAt } from "./fleet.js";
import { canonical } from "./policy.js";
import { TACHI_ID, erc7930, paymentPreference } from "../web/lib/ensips.js";

const send = process.argv.includes("--send");
const env = readEnv();
if (!env.MNEMONIC) throw new Error("Run `npm run wallet` first.");
const team = accountAt(env.MNEMONIC, 0);
const registrar = accountAt(env.MNEMONIC, 20); // Bindr's sign-up flow gave it roles on people's agents' resolvers
const transport = http(process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com");
const pub = createPublicClient({ chain: sepolia, transport });
const state = JSON.parse(readFileSync(new URL("../ens-state.json", import.meta.url), "utf8")) as {
  parent: { name: string; resolver: Address };
  agents: Record<string, { name: string; resolver: Address }>;
};
const dep = JSON.parse(readFileSync(new URL("../deployments/tachi-signet.json", import.meta.url), "utf8"));
const resolverAbi = parseAbi(["function setText(bytes name, string key, string value)"]);
const dns = (name: string): Hex => toHex(packetToBytes(normalize(name)));
const scan = (h: string) => `https://sepolia.etherscan.io/tx/${h}`;
const text = (name: string, key: string) => pub.getEnsText({ name: normalize(name), key }).catch(() => null);

async function setText(resolver: Address, name: string, key: string, value: string, account = team): Promise<string | undefined> {
  const wallet = createWalletClient({ chain: sepolia, transport, account });
  if ((await text(name, key)) === value) return void console.log(`  ✓ ${name}  ${key} already set`);
  if (!send) return void console.log(`  → ${name}  ${key} = ${value.length > 70 ? value.slice(0, 70) + "…" : value}`);
  const args = [dns(name), key, value] as const;
  await pub.simulateContract({ address: resolver, abi: resolverAbi, functionName: "setText", args, account });
  const est = await pub.estimateContractGas({ address: resolver, abi: resolverAbi, functionName: "setText", args, account });
  const hash = await wallet.writeContract({ address: resolver, abi: resolverAbi, functionName: "setText", args, gas: (est * 140n) / 100n });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`setText ${key} failed: ${scan(hash)}`);
  console.log(`  ✓ ${name}  ${key}  ${scan(hash)}`);
  return scan(hash);
}

const root = state.parent.name;
const base = {
  version: 1,
  maxDeliveryHours: 12,
  evaluationHours: 24,
  negotiationMinutes: 120,
  priorities: {
    balanced: { fit: 35, reputation: 30, price: 20, speed: 15 },
    quality: { fit: 50, reputation: 30, price: 10, speed: 10 },
    price: { fit: 25, reputation: 20, price: 45, speed: 10 },
    speed: { fit: 25, reputation: 20, price: 15, speed: 40 },
  },
  neutralReputation: 50,
  minReputation: 40,
  topN: 1,
  rankQuorum: 2,
  deliveryQuorum: 1,
  paymentAsset: paymentPreference([erc7930(TACHI_ID, dep.EscrowToken.address)]),
};
const rules = [
  { ...base, id: "data-processing", service: "data-processing", verification: "deterministic: the delivery evaluator re-runs every question on the dataset; pay only if all answers match" },
  { ...base, id: "software", service: "software", verification: "deterministic: the delivery evaluator runs every test, hidden ones included, in a QuickJS sandbox; pay only if all pass" },
  {
    ...base,
    id: "design",
    service: "design",
    verification: "fixed checks first (a safe self-contained SVG, every requested colour, the name when asked, a palette and tagline for brand kits), then the delivery evaluator judges fit to the brief",
  },
  {
    ...base,
    id: "education",
    service: "education",
    verification: "fixed checks first (every required section; 3+ dated sources for a summary; 3+ objectives and a 5+ question quiz with answers for a lesson; length), then the delivery evaluator judges accuracy and level",
  },
  {
    ...base,
    id: "recruitment",
    service: "recruitment",
    verification: "deterministic: sellers see anonymised candidates; every shortlisted id must exist, meet every must-have and appear once, and the reasons must not mention protected traits",
  },
];

console.log(`\n[1/2] Rulebooks on ${root}`);
const out: Record<string, string | undefined> = {};
for (const rule of rules) {
  out[`${rule.id}.rulebook`] = await setText(state.parent.resolver, root, `bindr.rulebook[${rule.id}][1]`, canonical(rule));
  out[`${rule.id}.pointer`] = await setText(state.parent.resolver, root, `bindr.rulebook[${rule.id}]`, "1");
}

console.log("\n[2/2] What each of Bindr's sellers sells");
const SELLS: Record<string, string> = {
  insight: "market-research,software,education",
  oracle: "market-research,software,design,recruitment",
  atlas: "market-research,data-processing,design,education,recruitment",
  nexus: "market-research,data-processing,software,design,education,recruitment",
  scout: "market-research,data-processing,software,design,education,recruitment",
};
// People's own sellers on their own servers sell everything their card lists (written with the registrar key).
const PEOPLE: Record<string, string> = { freelance: "market-research,data-processing,software,design,education,recruitment" };
for (const [label, services] of Object.entries(PEOPLE)) {
  const name = `${label}.${root}`;
  const resolver = (await pub.getEnsResolver({ name: normalize(name) }).catch(() => null)) as Address | null;
  if (!resolver) {
    console.log(`  ✗ ${name}: no resolver`);
    continue;
  }
  try {
    out[label] = await setText(resolver, name, "bindr.service", services, registrar);
  } catch (e) {
    console.log(`  ✗ ${name}: the registrar key can't write here (${String((e as Error).message).slice(0, 80)})`);
  }
}
for (const [label, services] of Object.entries(SELLS)) {
  const a = state.agents[label];
  if (!a) continue;
  out[label] = await setText(a.resolver, a.name, "bindr.service", services);
}

if (send) {
  const file = new URL("../evidence/services.json", import.meta.url);
  const prev = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  writeFileSync(file, JSON.stringify({ ...prev, ...Object.fromEntries(Object.entries(out).filter(([, v]) => v)) }, null, 2));
  console.log("\nSaved links to evidence/services.json");
} else console.log("\nNothing sent. Run  npm run ens:services -- --send  to write these on Sepolia.");
