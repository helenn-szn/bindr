import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { secp256k1 } from "@noble/curves/secp256k1";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { TachiKey } from "./tachi";

/**
 * Demo keys for running Rooms from the website, from the AGENT_KEYS environment variable:
 * {"treasury": "0x…", "procurement": "0x…", "insight": "0x…", …, "coordinator": "0x…"}.
 * "treasury" is a capped demo treasury, not the team wallet. Never sent to the browser.
 */
export interface Agent {
  label: string;
  account: PrivateKeyAccount;
  tachi: TachiKey;
}

let cache: Record<string, Agent> | null = null;

/** Reads an env var, tolerating a pasted "NAME=" prefix, surrounding quotes and whitespace. */
export function envValue(name: string): string | undefined {
  const v = process.env[name]?.trim();
  if (!v) return undefined;
  return v.replace(new RegExp(`^${name}\\s*=\\s*`), "").replace(/^['"]|['"]$/g, "").trim() || undefined;
}

export function agentKeys(): Record<string, Agent> | null {
  if (cache) return cache;
  const raw = envValue("AGENT_KEYS");
  if (!raw) return null;
  let parsed: Record<string, string>;
  try {
    parsed = JSON.parse(raw) as Record<string, string>;
  } catch {
    throw new Error("AGENT_KEYS on this deployment isn't valid JSON. Paste only the part after AGENT_KEYS= from vercel-env.txt.");
  }
  cache = Object.fromEntries(
    Object.entries(parsed).map(([label, key]) => {
      const k = (key.startsWith("0x") ? key : `0x${key}`) as `0x${string}`;
      return [label, { label, account: privateKeyToAccount(k), tachi: new TachiKey(k) }];
    }),
  );
  return cache;
}

/**
 * Agents created by people get their own Tachi key, derived from a server secret and the agent's
 * ENS label. Nothing to store: the same label always gives the same key. Normalised to an even-Y
 * point, because a BIP-340 key's Tachi msg.sender is the address of its even-Y point.
 */
function master(): Buffer {
  const m = envValue("AGENT_MASTER");
  if (m) return createHash("sha256").update(`bindr-master:${m}`).digest();
  const k = envValue("AGENT_KEYS");
  if (!k) throw new Error("Owned agents aren't configured on this deployment (AGENT_MASTER).");
  return createHash("sha256").update(`bindr-master:${k}`).digest();
}
const N = secp256k1.CURVE.n;
const derivedCache: Record<string, Agent> = {};
export function derivedAgent(label: string): Agent {
  if (derivedCache[label]) return derivedCache[label];
  let d = BigInt("0x" + createHash("sha256").update(master()).update(`agent:${label}`).digest("hex")) % N;
  if (d === 0n) d = 1n;
  const pub = secp256k1.getPublicKey(d.toString(16).padStart(64, "0"), true);
  if (pub[0] === 3) d = N - d;
  const k = `0x${d.toString(16).padStart(64, "0")}` as `0x${string}`;
  return (derivedCache[label] = { label, account: privateKeyToAccount(k), tachi: new TachiKey(k) });
}

/** The key for an agent: Bindr's own agents from AGENT_KEYS, people's agents derived. */
export function agent(label: string): Agent {
  return agentKeys()?.[label] ?? derivedAgent(label);
}

/** True if this server's key for `label` is the one registered for it on Tachi. */
export function canSign(label: string, registered: string[]): boolean {
  try {
    const mine = agent(label).tachi.address.toLowerCase();
    return registered.some((x) => x?.toLowerCase() === mine);
  } catch {
    return false;
  }
}

/** Encrypt a small private note (an owner's negotiation style) so it can sit in a public ENS record. */
export function seal(plain: string): string {
  const key = createHash("sha256").update(master()).update("seal").digest();
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1:${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64")}`;
}
export function unseal(sealed?: string | null): string | null {
  if (!sealed?.startsWith("v1:")) return null;
  try {
    const raw = Buffer.from(sealed.slice(3), "base64");
    const key = createHash("sha256").update(master()).update("seal").digest();
    const d = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
