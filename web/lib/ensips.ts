/**
 * ENSIP-24 data records, ENSIP-28 owned accounts and ENSIP-31 payment preferences.
 * Pure helpers shared by the website and the scripts (no secrets, no server-only imports).
 *
 *   ENSIP-28  accounts[<chainId>]             abi.encode(address...)
 *             accounts[<chainId>][<0xaccount>] abi.encode(uint256 expiresAt, bytes signature)
 *             signature = EIP-712 Consent{node, accountChainId, account, expiresAt}
 *             domain {name:"ENS Name Owned Accounts", version:"1", chainId:<chain of the ENS records>}
 *   ENSIP-31  payment-preference              ERC-7930 entries concatenated
 */
import {
  concat,
  decodeAbiParameters,
  encodeAbiParameters,
  encodeFunctionData,
  decodeFunctionResult,
  namehash,
  parseAbi,
  recoverTypedDataAddress,
  toHex,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { normalize, packetToBytes } from "viem/ens";

export const SEPOLIA_ID = 11155111;
export const TACHI_ID = 0x54434849; // 1413695561

// ---------------------------------------------------------------- ERC-7930
export function erc7930(chainId: number, address?: string): Hex {
  let ref = chainId.toString(16);
  if (ref.length % 2) ref = "0" + ref;
  const target = address ? address.slice(2).toLowerCase() : "";
  return `0x00010000${(ref.length / 2).toString(16).padStart(2, "0")}${ref}${(target.length / 2).toString(16).padStart(2, "0")}${target}` as Hex;
}

/** Parses concatenated ERC-7930 v1 EVM entries. Returns null if any entry is malformed (ENSIP-31: ignore the whole record). */
export function parse7930List(v: Hex | null | undefined): { chainId: number; address: Address | null }[] | null {
  if (!v || v === "0x") return [];
  const h = v.slice(2);
  const out: { chainId: number; address: Address | null }[] = [];
  let i = 0;
  while (i < h.length) {
    if (h.slice(i, i + 8) !== "00010000") return null; // version 1, chain type eip155
    const refLen = parseInt(h.slice(i + 8, i + 10), 16) * 2;
    const ref = h.slice(i + 10, i + 10 + refLen);
    const addrLen = parseInt(h.slice(i + 10 + refLen, i + 12 + refLen), 16) * 2;
    const addr = h.slice(i + 12 + refLen, i + 12 + refLen + addrLen);
    if (!refLen || (addrLen !== 0 && addrLen !== 40) || addr.length !== addrLen) return null;
    out.push({ chainId: parseInt(ref, 16), address: addrLen ? (`0x${addr}` as Address) : null });
    i += 12 + refLen + addrLen;
  }
  return out;
}

// ---------------------------------------------------------------- ENSIP-31
export const PAYMENT_PREFERENCE = "payment-preference";
export const paymentPreference = (entries: Hex[]) => concat(entries);

// ---------------------------------------------------------------- ENSIP-28
export const accountsKey = (chainId: number) => `accounts[${chainId}]`;
export const proofKey = (chainId: number, account: string) => `accounts[${chainId}][${account.toLowerCase()}]`;
export const encodeAccounts = (accounts: Address[]) => (accounts.length ? concat(accounts.map((a) => encodeAbiParameters([{ type: "address" }], [a]))) : "0x");
export function decodeAccounts(v: Hex | null | undefined): Address[] {
  if (!v || v === "0x") return [];
  const h = v.slice(2);
  if (h.length % 64) return [];
  const out: Address[] = [];
  for (let i = 0; i < h.length; i += 64) out.push(`0x${h.slice(i + 24, i + 64)}` as Address);
  return out;
}
export const encodeProof = (expiresAt: bigint, signature: Hex) => encodeAbiParameters([{ type: "uint256" }, { type: "bytes" }], [expiresAt, signature]);
export function decodeProof(v: Hex | null | undefined): { expiresAt: bigint; signature: Hex } | null {
  if (!v || v === "0x") return null;
  try {
    const [expiresAt, signature] = decodeAbiParameters([{ type: "uint256" }, { type: "bytes" }], v);
    return { expiresAt, signature };
  } catch {
    return null;
  }
}

/** The EIP-712 payload a listed account signs to consent (ENSIP-28). `recordsChainId` = chain the ENS records live on. */
export function consentTypedData(name: string, accountChainId: number, account: Address, expiresAt: bigint, recordsChainId = SEPOLIA_ID) {
  return {
    domain: { name: "ENS Name Owned Accounts", version: "1", chainId: recordsChainId },
    types: {
      Consent: [
        { name: "node", type: "bytes32" },
        { name: "accountChainId", type: "uint256" },
        { name: "account", type: "address" },
        { name: "expiresAt", type: "uint256" },
      ],
    },
    primaryType: "Consent" as const,
    message: { node: namehash(normalize(name)), accountChainId: BigInt(accountChainId), account, expiresAt },
  };
}

const TWO_YEARS = 2n * 365n * 24n * 3600n;
/** Checks one proof (ECDSA accounts; contract accounts on Sepolia via the client's ERC-1271/6492 support). */
export async function verifyConsent(
  name: string,
  accountChainId: number,
  account: Address,
  proof: { expiresAt: bigint; signature: Hex } | null,
  sepolia?: PublicClient,
): Promise<{ ok: boolean; reason: string }> {
  if (!proof) return { ok: false, reason: "no proof record" };
  const now = BigInt(Math.floor(Date.now() / 1000));
  if (proof.expiresAt === 0n || proof.signature === "0x") return { ok: false, reason: "empty proof" };
  if (now >= proof.expiresAt) return { ok: false, reason: "expired" };
  if (proof.expiresAt - now > TWO_YEARS) return { ok: false, reason: "expiry more than two years away" };
  const td = consentTypedData(name, accountChainId, account, proof.expiresAt);
  try {
    if (accountChainId === SEPOLIA_ID && sepolia) {
      const ok = await sepolia.verifyTypedData({ address: account, ...td, signature: proof.signature });
      return { ok, reason: ok ? "valid consent" : "bad signature" };
    }
    const who = await recoverTypedDataAddress({ ...td, signature: proof.signature });
    const ok = who.toLowerCase() === account.toLowerCase();
    return { ok, reason: ok ? "valid consent" : "bad signature" };
  } catch {
    return { ok: false, reason: "bad signature" };
  }
}

// ---------------------------------------------------------------- reading ENSIP-24 data records
const urAbi = parseAbi(["function resolve(bytes name, bytes data) view returns (bytes, address)"]);
const dataAbi = parseAbi(["function data(bytes32 node, string key) view returns (bytes)"]);

/** Reads an ENSIP-24 data record through ENS's Universal Resolver. Null if unset or unreachable. */
export async function getEnsData(client: PublicClient, name: string, key: string): Promise<Hex | null> {
  const ur = client.chain?.contracts?.ensUniversalResolver?.address as Address | undefined;
  if (!ur) return null;
  try {
    const n = normalize(name);
    const call = encodeFunctionData({ abi: dataAbi, functionName: "data", args: [namehash(n), key] });
    const [res] = await client.readContract({ address: ur, abi: urAbi, functionName: "resolve", args: [toHex(packetToBytes(n)), call] });
    const v = decodeFunctionResult({ abi: dataAbi, functionName: "data", data: res });
    return v && v !== "0x" ? v : null;
  } catch {
    return null;
  }
}

/** All ENSIP-28 accounts a name lists on one chain, each with its verification result. */
export async function ownedAccounts(client: PublicClient, name: string, chainId: number) {
  const list = decodeAccounts(await getEnsData(client, name, accountsKey(chainId)));
  return Promise.all(
    list.map(async (account) => {
      const proof = decodeProof(await getEnsData(client, name, proofKey(chainId, account)));
      const v = await verifyConsent(name, chainId, account, proof, client);
      return { account, chainId, verified: v.ok, reason: v.reason, expiresAt: proof?.expiresAt ?? null };
    }),
  );
}
