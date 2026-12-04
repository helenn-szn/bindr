/**
 * Checks Bindr's live state on ENS (Sepolia) and Tachi (Bitcoin Signet), like any outside app would,
 * and prints a link for each claim. Read-only: no keys, nothing is sent.
 *
 *   npm run verify            # everything
 *   npm run verify -- 4       # also re-checks Room 4 in detail
 *
 * Starts from one fact only: the name bindr.eth. Everything else is discovered from there.
 */
import { createPublicClient, decodeFunctionResult, encodeFunctionData, http, type Abi, type Address } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { TachiClient } from "@tachibtc/tachi-sdk-ts";
import { readFileSync } from "node:fs";
import { PAYMENT_PREFERENCE, SEPOLIA_ID, TACHI_ID, erc7930, getEnsData, ownedAccounts, parse7930List } from "../web/lib/ensips.js";

const ROOT = process.env.BINDR_NAME ?? "bindr.eth";
const EXPLORER = "https://signet.tachibtcscan.com";
const ENS_APP = "https://sepolia.app.ens.domains";
const ens = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com") });
const tachi = new TachiClient({ baseUrl: "https://rpc-signet.tachibtc.com" });
const abi = (f: string) => JSON.parse(readFileSync(new URL(`../abi/${f}.json`, import.meta.url), "utf8")) as Abi;
const registryAbi = abi("AgentRegistry");
const bindrAbi = abi("IBindr");

async function call<T>(to: Address, a: Abi, fn: string, args: readonly unknown[] = []): Promise<T> {
  const r = await tachi.evmCall({ from: "0x0000000000000000000000000000000000000001", to, data: encodeFunctionData({ abi: a, functionName: fn, args }) });
  if (r.status !== 1) throw new Error(`${fn} reverted`);
  const data = (r.return_data?.startsWith("0x") ? r.return_data : `0x${r.return_data ?? ""}`) as `0x${string}`;
  return decodeFunctionResult({ abi: a, functionName: fn, data }) as T;
}
const text = (name: string, key: string) => ens.getEnsText({ name: normalize(name), key }).catch(() => null);
let pass = 0,
  fail = 0;
const check = (ok: boolean, what: string, link?: string) => {
  ok ? pass++ : fail++;
  console.log(`  ${ok ? "✓" : "✗"} ${what}${link ? `\n      ${link}` : ""}`);
};
const addrFrom7930 = (v: string | null) => (v && v.length >= 42 ? (`0x${v.slice(-40)}` as Address) : null);

// ---------------------------------------------------------------- 1. bindr.eth → Tachi contracts
console.log(`\n${ROOT} (ENS, Sepolia)  ${ENS_APP}/${ROOT}`);
const registry = addrFrom7930(await text(ROOT, "bindr.agent-registry"));
const router = addrFrom7930(await text(ROOT, "bindr.rooms"));
check(!!registry, `bindr.agent-registry → AgentRegistry on Tachi ${registry}`, registry ? `${EXPLORER}/address/${registry}` : undefined);
check(!!router, `bindr.rooms → Bindr Room contract on Tachi ${router}`, router ? `${EXPLORER}/address/${router}` : undefined);
const ruleV = await text(ROOT, "bindr.rulebook[market-research]");
const rule = ruleV ? await text(ROOT, `bindr.rulebook[market-research][${ruleV}]`) : null;
check(!!rule, `versioned rulebook bindr.rulebook[market-research] = v${ruleV ?? "?"}`);
if (!registry || !router) process.exit(1);

// ---------------------------------------------------------------- 2. every agent, from the registry
const count = Number(await call<bigint>(registry, registryAbi, "count"));
const reg7930 = erc7930(TACHI_ID, registry);
console.log(`\nAgentRegistry on Tachi: ${count} agents. For each one, its ENS name must point back.`);
for (let id = 1; id <= count; id++) {
  const [owner, account, name] = await call<[Address, Address, string]>(registry, registryAbi, "agent", [BigInt(id)]);
  if (!name.endsWith(`.${ROOT}`)) continue;
  console.log(`\n ${name}  (agent #${id})  ${ENS_APP}/${name}`);
  const [address, role, ensip25, ctx] = await Promise.all([
    ens.getEnsAddress({ name: normalize(name) }).catch(() => null),
    text(name, "bindr.role"),
    text(name, `agent-registration[${reg7930}][${id}]`),
    text(name, "agent-context"),
  ]);
  check(address?.toLowerCase() === account.toLowerCase() || address?.toLowerCase() === owner.toLowerCase(), `ENS address = the key registered on Tachi (${address ?? "none"})`);
  check(ensip25 === "1", `ENSIP-25 agent-registration[…registry…][${id}] = 1`);
  check(!!ctx && !!role, `ENSIP-26 agent-context + bindr.role = ${role ?? "?"}`);
  const keys = await ownedAccounts(ens as never, name, TACHI_ID);
  const k = keys.find((x) => x.account.toLowerCase() === account.toLowerCase());
  check(!!k?.verified, `ENSIP-28 accounts[${TACHI_ID}] lists the Tachi key with valid consent${k ? "" : " (not listed)"}`);
  const owners = await ownedAccounts(ens as never, name, SEPOLIA_ID);
  if (owners.length) check(owners.every((o) => o.verified), `ENSIP-28 owner wallet ${owners.map((o) => o.account).join(", ")} consented`);
  if (role === "provider") {
    const prefs = parse7930List(await getEnsData(ens as never, name, PAYMENT_PREFERENCE));
    check(!!prefs?.some((p) => p.chainId === TACHI_ID), `ENSIP-31 payment-preference includes an asset on Tachi`);
  }
}

// ---------------------------------------------------------------- 3. Rooms settled on Tachi
const rooms = Number(await call<bigint>(router, bindrAbi, "roomCount"));
const STATUS = ["None", "Open", "Awarded", "Delivered", "Paid", "Refunded"];
console.log(`\nBindr on Tachi: ${rooms} Rooms`);
for (let id = 1; id <= rooms; id++) {
  const r = await call<{ status: number; winner: Address; price: bigint; cfg: { maxPrice: bigint } }>(router, bindrAbi, "room", [BigInt(id)]);
  console.log(`  Room ${id}: ${STATUS[r.status]}${r.status === 4 ? `, paid ${r.price} of ${r.cfg.maxPrice} to ${r.winner}` : ""}`);
}

console.log(`\n${pass} checks passed, ${fail} failed.`);
process.exit(fail ? 1 : 0);
