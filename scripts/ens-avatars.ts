/**
 * ENSIP-12 avatars: points every agent's `avatar` text record at its Bindr robot face
 * (https://<app>/api/agents/<label>/avatar), so the faces show in the ENS app and ENS-aware wallets.
 *
 * Bindr's own agents are written with the team key (it owns their resolvers). People's agents are written with
 * the registrar key, which Bindr's sign-up flow granted on their resolvers; if neither may write, it's skipped.
 *
 * Usage: npm run ens:avatars            (lists what it would do, sends nothing)
 *        npm run ens:avatars -- --send  (writes the records on Sepolia; costs a little Sepolia ETH)
 */
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, decodeFunctionResult, encodeFunctionData, http, parseAbi, toHex, type Abi, type Address } from "viem";
import { sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";
import { TachiClient } from "@tachibtc/tachi-sdk-ts";
import { readEnv } from "./wallet.js";
import { accountAt } from "./fleet.js";

const APP = (process.env.BINDR_URL ?? "https://bindr-lac.vercel.app").replace(/\/$/, "");
const ROOT = process.env.BINDR_NAME ?? "bindr.eth";
const send = process.argv.includes("--send");
const env = readEnv();
if (!env.MNEMONIC) throw new Error("Run `npm run wallet` first.");
const writers = [accountAt(env.MNEMONIC, 0), accountAt(env.MNEMONIC, 20)]; // team, then the scoped registrar
const transport = http(process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com");
const pub = createPublicClient({ chain: sepolia, transport });
const tachi = new TachiClient({ baseUrl: "https://rpc-signet.tachibtc.com" });
const resolverAbi = parseAbi(["function setText(bytes name, string key, string value)"]);
const registryAbi = JSON.parse(readFileSync(new URL("../abi/AgentRegistry.json", import.meta.url), "utf8")) as Abi;
const state = JSON.parse(readFileSync(new URL("../ens-state.json", import.meta.url), "utf8")) as { agents: Record<string, { resolver?: Address }> };
const dns = (name: string) => toHex(packetToBytes(name));

async function tcall<T>(to: Address, fn: string, args: readonly unknown[] = []) {
  const r = await tachi.evmCall({ from: "0x0000000000000000000000000000000000000001", to, data: encodeFunctionData({ abi: registryAbi, functionName: fn, args }) });
  if (r.status !== 1) throw new Error(`${fn} reverted`);
  const data = (r.return_data?.startsWith("0x") ? r.return_data : `0x${r.return_data ?? ""}`) as `0x${string}`;
  return decodeFunctionResult({ abi: registryAbi, functionName: fn, data }) as T;
}

const reg = await pub.getEnsText({ name: normalize(ROOT), key: "bindr.agent-registry" });
if (!reg) throw new Error(`${ROOT} has no bindr.agent-registry record`);
const registry = `0x${reg.slice(-40)}` as Address;
const count = Number(await tcall<bigint>(registry, "count"));
console.log(`${count} agents in the registry. Avatars served from ${APP}/api/agents/<label>/avatar\n`);

for (let id = 1; id <= count; id++) {
  const [, , name] = await tcall<[Address, Address, string]>(registry, "agent", [BigInt(id)]);
  if (!name.endsWith(`.${ROOT}`)) continue;
  const label = name.slice(0, -ROOT.length - 1);
  const url = `${APP}/api/agents/${label}/avatar`;
  const current = await pub.getEnsText({ name: normalize(name), key: "avatar" }).catch(() => null);
  if (current === url) {
    console.log(`✓ ${name} already set`);
    continue;
  }
  const resolver = state.agents[label]?.resolver ?? ((await pub.getEnsResolver({ name: normalize(name) }).catch(() => null)) as Address | null);
  if (!resolver) {
    console.log(`✗ ${name}: no resolver found`);
    continue;
  }
  let done = false;
  for (const w of writers) {
    try {
      const { request } = await pub.simulateContract({ account: w, address: resolver, abi: resolverAbi, functionName: "setText", args: [dns(name), "avatar", url] });
      if (!send) {
        console.log(`→ ${name}: would set avatar (as ${w.address === writers[0].address ? "team" : "registrar"})`);
      } else {
        const hash = await createWalletClient({ chain: sepolia, transport, account: w }).writeContract(request);
        await pub.waitForTransactionReceipt({ hash });
        console.log(`✓ ${name}: avatar set  https://sepolia.etherscan.io/tx/${hash}`);
      }
      done = true;
      break;
    } catch {
      /* this key may not write here: try the next */
    }
  }
  if (!done) console.log(`✗ ${name}: neither the team nor the registrar key may write its records (its owner can set it in the ENS app)`);
}
if (!send) console.log(`\nNothing sent. Run  npm run ens:avatars -- --send  to write them.`);
