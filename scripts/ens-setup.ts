/**
 * Sets up Bindr's ENSv2 namespace on Sepolia:
 *
 *   bindr.eth                      team name (its own resolver + a UserRegistry for subnames)
 *   procurement.bindr.eth, insight.bindr.eth, ... coordinator.bindr.eth   one per agent
 *
 * For each agent:
 *   - its own PermissionedResolver (ENSv2 resolver permissions cover every name a resolver
 *     serves, so a resolver per agent keeps each agent's permissions to its own name);
 *   - address record = the agent's key (also its msg.sender on Tachi);
 *   - ENSIP-26 records: agent-context, agent-endpoint[a2a], agent-endpoint[web];
 *   - Bindr capability records used for discovery: bindr.role, bindr.service, ...;
 *   - Enhanced Access Control: the agent may edit only `agent-context` and
 *     `bindr.availability` itself. Address and payment records stay with the team.
 *
 * Usage:  npm run ens:setup        (safe to re-run; progress is saved in ens-state.json)
 * Needs:  Sepolia ETH on the team address it prints (about 0.05 ETH is plenty).
 * Env:    SEPOLIA_RPC (optional), BINDR_URL (public URL of the app; used for agent endpoints)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  encodeFunctionData,
  formatEther,
  formatUnits,
  http,
  keccak256,
  labelhash,
  namehash,
  parseAbi,
  parseEventLogs,
  stringToHex,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";
import {
  ethRegistrarCommitSnippet,
  ethRegistrarGetRegisterPriceSnippet,
  ethRegistrarIsAvailableSnippet,
  ethRegistrarMakeCommitmentSnippet,
  ethRegistrarRegisterSnippet,
} from "@ensdomains/ensjs-abi/v2/ethRegistrar";
import { proxyDeployedEventSnippet, verifiableFactoryDeployProxySnippet } from "@ensdomains/ensjs-abi/v2/verifiableFactory";
import { userRegistryInitializeSnippet, userRegistryRegisterSnippet } from "@ensdomains/ensjs-abi/v2/userRegistry";
import {
  permissionedResolverGrantSetterRolesSnippet,
  permissionedResolverInitializeSnippet,
  permissionedResolverMulticallSnippet,
  permissionedResolverSetAddressSnippet,
  permissionedResolverSetTextSnippet,
} from "@ensdomains/ensjs-abi/v2/permissionedResolver";
import { readEnv } from "./wallet.js";
import { FLEET, accountAt, type AgentSpec } from "./fleet.js";

// ENSv2 on Sepolia (from @ensdomains/ensjs 5.4 chain config and docs.ens.domains/learn/deployments)
const ENS = {
  ethRegistry: "0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4",
  ethRegistrar: "0xf633e7FC17e2bbE0D0965D18ec1821dcB754a3d3",
  factory: "0xDa70306C98E97eCe36F997a21368e53298572991",
  resolverImpl: "0x115eb53F0c60696633855F90b138178Fb40b2b2C",
  userRegistryImpl: "0x0822d199699f0a9D378617817a1439663234a126",
  usdc: "0x240b0316Df57887DBBE58b586508b19e633a14aa", // MockERC20 with public mint
} as const satisfies Record<string, Address>;

const LABEL = process.env.BINDR_LABEL ?? "bindr";
const PARENT = `${LABEL}.eth`;
const APP_URL = (process.env.BINDR_URL ?? "https://bindr.vercel.app").replace(/\/$/, "");
const ALL_ROLES = BigInt("0x" + "1".repeat(64)); // every role + admin role
const YEAR = 31_536_000n;
// Subname token roles for the team: manage resolver/subregistry and renew, with admin rights.
const SUBNAME_ROLES =
  (1n << 16n) | (1n << 20n) | (1n << 24n) | ((1n << 16n) << 128n) | ((1n << 20n) << 128n) | ((1n << 24n) << 128n);
const AGENT_EDITABLE_KEYS = ["agent-context", "bindr.availability"];

const erc20 = parseAbi([
  "function mint(address to, uint256 amount)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
]);

// ---------------------------------------------------------------- setup
const env = readEnv();
if (!env.MNEMONIC) throw new Error("No wallet yet: run `npm run wallet` first.");
const team = accountAt(env.MNEMONIC, 0);
const transport = http(process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com");
const pub = createPublicClient({ chain: sepolia, transport });
const wallet = createWalletClient({ chain: sepolia, transport, account: team });

const STATE = new URL("../ens-state.json", import.meta.url);
type State = {
  parent?: { name: string; resolver?: Address; registry?: Address; registered?: boolean; recordsSet?: boolean };
  agents: Record<string, { name: string; address: Address; resolver?: Address; records?: boolean; grants?: boolean; subname?: boolean }>;
};
const state: State = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { agents: {} };
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2));
const dns = (name: string): Hex => toHex(packetToBytes(normalize(name)));

async function send(label: string, req: { address: Address; abi: readonly unknown[]; functionName: string; args: readonly unknown[] }) {
  // Public RPCs sit behind load balancers: a node may not have seen a contract deployed a
  // moment ago yet. Retry the pre-flight simulation a few times before giving up.
  // Calls to an existing contract: wait until the RPC node can see its code, otherwise a
  // lagging node treats it as an empty account and under-estimates gas (seen as out-of-gas).
  if (req.address !== ENS.factory && req.address !== ENS.ethRegistrar && req.address !== ENS.usdc) {
    for (let i = 0; i < 20 && !(await pub.getCode({ address: req.address }))?.length; i++) {
      await new Promise((r) => setTimeout(r, 3_000));
    }
  }
  let request: unknown;
  for (let attempt = 1; ; attempt++) {
    try {
      ({ request } = await pub.simulateContract({ ...req, account: team } as never));
      break;
    } catch (e) {
      const known = /0xdef545a4|LabelAlreadyRegistered/.test(String(e));
      if (known || attempt >= 4) throw e;
      console.log(`  ${label}: pre-check failed (attempt ${attempt}), retrying in 6 s...`);
      await new Promise((r) => setTimeout(r, 6_000));
    }
  }
  // Fixed, generous gas limit: never trust one node's estimate (only gas actually used is paid).
  const hash = await wallet.writeContract({ ...(request as object), gas: 1_500_000n } as never);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`${label} failed: https://sepolia.etherscan.io/tx/${hash}`);
  console.log(`  ${label}  https://sepolia.etherscan.io/tx/${hash}`);
  return receipt;
}

/** Deploy a proxy through ENS's VerifiableFactory and return its address from ProxyDeployed. */
async function deployProxy(label: string, impl: Address, salt: bigint, init: Hex): Promise<Address> {
  const receipt = await send(label, {
    address: ENS.factory,
    abi: verifiableFactoryDeployProxySnippet,
    functionName: "deployProxy",
    args: [impl, salt, init],
  });
  const [ev] = parseEventLogs({ abi: proxyDeployedEventSnippet, logs: receipt.logs, eventName: "ProxyDeployed" });
  if (!ev) throw new Error(`${label}: no ProxyDeployed event`);
  const proxy = (ev.args as { proxyAddress: Address }).proxyAddress;
  // wait until the RPC serving us can see the new contract
  for (let i = 0; i < 10 && !(await pub.getCode({ address: proxy }))?.length; i++) await new Promise((r) => setTimeout(r, 3_000));
  return proxy;
}

