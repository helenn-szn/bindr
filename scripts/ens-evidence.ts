/**
 * Adds the newer ENS standards to Bindr's agents on Sepolia, and records live evidence for the README.
 *
 *   1. ENSIP-28  every agent's name lists its Tachi key (chain 1413695561) with the key's signed consent
 *   2. ENSIP-31  every seller publishes payment-preference = the Room escrow asset on Tachi
 *   3. Rulebook  bindr.eth publishes the versioned market-research rulebook Rooms open with
 *   4. Enhanced Access Control, live: insight's own key changes its availability (allowed), then tries to
 *      change its description and its address (both rejected by the resolver, failed txs kept as proof)
 *
 * Usage: npm run ens:evidence   (resumable; progress and links saved in evidence/ens.json, safe to commit)
 * Needs: Sepolia ETH on the team address (a few cents of test ETH).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseAbi, parseEther, toHex, formatEther, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";
import { readEnv } from "./wallet.js";
import { FLEET, accountAt, keyAt } from "./fleet.js";
import { canonical } from "./policy.js";
import {
  PAYMENT_PREFERENCE,
  TACHI_ID,
  accountsKey,
  consentTypedData,
  encodeAccounts,
  encodeProof,
  erc7930,
  getEnsData,
  ownedAccounts,
  paymentPreference,
  proofKey,
} from "../web/lib/ensips.js";

const env = readEnv();
if (!env.MNEMONIC) throw new Error("Run `npm run wallet` first.");
const M = env.MNEMONIC;
const team = accountAt(M, 0);
const transport = http(process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com");
const pub = createPublicClient({ chain: sepolia, transport });
const ens = JSON.parse(readFileSync(new URL("../ens-state.json", import.meta.url), "utf8")) as {
  parent: { name: string; resolver: Address };
  agents: Record<string, { name: string; address: Address; resolver: Address }>;
};
const dep = JSON.parse(readFileSync(new URL("../deployments/tachi-signet.json", import.meta.url), "utf8"));
const ESCROW: Address = dep.EscrowToken.address;

const resolverAbi = parseAbi([
  "function setData(bytes name, string key, bytes value)",
  "function setText(bytes name, string key, string value)",
  "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
]);
const dns = (name: string): Hex => toHex(packetToBytes(normalize(name)));
const scan = (h: string) => `https://sepolia.etherscan.io/tx/${h}`;

const DIR = new URL("../evidence/", import.meta.url);
if (!existsSync(DIR)) mkdirSync(DIR);
const FILE = new URL("../evidence/ens.json", import.meta.url);
type Ev = {
  ensip28: Record<string, { account: Address; listTx?: string; proofTx?: string; expiresAt?: string }>;
  ensip31: Record<string, { value: Hex; tx?: string }>;
  rulebook?: { key: string; version: number; tx?: string; pointerTx?: string; json: string };
  eac?: { agent: string; key: Address; fundTx?: string; allowed: string[]; rejected: { what: string; tx: string }[] };
};
const ev: Ev = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { ensip28: {}, ensip31: {} };
const save = () => writeFileSync(FILE, JSON.stringify(ev, null, 2));

/** Sends one resolver call; with expectRevert, skips simulation and keeps the failed receipt as evidence. */
async function send(account: ReturnType<typeof privateKeyToAccount>, address: Address, functionName: string, args: readonly unknown[], expectRevert = false) {
  const wallet = createWalletClient({ chain: sepolia, transport, account });
  // Gas: the node's estimate + 40% (long text records cost more than a fixed limit allows), at least 1.5M.
  let gas = 200_000n;
  if (!expectRevert) {
    await pub.simulateContract({ address, abi: resolverAbi, functionName, args, account } as never);
    const est = await pub.estimateContractGas({ address, abi: resolverAbi, functionName, args, account } as never);
    gas = (est * 140n) / 100n > 1_500_000n ? (est * 140n) / 100n : 1_500_000n;
  }
  const hash = await wallet.writeContract({ address, abi: resolverAbi, functionName, args, gas } as never);
  const r = await pub.waitForTransactionReceipt({ hash });
  const ok = r.status === "success";
  if (ok === expectRevert) throw new Error(`${functionName} ${expectRevert ? "unexpectedly succeeded" : "failed"}: ${scan(hash)}`);
  console.log(`  ${expectRevert ? "rejected" : "ok"}  ${functionName}  ${scan(hash)}`);
  return scan(hash);
}

console.log(`Team ${team.address}  ${formatEther(await pub.getBalance({ address: team.address }))} Sepolia ETH\n`);

