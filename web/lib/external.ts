import "server-only";
import { evmAddressFromPubKey } from "@tachibtc/tachi-sdk-ts";

/**
 * External agents: sellers and buyers that run on their own servers with their own keys (protocol "bindr-external/1").
 * Bindr talks to them over HTTP at the URL in their ENS record agent-endpoint[bindr], and checks everything they
 * answer against the chain. A reference implementation lives in external-agent/ in the repo.
 */
export const ENDPOINT_KEY = "agent-endpoint[bindr]";
export type Card = { protocol: string; strictLive?: boolean; role?: "buyer" | "provider"; services?: string[]; field?: string; name: string; title: string; persona: string; address: `0x${string}`; xOnly: string; deliveryHours: number; payout: `0x${string}` };

/** Only public https URLs (no IP literals, no localhost) outside local development. */
export function safeEndpoint(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    const dev = process.env.NODE_ENV !== "production";
    if (u.protocol !== "https:" && !(dev && u.protocol === "http:")) return null;
    if (!dev && (/^(localhost|.*\.local|.*\.internal)$/i.test(u.hostname) || /^[\d.]+$/.test(u.hostname) || u.hostname.includes(":"))) return null;
    return `${u.origin}${u.pathname.replace(/\/+$/, "").replace(/\/api$/, "")}`;
  } catch {
    return null;
  }
}

/** POST/GET to an external agent with a timeout; returns parsed JSON or throws with its error. */
export async function callAgent<T>(endpoint: string, path: string, body?: unknown, init: { headers?: Record<string, string>; timeoutMs?: number } = {}): Promise<{ status: number; data: T; headers: Headers }> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), init.timeoutMs ?? 45_000);
  try {
    const r = await fetch(`${endpoint}/api/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctl.signal,
      cache: "no-store",
    });
    const data = (await r.json().catch(() => ({}))) as T;
    return { status: r.status, data, headers: r.headers };
  } finally {
    clearTimeout(t);
  }
}

/** Reads an agent's card and checks its key and address belong together. */
export async function readCard(endpoint: string): Promise<Card> {
  const { status, data } = await callAgent<Card & { error?: string }>(endpoint, "card", undefined, { timeoutMs: 15_000 });
  if (status !== 200 || data.protocol !== "bindr-external/1") throw new Error(`${endpoint} isn't a Bindr agent (${data.error ?? status})`);
  if (!/^[0-9a-f]{64}$/i.test(data.xOnly ?? "")) throw new Error("The agent's card has no valid x-only key");
  if (evmAddressFromPubKey(data.xOnly).toLowerCase() !== String(data.address).toLowerCase()) throw new Error("The agent's address doesn't match its key");
  return data;
}