const resolverInit = (): Hex =>
  encodeFunctionData({
    abi: permissionedResolverInitializeSnippet,
    functionName: "initialize",
    args: [[{ account: team.address, roleBitmap: ALL_ROLES }], []],
  });

const salt = (kind: string, name: string) =>
  BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }], [keccak256(stringToHex(kind)), namehash(name), 0n])));

/** One multicall that writes the address record and text records for `name`. */
async function writeRecords(label: string, resolver: Address, name: string, addr: Address, texts: Record<string, string>) {
  const node = dns(name);
  const calls: Hex[] = [
    encodeFunctionData({ abi: permissionedResolverSetAddressSnippet, functionName: "setAddress", args: [node, 60n, addr] }),
    ...Object.entries(texts).map(([k, v]) =>
      encodeFunctionData({ abi: permissionedResolverSetTextSnippet, functionName: "setText", args: [node, k, v] }),
    ),
  ];
  await send(label, { address: resolver, abi: permissionedResolverMulticallSnippet, functionName: "multicall", args: [calls] });
}

// ---------------------------------------------------------------- run
console.log(`Team address ${team.address}`);
const eth = await pub.getBalance({ address: team.address });
console.log(`Sepolia balance ${formatEther(eth)} ETH`);
if (eth === 0n) {
  console.log("\nFund this address with Sepolia ETH first (e.g. cloud.google.com/application/web3/faucet/ethereum/sepolia), then re-run.");
  process.exit(1);
}