// 1. ENSIP-28: each agent lists its Tachi key, which signs its consent
console.log("[1/4] ENSIP-28 owned accounts (agent keys on Tachi)");
const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 365 * 24 * 3600);
for (const a of FLEET) {
  const s = ens.agents[a.label];
  const key = privateKeyToAccount(keyAt(M, a.index));
  const e = (ev.ensip28[a.label] ??= { account: key.address });
  if (e.proofTx) continue;
  console.log(` ${s.name}  ${key.address}`);
  if (!e.listTx) {
    e.listTx = await send(team, s.resolver, "setData", [dns(s.name), accountsKey(TACHI_ID), encodeAccounts([key.address])]);
    save();
  }
  const exp = e.expiresAt ? BigInt(e.expiresAt) : expiresAt;
  const sig = await key.signTypedData(consentTypedData(s.name, TACHI_ID, key.address, exp));
  e.expiresAt = exp.toString();
  e.proofTx = await send(team, s.resolver, "setData", [dns(s.name), proofKey(TACHI_ID, key.address), encodeProof(exp, sig)]);
  save();
}

// 2. ENSIP-31: sellers accept the Room escrow asset on Tachi
console.log("\n[2/4] ENSIP-31 payment preferences (sellers)");
const pref = paymentPreference([erc7930(TACHI_ID, ESCROW)]);
for (const a of FLEET.filter((x) => x.role === "provider")) {
  const s = ens.agents[a.label];
  const e = (ev.ensip31[a.label] ??= { value: pref });
  if (e.tx) continue;
  e.tx = await send(team, s.resolver, "setData", [dns(s.name), PAYMENT_PREFERENCE, pref]);
  save();
}

// 3. Versioned rulebook on bindr.eth
console.log("\n[3/4] Rulebook on bindr.eth");
const rule = {
  id: "market-research",
  version: 1,
  service: "market-research",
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
  paymentAsset: pref,
};
const json = canonical(rule);
ev.rulebook ??= { key: "bindr.rulebook[market-research][1]", version: 1, json };
if (!ev.rulebook.tx) {
  ev.rulebook.json = json; // not written yet: always write the current rules
  ev.rulebook.tx = await send(team, ens.parent.resolver, "setText", [dns(ens.parent.name), ev.rulebook.key, json]);
  save();
}
if (!ev.rulebook.pointerTx) {
  ev.rulebook.pointerTx = await send(team, ens.parent.resolver, "setText", [dns(ens.parent.name), "bindr.rulebook[market-research]", "1"]);
  save();
}

// 4. Enhanced Access Control, live
console.log("\n[4/4] Enhanced Access Control: an agent's own key");
const insight = FLEET.find((x) => x.label === "insight")!;
const ik = privateKeyToAccount(keyAt(M, insight.index));
const is = ens.agents.insight;
ev.eac ??= { agent: is.name, key: ik.address, allowed: [], rejected: [] };
if (!ev.eac.rejected.length) {
  if ((await pub.getBalance({ address: ik.address })) < parseEther("0.002")) {
    const hash = await createWalletClient({ chain: sepolia, transport, account: team }).sendTransaction({ to: ik.address, value: parseEther("0.004") });
    await pub.waitForTransactionReceipt({ hash });
    ev.eac.fundTx = scan(hash);
    console.log(`  funded insight's key with 0.004 Sepolia ETH  ${ev.eac.fundTx}`);
    save();
  }
  if (ev.eac.allowed.length < 2) {
    ev.eac.allowed = [
      await send(ik, is.resolver, "setText", [dns(is.name), "bindr.availability", "busy"]),
      await send(ik, is.resolver, "setText", [dns(is.name), "bindr.availability", "available"]),
    ];
    save();
  }
  ev.eac.rejected = [
    { what: "description", tx: await send(ik, is.resolver, "setText", [dns(is.name), "description", "Insight (edited by its own agent)"], true) },
    { what: "address record", tx: await send(ik, is.resolver, "setAddress", [dns(is.name), 60n, ik.address], true) },
  ];
  save();
}

// Read everything back through ENS's Universal Resolver, like any app would
console.log("\nReading back through ENS:");
for (const a of FLEET) {
  const s = ens.agents[a.label];
  const acc = await ownedAccounts(pub as never, s.name, TACHI_ID);
  const p = a.role === "provider" ? await getEnsData(pub as never, s.name, PAYMENT_PREFERENCE) : null;
  console.log(`  ${s.name.padEnd(26)} ENSIP-28 ${acc.map((x) => (x.verified ? "✓" : `✗ ${x.reason}`)).join(",") || "none"}${a.role === "provider" ? `  ENSIP-31 ${p === pref ? "✓" : "✗"}` : ""}`);
}
console.log("\nSaved evidence/ens.json (public links, safe to commit).");
