/**
 * Links every agent's ENS name to its entry in Bindr's AgentRegistry on Tachi (ENSIP-25).
 *
 *   npm run ens:link        (after ens:setup, deploy:signet and fund-agents; safe to re-run)
 *
 * 1. On Tachi: each agent registers itself in AgentRegistry with its ENS name (its own key
 *    sends the transaction, so the agent owns its registry entry).
 * 2. On Sepolia: the team writes the ENSIP-25 record on the agent's ENS name:
 *      agent-registration[<ERC-7930 address of the registry on Tachi>][<agentId>] = "1"
 *    so anyone can check, from the name alone, that the registry entry really belongs to it.
 * 3. On bindr.eth: records pointing at the Bindr router on Tachi, so apps can find the Rooms.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  encodeFunctionData,
  http,
  toHex,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";
import {
  permissionedResolverMulticallSnippet,
  permissionedResolverSetTextSnippet,
} from "@ensdomains/ensjs-abi/v2/permissionedResolver";
import { Tachi } from "./tachi.js";
import { readEnv } from "./wallet.js";
import { FLEET, accountAt, keyAt } from "./fleet.js";

const env = readEnv();
if (!env.MNEMONIC) throw new Error("Run `npm run wallet` first.");
const dep = JSON.parse(readFileSync(new URL("../deployments/tachi-signet.json", import.meta.url), "utf8"));
const registryAbi = JSON.parse(readFileSync(new URL("../abi/AgentRegistry.json", import.meta.url), "utf8")) as Abi;
const REGISTRY: Address = dep.AgentRegistry.address;
const ROUTER: Address = dep.Bindr.address;
const TACHI_CHAIN_ID = 0x54434849;

const STATE = new URL("../ens-state.json", import.meta.url);
if (!existsSync(STATE)) throw new Error("No ens-state.json: run `npm run ens:setup` first.");
type AgentState = { name: string; address: Address; resolver?: Address; subname?: boolean; agentId?: string; linked?: boolean };
const state = JSON.parse(readFileSync(STATE, "utf8")) as {
  parent: { name: string; resolver: Address; linked?: boolean };
  agents: Record<string, AgentState>;
};
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2));

/** ERC-7930 interoperable address: version 1, EVM chain type, chain reference, 20-byte address. */
export function erc7930(chainId: number, address: Address): Hex {
  const ref = chainId.toString(16).padStart(2, "0");
  const refHex = ref.length % 2 ? "0" + ref : ref;
  const refLen = (refHex.length / 2).toString(16).padStart(2, "0");
  return `0x00010000${refLen}${refHex}14${address.slice(2).toLowerCase()}` as Hex;
}
const REGISTRY_7930 = erc7930(TACHI_CHAIN_ID, REGISTRY);

// Sepolia client for the team (ENS owner)
const team = accountAt(env.MNEMONIC, 0);
const transport = http(process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com");
const pub = createPublicClient({ chain: sepolia, transport });
const wallet = createWalletClient({ chain: sepolia, transport, account: team });
const dns = (name: string): Hex => toHex(packetToBytes(normalize(name)));

async function setTexts(label: string, resolver: Address, name: string, texts: Record<string, string>) {
  for (let i = 0; i < 20 && !(await pub.getCode({ address: resolver }))?.length; i++) await new Promise((r) => setTimeout(r, 3_000));
  const calls = Object.entries(texts).map(([k, v]) =>
    encodeFunctionData({ abi: permissionedResolverSetTextSnippet, functionName: "setText", args: [dns(name), k, v] }),
  );
  const hash = await wallet.writeContract({
    address: resolver,
    abi: permissionedResolverMulticallSnippet,
    functionName: "multicall",
    args: [calls],
    gas: 1_500_000n,
  });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${label} failed: https://sepolia.etherscan.io/tx/${hash}`);
  console.log(`  ${label}  https://sepolia.etherscan.io/tx/${hash}`);
}

console.log(`AgentRegistry on Tachi ${REGISTRY}\nERC-7930 ${REGISTRY_7930}\n`);

for (const a of FLEET) {
  const s = state.agents[a.label];
  if (!s?.resolver || !s.subname) {
    console.log(`${a.label}: not set up in ENS yet, skipping (run npm run ens:setup)`);
    continue;
  }
  console.log(s.name);

  // 1. Register on Tachi, sent by the agent's own key
  if (!s.agentId) {
    const agent = new Tachi(keyAt(env.MNEMONIC, a.index));
    const r = await agent.send("  register on Tachi", {
      to: REGISTRY,
      data: encodeFunctionData({ abi: registryAbi, functionName: "register", args: [s.name, agent.address] }),
    });
    const log = r.logs
      .map((l) => {
        try {
          return decodeEventLog({ abi: registryAbi, topics: l.topics as [Hex, ...Hex[]], data: l.data as Hex });
        } catch {
          return null;
        }
      })
      .find((d) => d?.eventName === "AgentRegistered");
    if (!log) throw new Error("No AgentRegistered event in the receipt");
    s.agentId = String((log.args as unknown as { id: bigint }).id);
    save();
    console.log(`  agentId ${s.agentId}`);
  }

  // 2. ENSIP-25 record on the agent's ENS name
  if (!s.linked) {
    await setTexts("ENSIP-25 record", s.resolver, s.name, {
      [`agent-registration[${REGISTRY_7930}][${s.agentId}]`]: "1",
    });
    s.linked = true;
    save();
  }
}

// 3. bindr.eth points apps at the Rooms on Tachi
if (!state.parent.linked) {
  await setTexts(`records ${state.parent.name}`, state.parent.resolver, state.parent.name, {
    "bindr.rooms": erc7930(TACHI_CHAIN_ID, ROUTER),
    "bindr.agent-registry": REGISTRY_7930,
    "bindr.network": "tachi-signet",
  });
  state.parent.linked = true;
  save();
}

// Verify through ENS, as any app would
console.log("\nChecking through ENS:");
for (const a of FLEET) {
  const s = state.agents[a.label];
  if (!s?.agentId) continue;
  const v = await pub
    .getEnsText({ name: normalize(s.name), key: `agent-registration[${REGISTRY_7930}][${s.agentId}]` })
    .catch(() => null);
  console.log(`  ${v ? "ok " : "!! "} ${s.name.padEnd(28)} agentId ${s.agentId}`);
}
console.log("\nSaved ens-state.json");