state.parent ??= { name: PARENT };
save();

// 1. Team resolver and subname registry (both work before the name is registered)
if (!state.parent.resolver) {
  console.log(`\n[1/4] Deploying resolver for ${PARENT}`);
  state.parent.resolver = await deployProxy("resolver", ENS.resolverImpl, salt("OwnedResolver", PARENT), resolverInit());
  save();
}
if (!state.parent.registry) {
  console.log(`[1/4] Deploying subname registry for ${PARENT}`);
  const init = encodeFunctionData({
    abi: userRegistryInitializeSnippet,
    functionName: "initialize",
    args: [[{ account: team.address, roleBitmap: ALL_ROLES }]],
  });
  state.parent.registry = await deployProxy("registry", ENS.userRegistryImpl, salt("UserRegistry", PARENT), init);
  save();
}

// 2. Register bindr.eth with the registry and resolver attached
if (!state.parent.registered) {
  console.log(`\n[2/4] Registering ${PARENT}`);
  const free = await pub.readContract({ address: ENS.ethRegistrar, abi: ethRegistrarIsAvailableSnippet, functionName: "isAvailable", args: [LABEL] });
  if (!free) throw new Error(`${PARENT} is taken on Sepolia. Set BINDR_LABEL to another label (e.g. bindr-agents) and re-run.`);

  const [base, premium] = (await pub.readContract({
    address: ENS.ethRegistrar,
    abi: ethRegistrarGetRegisterPriceSnippet,
    functionName: "getRegisterPrice",
    args: [LABEL, YEAR, ENS.usdc],
  })) as readonly [bigint, bigint];
  const price = base + premium;
  const dec = await pub.readContract({ address: ENS.usdc, abi: erc20, functionName: "decimals" });
  console.log(`  price ${formatUnits(price, dec)} test USDC for one year`);
  const have = await pub.readContract({ address: ENS.usdc, abi: erc20, functionName: "balanceOf", args: [team.address] });
  if (have < price) await send("mint test USDC", { address: ENS.usdc, abi: erc20, functionName: "mint", args: [team.address, price * 2n] });
  await send("approve USDC", { address: ENS.usdc, abi: erc20, functionName: "approve", args: [ENS.ethRegistrar, price] });

  const secret = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const params = [LABEL, team.address, secret, state.parent.registry!, state.parent.resolver!, YEAR] as const;
  const commitment = await pub.readContract({
    address: ENS.ethRegistrar,
    abi: ethRegistrarMakeCommitmentSnippet,
    functionName: "makeCommitment",
    args: [...params, toHex(0, { size: 32 })],
  });
  await send("commit", { address: ENS.ethRegistrar, abi: ethRegistrarCommitSnippet, functionName: "commit", args: [commitment] });
  console.log("  waiting 70 s (ENS commit-reveal minimum is 60 s)...");
  await new Promise((r) => setTimeout(r, 70_000));
  await send("register", {
    address: ENS.ethRegistrar,
    abi: ethRegistrarRegisterSnippet,
    functionName: "register",
    args: [...params, ENS.usdc, toHex(0, { size: 32 })],
  });
  state.parent.registered = true;
  save();
}
if (!state.parent.recordsSet) {
  await writeRecords(`records ${PARENT}`, state.parent.resolver!, PARENT, team.address, {
    description: "Bindr: programmable Rooms where AI agents compete for work under enforceable rules.",
    url: APP_URL,
  });
  state.parent.recordsSet = true;
  save();
}

