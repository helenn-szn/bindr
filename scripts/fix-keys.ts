/**
 * One-off repair: makes each agent's ENS address, AgentRegistry account and Tachi msg.sender
 * the same address.
 *
 * Tachi transactions carry only a 32-byte x-only key, so Tachi's msg.sender is the address of
 * the even-Y point. Agents whose derived key had an odd-Y point were set up in ENS with an
 * address that is not their msg.sender on Tachi. keyAt() now normalises those keys (same
 * x-only key, so the same VTXOs), and this script moves their records to the new address:
 *
 *   Sepolia  team sets the agent's ENS address record, and lets the new address edit
 *            agent-context and bindr.availability (as ens:setup did for the old one)
 *   Tachi    the agent calls AgentRegistry.setAccount(agentId, newAddress) itself
 *
 *   npm run fix-keys      (safe to re-run; agents already consistent are skipped)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, createWalletClient, encodeFunctionData, http, toHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";
import {
  permissionedResolverGrantSetterRolesSnippet,
  permissionedResolverSetAddressSnippet,
  permissionedResolverSetTextSnippet,
} from "@ensdomains/ensjs-abi/v2/permissionedResolver";
import { Tachi } from "./tachi.js";
import { readEnv } from "./wallet.js";
import { FLEET, accountAt, keyAt, rawKeyAt } from "./fleet.js";
import { REGISTRY, call, registryAbi } from "./bindr.js";

const env = readEnv();
if (!env.MNEMONIC) throw new Error("Run `npm run wallet` first.");
const M = env.MNEMONIC;

const STATE = new URL("../ens-state.json", import.meta.url);
const state = JSON.parse(readFileSync(STATE, "utf8")) as {
  agents: Record<string, { name: string; address: Address; resolver: Address; agentId?: string }>;
};
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2));

const team = accountAt(M, 0);
const transport = http(process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com");
const pub = createPublicClient({ chain: sepolia, transport });
const wallet = createWalletClient({ chain: sepolia, transport, account: team });
const dns = (name: string): Hex => toHex(packetToBytes(normalize(name)));

async function write(label: string, address: Address, abi: readonly unknown[], functionName: string, args: readonly unknown[]) {
  const hash = await wallet.writeContract({ address, abi, functionName, args, gas: 1_500_000n } as never);
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${label} failed: https://sepolia.etherscan.io/tx/${hash}`);
  console.log(`  ${label}  https://sepolia.etherscan.io/tx/${hash}`);
}

let changed = 0;
for (const a of FLEET) {
  const s = state.agents[a.label];
  if (!s) continue;
  const oldAddr = privateKeyToAccount(rawKeyAt(M, a.index)).address;
  const newAddr = accountAt(M, a.index).address;
  const tachi = new Tachi(keyAt(M, a.index));
  if (tachi.address.toLowerCase() !== newAddr.toLowerCase()) throw new Error(`${a.label}: key normalisation mismatch`);

  const ensAddr = await pub.getEnsAddress({ name: normalize(s.name) }).catch(() => null);
  const [, account] = s.agentId
    ? await call<[Address, Address, string]>(tachi, REGISTRY, registryAbi, "agent", [BigInt(s.agentId)])
    : [null, null];
  const ensOk = ensAddr?.toLowerCase() === newAddr.toLowerCase();
  const regOk = !s.agentId || account?.toLowerCase() === newAddr.toLowerCase();
  if (ensOk && regOk) {
    console.log(`ok   ${s.name.padEnd(26)} ${newAddr}`);
    continue;
  }
  changed++;
  console.log(`fix  ${s.name.padEnd(26)} ${oldAddr} -> ${newAddr}`);

  if (!ensOk) {
    await write("ENS address record", s.resolver, permissionedResolverSetAddressSnippet, "setAddress", [dns(s.name), 60n, newAddr]);
    for (const key of ["agent-context", "bindr.availability"]) {
      const setter = encodeFunctionData({ abi: permissionedResolverSetTextSnippet, functionName: "setText", args: ["0x", key, ""] });
      await write(`agent may edit ${key}`, s.resolver, permissionedResolverGrantSetterRolesSnippet, "grantSetterRoles", [setter, newAddr]);
    }
  }
  if (!regOk) {
    await tachi.send("  AgentRegistry.setAccount", {
      to: REGISTRY,
      data: encodeFunctionData({ abi: registryAbi, functionName: "setAccount", args: [BigInt(s.agentId!), newAddr] }),
    });
  }
  s.address = newAddr;
  save();
}

console.log(changed ? `\nFixed ${changed} agents. Next: npm run coordinator, then npm run room:run` : "\nAll agents already consistent.");
