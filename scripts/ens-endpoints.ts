/**
 * Points every agent's ENSIP-26 endpoints at the live dashboard.
 *
 *   npm run ens:endpoints                       (uses https://bindr-lac.vercel.app)
 *   $env:BINDR_URL="https://..."; npm run ens:endpoints
 *
 * Updates agent-endpoint[a2a] and agent-endpoint[web] on each agent's resolver (Sepolia),
 * skipping records that already match. Safe to re-run.
 */
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, toHex, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";
import { permissionedResolverSetTextSnippet } from "@ensdomains/ensjs-abi/v2/permissionedResolver";
import { readEnv } from "./wallet.js";
import { FLEET, accountAt } from "./fleet.js";

const env = readEnv();
if (!env.MNEMONIC) throw new Error("Run `npm run wallet` first.");
const URL_BASE = (process.env.BINDR_URL ?? "https://bindr-lac.vercel.app").replace(/\/$/, "");
const state = JSON.parse(readFileSync(new URL("../ens-state.json", import.meta.url), "utf8")) as {
  agents: Record<string, { name: string; resolver: Address }>;
};
const transport = http(process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com");
const pub = createPublicClient({ chain: sepolia, transport });
const wallet = createWalletClient({ chain: sepolia, transport, account: accountAt(env.MNEMONIC, 0) });
const dns = (name: string): Hex => toHex(packetToBytes(normalize(name)));

console.log(`Pointing agent endpoints at ${URL_BASE}\n`);
for (const a of FLEET) {
  const s = state.agents[a.label];
  if (!s?.resolver) continue;
  const want = {
    "agent-endpoint[a2a]": `${URL_BASE}/api/agents/${a.label}/a2a`,
    "agent-endpoint[web]": `${URL_BASE}/agents/${a.label}`,
  };
  for (const [key, value] of Object.entries(want)) {
    const now = await pub.getEnsText({ name: normalize(s.name), key }).catch(() => null);
    if (now === value) {
      console.log(`  ok    ${s.name} ${key}`);
      continue;
    }
    const hash = await wallet.writeContract({
      address: s.resolver,
      abi: permissionedResolverSetTextSnippet,
      functionName: "setText",
      args: [dns(s.name), key, value],
      gas: 1_500_000n,
    });
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error(`${s.name} ${key} failed: https://sepolia.etherscan.io/tx/${hash}`);
    console.log(`  set   ${s.name} ${key}  https://sepolia.etherscan.io/tx/${hash}`);
  }
}
console.log("\nDone. Agent pages and A2A cards now resolve from ENS to the live dashboard.");