// 3. Agents
console.log(`\n[3/4] Agents`);
for (const a of FLEET) {
  const name = `${a.label}.${PARENT}`;
  const address = accountAt(env.MNEMONIC, a.index).address;
  const s = (state.agents[a.label] ??= { name, address });
  save();
  console.log(`${name}  ${address}`);

  if (!s.resolver) {
    s.resolver = await deployProxy("resolver", ENS.resolverImpl, salt("OwnedResolver", name), resolverInit());
    save();
  }
  if (!s.records) {
    await writeRecords("records", s.resolver, name, address, agentTexts(a));
    s.records = true;
    save();
  }
  if (!s.grants) {
    for (const key of AGENT_EDITABLE_KEYS) {
      const setter = encodeFunctionData({ abi: permissionedResolverSetTextSnippet, functionName: "setText", args: ["0x", key, ""] });
      await send(`agent may edit ${key}`, {
        address: s.resolver,
        abi: permissionedResolverGrantSetterRolesSnippet,
        functionName: "grantSetterRoles",
        args: [setter, address],
      });
    }
    s.grants = true;
    save();
  }
  if (!s.subname) {
    try {
      await send("subname", {
        address: state.parent.registry!,
        abi: userRegistryRegisterSnippet,
        functionName: "register",
        args: [a.label, team.address, zeroAddress, s.resolver, SUBNAME_ROLES, BigInt(Math.floor(Date.now() / 1000)) + YEAR],
      });
    } catch (e) {
      // 0xdef545a4 = LabelAlreadyRegistered(string): an earlier run sent it before being interrupted
      if (!String(e).includes("0xdef545a4") && !String(e).includes("LabelAlreadyRegistered")) throw e;
      console.log("  subname already registered (from an earlier run)");
    }
    s.subname = true;
    save();
  }
}

// 4. Check everything resolves through ENS's Universal Resolver (what any app would use)
console.log(`\n[4/4] Resolving through ENS`);
for (const a of FLEET) {
  const name = `${a.label}.${PARENT}`;
  const [addr, role] = await Promise.all([
    pub.getEnsAddress({ name: normalize(name) }).catch(() => null),
    pub.getEnsText({ name: normalize(name), key: "bindr.role" }).catch(() => null),
  ]);
  const ok = addr?.toLowerCase() === state.agents[a.label].address.toLowerCase() && role === a.role;
  console.log(`  ${ok ? "ok " : "!! "} ${name.padEnd(28)} ${addr ?? "no address"}  role=${role ?? "-"}`);
}
console.log("\nSaved ens-state.json (public data, safe to commit).");

function agentTexts(a: AgentSpec): Record<string, string> {
  const t: Record<string, string> = {
    description: a.title,
    "agent-context": a.context,
    "agent-endpoint[a2a]": `${APP_URL}/api/agents/${a.label}/a2a`,
    "agent-endpoint[web]": `${APP_URL}/agents/${a.label}`,
    "bindr.role": a.role,
    "bindr.availability": "available",
  };
  if (a.service) t["bindr.service"] = a.service;
  if (a.specialization) t["bindr.specialization"] = a.specialization;
  if (a.deliveryHours) t["bindr.delivery-hours"] = String(a.deliveryHours);
  return t;
}
// labelhash kept for readers comparing token ids on Etherscan
void labelhash;
