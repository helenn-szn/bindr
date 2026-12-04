import "server-only";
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

export function agent(label: string): Agent {
  const a = agentKeys()?.[label];
  if (!a) throw new Error(`AGENT_KEYS has no key for "${label}"`);
  return a;
}
