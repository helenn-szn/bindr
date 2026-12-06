import "server-only";
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  encodeFunctionData,
  http,
  keccak256,
  namehash,
  parseAbi,
  parseEventLogs,
  stringToHex,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";
import { ensParent } from "../data";
import { envValue } from "./keys";

/**
 * Writes to ENS on Sepolia for agents people create: a resolver they co-own, a subname under bindr.eth
 * owned by their wallet, and the agent's records.
 *
 * Signed by the AGENT REGISTRAR key, never the team key: on bindr.eth's subname registry it holds only
 * ROLE_REGISTRAR (register new names; see scripts/ens-registrar.ts). It can't edit bindr.eth or any existing
 * agent. It co-owns the resolvers it creates for new agents, together with each agent's owner.
 */
const FACTORY: Address = "0xDa70306C98E97eCe36F997a21368e53298572991";
const RESOLVER_IMPL: Address = "0x115eb53F0c60696633855F90b138178Fb40b2b2C";
const ALL_ROLES = BigInt("0x" + "1".repeat(64));
const YEAR = 31_536_000n;
// Roles on the subname token: manage resolver / subregistry and renew, with admin rights.
const SUBNAME_ROLES = (1n << 16n) | (1n << 20n) | (1n << 24n) | ((1n << 16n) << 128n) | ((1n << 20n) << 128n) | ((1n << 24n) << 128n);

const factoryAbi = parseAbi([
  "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
  "event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)",
]);
const resolverAbi = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)",
  "function setText(bytes name, string key, string value)",
  "function setData(bytes name, string key, bytes value)",
  "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
  "function grantSetterRoles(bytes setter, address account) returns (bool)",
]);
const registryAbi = parseAbi(["function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)"]);

const transport = http(process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com");
export const sepoliaPub = createPublicClient({ chain: sepolia, transport });

function team() {
  const k = envValue("ENS_REGISTRAR_KEY");
  if (!k) throw new Error("Creating agents isn't configured on this deployment (ENS_REGISTRAR_KEY).");
  return privateKeyToAccount((k.startsWith("0x") ? k : `0x${k}`) as Hex);
}
export const registrarAddress = () => team().address;

function parentState(): { name: string; registry: Address } {
  const p = ensParent();
  return { name: p.name, registry: p.registry as Address };
}
export const parentName = () => parentState().name;

const dns = (name: string): Hex => toHex(packetToBytes(normalize(name)));

async function write(address: Address, abi: readonly unknown[], functionName: string, args: readonly unknown[]) {
  const account = team();
  const wallet = createWalletClient({ chain: sepolia, transport, account });
  for (let i = 0; i < 15 && !(await sepoliaPub.getCode({ address }))?.length; i++) await new Promise((r) => setTimeout(r, 3000));
  const { request } = await sepoliaPub.simulateContract({ address, abi, functionName, args, account } as never);
  const estimate = await sepoliaPub.estimateContractGas(request);
  const bufferedGas = (estimate * 125n + 99n) / 100n;
  const hash = await wallet.writeContract({ ...request, gas: bufferedGas > 1_500_000n ? bufferedGas : 1_500_000n } as never);
  const receipt = await sepoliaPub.waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (receipt.status !== "success") throw new Error(`Sepolia transaction failed: https://sepolia.etherscan.io/tx/${hash}`);
  return { receipt, url: `https://sepolia.etherscan.io/tx/${hash}` };
}

/** Is `label` free under bindr.eth? (No address and no records resolve for it.) */
export async function labelFree(label: string) {
  const name = `${label}.${parentName()}`;
  const [a, d] = await Promise.all([
    sepoliaPub.getEnsAddress({ name: normalize(name) }).catch(() => null),
    sepoliaPub.getEnsText({ name: normalize(name), key: "bindr.role" }).catch(() => null),
  ]);
  return !a && !d;
}

/** A resolver for the agent's name: the team and the owner's wallet both hold every role. */
export async function deployResolver(name: string, owner: Address) {
  const salt = BigInt(
    keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }], [keccak256(stringToHex("OwnedResolver")), namehash(name), BigInt(Date.now())])),
  );
  const init = encodeFunctionData({
    abi: resolverAbi,
    functionName: "initialize",
    args: [
      [
        { account: team().address, roleBitmap: ALL_ROLES },
        { account: owner, roleBitmap: ALL_ROLES },
      ],
      [],
    ],
  });
  const { receipt, url } = await write(FACTORY, factoryAbi, "deployProxy", [RESOLVER_IMPL, salt, init]);
  const [ev] = parseEventLogs({ abi: factoryAbi, logs: receipt.logs, eventName: "ProxyDeployed" });
  if (!ev) throw new Error("No ProxyDeployed event");
  return { resolver: ev.args.proxyAddress as Address, url };
}

/** The subname under bindr.eth, owned by the person's wallet. */
export async function registerSubname(label: string, owner: Address, resolver: Address) {
  return write(parentState().registry, registryAbi, "register", [label, owner, zeroAddress, resolver, SUBNAME_ROLES, BigInt(Math.floor(Date.now() / 1000)) + YEAR]);
}

export const setAddress = (resolver: Address, name: string, a: Address) => write(resolver, resolverAbi, "setAddress", [dns(name), 60n, a]);
export const setText = (resolver: Address, name: string, key: string, value: string) => write(resolver, resolverAbi, "setText", [dns(name), key, value]);
/** ENSIP-24 data record (used for ENSIP-28 account listings and ENSIP-31 payment preferences). */
export const setData = (resolver: Address, name: string, key: string, value: Hex) => write(resolver, resolverAbi, "setData", [dns(name), key, value]);

/** Lets the agent's own key edit its availability and context, like Bindr's agents. */
export async function grantAgentKeys(resolver: Address, agentAddress: Address) {
  for (const key of ["bindr.availability", "agent-context"]) {
    const setter = encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: ["0x", key, ""] });
    await write(resolver, resolverAbi, "grantSetterRoles", [setter, agentAddress]);
  }
}
