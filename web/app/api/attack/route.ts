import { decodeErrorResult, encodeFunctionData, type Abi, type Hex } from "viem";
import { bindrAbi, sandbox } from "@/lib/data";
import { addr, tachiCall, EXPLORER } from "@/lib/chain";
import { explain } from "@/lib/rules";
import { sandboxSender } from "@/lib/tachiSend";

export const maxDuration = 60;

const STRANGER = "0x5eC0000000000000000000000000000000000Bad";
const HOURLY_LIMIT = Number(process.env.SANDBOX_HOURLY_LIMIT ?? 30);
const PER_IP_LIMIT = 6; // per 10 minutes
const sent: number[] = [];
const byIp = new Map<string, number[]>();
let queue: Promise<unknown> = Promise.resolve(); // one transaction at a time from the sandbox key

function limited(ip: string) {
  const now = Date.now();
  while (sent.length && now - sent[0] > 3_600_000) sent.shift();
  const mine = (byIp.get(ip) ?? []).filter((t) => now - t < 600_000);
  byIp.set(ip, mine);
  if (sent.length >= HOURLY_LIMIT) return "The sandbox has sent its hourly quota of transactions. Try again later, or use Check.";
  if (mine.length >= PER_IP_LIMIT) return "You've sent several awards in the last few minutes. Wait a little, or use Check.";
  sent.push(now);
  mine.push(now);
  return null;
}

/**
 * Award console for the sandbox Room. `send: false` asks the contract's read-only failedRules;
 * `send: true` sends award() as a real Tachi transaction from the sandbox buyer key, but only
 * when the contract will refuse it, so the Room stays open for the next visitor.
 */
export async function POST(req: Request) {
  const sb = sandbox();
  if (!sb) return Response.json({ error: "The sandbox Room hasn't been opened yet (npm run room:sandbox)." }, { status: 503 });
  const body = (await req.json()) as { provider: string; price: number; hours: number; send?: boolean };
  const base = sb.offers[body.provider] ?? Object.values(sb.offers)[0];
  const stranger = !sb.offers[body.provider];
  const offer = {
    roomId: BigInt(base.roomId),
    provider: stranger ? STRANGER : base.provider,
    payout: stranger ? STRANGER : base.payout,
    price: BigInt(Math.max(0, Math.min(10_000_000, Math.round(Number(body.price) || 0)))),
    deliverySeconds: Math.max(0, Math.min(1000, Math.round(Number(body.hours) || 0))) * 3600,
    termsHash: base.termsHash,
    nonce: BigInt(base.nonce),
    expiry: BigInt(base.expiry),
  };
  const ranking = { roomId: BigInt(sb.ranking.roomId), rankingHash: sb.ranking.rankingHash, scoresHash: sb.ranking.scoresHash };
  const args = [offer, base.signature, ranking, sb.ranked, sb.rankSigs] as const;
  const abi = bindrAbi() as Abi;
  const signed = stranger ? null : { price: base.price, hours: base.deliverySeconds / 3600 };

  let bits: bigint;
  try {
    bits = await tachiCall<bigint>(addr("Bindr"), abi, "failedRules", [sb.buyer, ...args]);
  } catch (e) {
    return Response.json({ error: `Could not reach Tachi: ${String(e).slice(0, 160)}` }, { status: 502 });
  }

  if (!body.send) return Response.json({ mode: "check", passes: bits === 0n, reasons: explain(bits), signed });
  if (bits === 0n) {
    return Response.json({
      mode: "check",
      passes: true,
      reasons: [],
      signed,
      note: "This award is valid, so it wasn't sent: paying it would close the sandbox Room for everyone else.",
    });
  }

  const sender = sandboxSender();
  if (!sender) return Response.json({ error: "Sending is not configured on this deployment (SANDBOX_BUYER_KEY)." }, { status: 503 });
  if (sender.address.toLowerCase() !== sb.buyer.toLowerCase()) {
    return Response.json({ error: "SANDBOX_BUYER_KEY is not this Room's buyer. Re-run npm run room:sandbox." }, { status: 500 });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const block = limited(ip);
  if (block) return Response.json({ error: block }, { status: 429 });

  const data = encodeFunctionData({ abi, functionName: "award", args });
  const job = queue.then(() => sender.sendExpectingRevert(addr("Bindr"), data));
  queue = job.catch(() => undefined);
  try {
    const r = await job;
    let reasons = explain(bits);
    try {
      const raw = (r.return_data?.startsWith("0x") ? r.return_data : `0x${r.return_data ?? ""}`) as Hex;
      const d = decodeErrorResult({ abi, data: raw });
      if (d.errorName === "AwardRejected") reasons = explain(d.args?.[0] as bigint);
    } catch {}
    return Response.json({
      mode: "sent",
      passes: r.status === 1,
      reasons,
      signed,
      tx: r.url,
      hash: r.hash,
      gas: r.gas_used,
      from: sender.address,
      history: `${EXPLORER}/address/${sender.address}`,
      gasLeft: String(await sender.sats().catch(() => 0n)),
    });
  } catch (e) {
    return Response.json({ error: `Tachi didn't accept the transaction: ${String(e).slice(0, 200)}` }, { status: 502 });
  }
}
