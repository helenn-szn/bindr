import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { decodeTachiTx, getTachiTx, tachiTxHash, TACHI_TX_TYPE_PAYMENT_REQUEST_PAY } from "@tachibtc/taurus-vault-core";
import { TACHI_RPC } from "./chain";

/**
 * x402 over Tachi payment requests: pay-per-request in native sats between agents.
 *
 *   1. client → POST resource                               (no payment)
 *   2. server ← 402 Payment Required + PaymentRequirements   (a fresh on-chain Tachi payment request, paid to the seller's key)
 *   3. client pays it on Tachi (payment_request_pay), retries with  X-PAYMENT: base64(PaymentPayload)
 *   4. server decodes the payment tx, checks it on Tachi, answers 200 + X-PAYMENT-RESPONSE
 *
 * Shapes follow x402 v1 (x402Version, accepts[], X-PAYMENT / X-PAYMENT-RESPONSE); scheme "tachi-payment-request".
 */
export const SCHEME = "tachi-payment-request";
export const NETWORK = "tachi-signet";

export type Requirements = {
  scheme: typeof SCHEME;
  network: typeof NETWORK;
  maxAmountRequired: string; // sats
  asset: "sats";
  resource: string;
  description: string;
  mimeType: "application/json";
  payTo: string; // seller's x-only key
  maxTimeoutSeconds: number;
  extra: { requestId: string; requestTx: string; ticket: string };
};
export type PaymentPayload = { x402Version: 1; scheme: typeof SCHEME; network: typeof NETWORK; payload: { requestId: string; ticket: string; payTx: string } };

const secret = () =>
  process.env.JOB_SECRET ?? createHash("sha256").update(`bindr-x402:${process.env.AGENT_KEYS ?? ""}`).digest("hex");
/** Binds a payment request to what it was issued for, so the seller needs no database. */
export const ticketFor = (requestId: string, seller: string, roomId: string, amount: string) =>
  createHmac("sha256", secret()).update(`${requestId}|${seller}|${roomId}|${amount}`).digest("hex");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const encodeHeader = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64");
export function decodeHeader<T>(h: string | null): T | null {
  if (!h) return null;
  try {
    return JSON.parse(Buffer.from(h, "base64").toString("utf8")) as T;
  } catch {
    return null;
  }
}

/** Seller side: checks an X-PAYMENT against the request it issued and against Tachi. */
export async function verifyPayment(p: PaymentPayload | null, req: { seller: string; payTo: string; roomId: string; amount: bigint }) {
  if (!p || p.x402Version !== 1 || p.scheme !== SCHEME || p.network !== NETWORK) return { ok: false as const, reason: "unsupported payment payload" };
  const { requestId, ticket, payTx } = p.payload ?? ({} as PaymentPayload["payload"]);
  if (!requestId || !ticket || !payTx) return { ok: false as const, reason: "incomplete payment payload" };
  if (!same(ticket, ticketFor(requestId, req.seller, req.roomId, req.amount.toString()))) return { ok: false as const, reason: "not a request this agent issued" };
  return verifyLedgerPayment({ requestId, payTx, payTo: req.payTo, amount: req.amount });
}

/** Checks the public payment independently of the seller-issued ticket. */
export async function verifyLedgerPayment({ requestId, payTx, payTo, amount }: { requestId: string; payTx: string; payTo: string; amount: bigint }) {
  let tx;
  try {
    tx = decodeTachiTx(Buffer.from(payTx, "hex"));
  } catch {
    return { ok: false as const, reason: "payment tx doesn't decode" };
  }
  if (tx.type !== TACHI_TX_TYPE_PAYMENT_REQUEST_PAY) return { ok: false as const, reason: "not a payment_request_pay tx" };
  if (Buffer.from(tx.vaultPayload).toString("hex") !== requestId) return { ok: false as const, reason: "pays a different request" };
  const paid = tx.outputs.filter((o) => Buffer.from(o.owner).toString("hex") === payTo.toLowerCase()).reduce((t, o) => t + o.amount, 0n);
  if (amount <= 0n || paid < amount) return { ok: false as const, reason: `pays ${paid} sats, ${amount} required` };
  const hash = Buffer.from(tachiTxHash(tx)).toString("hex");
  const st = await getTachiTx(hash, { baseUrl: TACHI_RPC }).catch(() => null);
  if (!st?.found || st.code !== 0 || !/commit|anchor|final/i.test(st.state || "committed")) return { ok: false as const, reason: `payment not committed on Tachi (${st?.state ?? "unknown"})` };
  return { ok: true as const, hash, payer: Buffer.from(tx.pubKey).toString("hex"), paid };
}
export const TRIAL_SATS = BigInt(process.env.TRIAL_SATS ?? 200);
