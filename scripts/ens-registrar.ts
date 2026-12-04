/**
 * A scoped key for the website, so the team key that owns bindr.eth never sits on a server.
 *
 *   The agent registrar key (index 20 of the team phrase) gets ONE permission on bindr.eth's subname registry:
 *   ROLE_REGISTRAR (register new names). It can't unregister names, change their resolvers, renew them, or edit
 *   any record of bindr.eth or of an existing agent. If it ever leaked, the worst case is extra subnames.
 *
 *   1. fund the registrar with a little Sepolia ETH (it pays for agent sign-ups)
 *   2. team grants it ROLE_REGISTRAR on the subname registry (Enhanced Access Control, root roles)
 *   3. checks on Sepolia, without sending: it CAN register a new name; it CAN'T edit bindr.eth's records
 *   4. writes ENS_REGISTRAR_KEY to vercel-env.txt (replace ENS_ADMIN_KEY in Vercel with it)
 *
 * Usage: npm run ens:registrar   (safe to re-run)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, createWalletClient, formatEther, http, parseAbi, parseEther, toHex, zeroAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";
import { readEnv } from "./wallet.js";
import { accountAt, keyAt } from "./fleet.js";

const ROLE_REGISTRAR = 1n << 0n;
const SUBNAME_ROLES = (1n << 16n) | (1n << 20n) | (1n << 24n) | ((1n << 16n) << 128n) | ((1n << 20n) << 128n) | ((1n << 24n) << 128n);
const REGISTRAR_INDEX = 20;

const env = readEnv();
if (!env.MNEMONIC) throw new Error("Run `npm run wallet` first.");
const team = accountAt(env.MNEMONIC, 0);
const registrarKey = keyAt(env.MNEMONIC, REGISTRAR_INDEX);
const registrar = privateKeyToAccount(registrarKey);
const transport = http(process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com");
const pub = createPublicClient({ chain: sepolia, transport });
const teamWallet = createWalletClient({ chain: sepolia, transport, account: team });
const ens = JSON.parse(readFileSync(new URL("../ens-state.json", import.meta.url), "utf8")) as { parent: { name: string; resolver: Address; registry: Address } };
const REGISTRY = ens.parent.registry;
const scan = (h: string) => `https://sepolia.etherscan.io/tx/${h}`;

const eac = parseAbi([
  "function grantRootRoles(uint256 roleBitmap, address account) returns (bool)",
  "function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)",
  "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)",
]);
const resolverAbi = parseAbi(["function setText(bytes name, string key, string value)"]);

console.log(`bindr.eth subname registry ${REGISTRY}`);
console.log(`agent registrar key        ${registrar.address}  (index ${REGISTRAR_INDEX})\n`);

// 1. Gas for sign-ups
const bal = await pub.getBalance({ address: registrar.address });
if (bal < parseEther("0.01")) {
  const hash = await teamWallet.sendTransaction({ to: registrar.address, value: parseEther("0.03") });
  await pub.waitForTransactionReceipt({ hash });
  console.log(`[1/4] funded with 0.03 Sepolia ETH  ${scan(hash)}`);
} else console.log(`[1/4] already has ${formatEther(bal)} Sepolia ETH`);

// 2. The one permission
let grantTx: string | undefined;
if (!(await pub.readContract({ address: REGISTRY, abi: eac, functionName: "hasRootRoles", args: [ROLE_REGISTRAR, registrar.address] }))) {
  const { request } = await pub.simulateContract({ address: REGISTRY, abi: eac, functionName: "grantRootRoles", args: [ROLE_REGISTRAR, registrar.address], account: team });
  const hash = await teamWallet.writeContract(request);
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`grant failed: ${scan(hash)}`);
  grantTx = scan(hash);
  console.log(`[2/4] granted ROLE_REGISTRAR only  ${grantTx}`);
} else console.log("[2/4] already holds ROLE_REGISTRAR");

// 3. Prove the scope, without sending anything
const probe = `registrar-check-${Date.now().toString(36)}`;
let canRegister = false;
try {
  await pub.simulateContract({
    address: REGISTRY,
    abi: eac,
    functionName: "register",
    args: [probe, registrar.address, zeroAddress, zeroAddress, SUBNAME_ROLES, BigInt(Math.floor(Date.now() / 1000)) + 86_400n],
    account: registrar,
  });
  canRegister = true;
} catch (e) {
  console.log(`  register check failed: ${String((e as Error).message).split("\n")[0]}`);
}
let canEditParent = true;
try {
  await pub.simulateContract({
    address: ens.parent.resolver,
    abi: resolverAbi,
    functionName: "setText",
    args: [toHex(packetToBytes(normalize(ens.parent.name))) as Hex, "description", "changed by the registrar"],
    account: registrar,
  });
} catch {
  canEditParent = false;
}
console.log(`[3/4] can register a new name under ${ens.parent.name}: ${canRegister ? "yes ✓" : "NO ✗"}`);
console.log(`      can edit ${ens.parent.name}'s records:         ${canEditParent ? "YES ✗" : "no ✓"}`);
if (!canRegister) throw new Error("The registrar can't register names: don't switch Vercel to it yet. Send this output to Claude.");
if (canEditParent) throw new Error("The registrar can edit bindr.eth: something is wrong. Send this output to Claude.");

// 4. Secrets file + evidence
const file = new URL("../vercel-env.txt", import.meta.url);
const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => l && !/^ENS_ADMIN_KEY=|^ENS_REGISTRAR_KEY=/.test(l)) : [];
writeFileSync(file, [...lines, `ENS_REGISTRAR_KEY=${registrarKey}`].join("\n") + "\n");
const evFile = new URL("../evidence/ens.json", import.meta.url);
if (existsSync(evFile)) {
  const ev = JSON.parse(readFileSync(evFile, "utf8"));
  ev.registrar = { address: registrar.address, role: "ROLE_REGISTRAR (1 << 0) on the bindr.eth subname registry", grantTx: grantTx ?? ev.registrar?.grantTx, canEditParent: false };
  writeFileSync(evFile, JSON.stringify(ev, null, 2));
}
console.log(`[4/4] vercel-env.txt now has ENS_REGISTRAR_KEY (and no ENS_ADMIN_KEY).

In Vercel → Settings → Environment Variables:
  1. add    ENS_REGISTRAR_KEY  (the part after "=" in vercel-env.txt)
  2. delete ENS_ADMIN_KEY      (the team key must not stay on the server)
  3. redeploy`);
