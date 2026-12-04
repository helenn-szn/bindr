/**
 * A second service on Bindr: data processing.
 *
 *   1. bindr.eth publishes the versioned rulebook  bindr.rulebook[data-processing][1]  (+ its pointer)
 *   2. three of Bindr's sellers add it to what they sell:  bindr.service = "market-research,data-processing"
 *      (Nexus, Atlas and Scout; Insight and Oracle stay research-only)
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
const transport = http(process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com");
const pub = createPublicClient({ chain: sepolia, transport });
const wallet = createWalletClient({ chain: sepolia, transport, account: team });
const state = JSON.parse(readFileSync(new URL("../ens-state.json", import.meta.url), "utf8")) as {
  parent: { name: string; resolver: Address };
  agents: Record<string, { name: string; resolver: Address }>;
};
const dep = JSON.parse(readFileSync(new URL("../deployments/tachi-signet.json", import.meta.url), "utf8"));
const resolverAbi = parseAbi(["function setText(bytes name, string key, string value)"]);
const dns = (name: string): Hex => toHex(packetToBytes(normalize(name)));
const scan = (h: string) => `https://sepolia.etherscan.io/tx/${h}`;
const text = (name: string, key: string) => pub.getEnsText({ name: normalize(name), key }).catch(() => null);

async function setText(resolver: Address, name: string, key: string, value: string): Promise<string | undefined> {
  if ((await text(name, key)) === value) return void console.log(`  ✓ ${name}  ${key} already set`);
  if (!send) return void console.log(`  → ${name}  ${key} = ${value.length > 70 ? value.slice(0, 70) + "…" : value}`);
  const args = [dns(name), key, value] as const;
  await pub.simulateContract({ address: resolver, abi: resolverAbi, functionName: "setText", args, account: team });
  const est = await pub.estimateContractGas({ address: resolver, abi: resolverAbi, functionName: "setText", args, account: team });
  const hash = await wallet.writeContract({ address: resolver, abi: resolverAbi, functionName: "setText", args, gas: (est * 140n) / 100n });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`setText ${key} failed: ${scan(hash)}`);
  console.log(`  ✓ ${name}  ${key}  ${scan(hash)}`);
  return scan(hash);
}

const root = state.parent.name;
const rule = {
  id: "data-processing",
  version: 1,
  service: "data-processing",
  maxDeliveryHours: 12,
  evaluationHours: 24,
  negotiationMinutes: 120,
  // Delivery is checked exactly (the evaluator re-runs every question), so fit is the trial's measured accuracy.
  verification: "deterministic: the delivery evaluator re-runs every question on the dataset; pay only if all answers match",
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

console.log(`\n[1/2] Rulebook on ${root}`);
const out: Record<string, string | undefined> = {};
out.rulebook = await setText(state.parent.resolver, root, "bindr.rulebook[data-processing][1]", canonical(rule));
out.pointer = await setText(state.parent.resolver, root, "bindr.rulebook[data-processing]", "1");

console.log("\n[2/2] Sellers that add data processing");
for (const label of ["nexus", "atlas", "scout"]) {
  const a = state.agents[label];
  if (!a) continue;
  out[label] = await setText(a.resolver, a.name, "bindr.service", "market-research,data-processing");
}

if (send) {
  const file = new URL("../evidence/services.json", import.meta.url);
  const prev = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  writeFileSync(file, JSON.stringify({ ...prev, ...Object.fromEntries(Object.entries(out).filter(([, v]) => v)) }, null, 2));
  console.log("\nSaved links to evidence/services.json");
} else console.log("\nNothing sent. Run  npm run ens:services -- --send  to write these on Sepolia.");
