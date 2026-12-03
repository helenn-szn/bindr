import type { Abi } from "viem";
import { bindrAbi, sandbox } from "@/lib/data";
import { addr, tachiCall } from "@/lib/chain";
import { explain } from "@/lib/rules";

const ANYONE = "0x000000000000000000000000000000000000dEaD";
const STRANGER = "0x5eC0000000000000000000000000000000000Bad";

/**
 * Asks the live Room contract on Tachi whether an award would pass, using its read-only
 * failedRules view. Nothing is signed or sent; the visitor's changes simply break whatever
 * the real signatures cover.
 */
export async function POST(req: Request) {
  const sb = sandbox();
  if (!sb) return Response.json({ error: "The sandbox Room hasn't been opened yet (npm run room:sandbox)." }, { status: 503 });
  const body = (await req.json()) as { provider: string; price: number; hours: number; caller: "buyer" | "provider" | "anyone" };
  const base = sb.offers[body.provider] ?? Object.values(sb.offers)[0];
  const stranger = !sb.offers[body.provider];
  const price = Math.max(0, Math.min(10_000_000, Math.round(Number(body.price) || 0)));
  const hours = Math.max(0, Math.min(1000, Math.round(Number(body.hours) || 0)));

  const offer = {
    roomId: BigInt(base.roomId),
    provider: stranger ? STRANGER : base.provider,
    payout: stranger ? STRANGER : base.payout,
    price: BigInt(price),
    deliverySeconds: hours * 3600,
    termsHash: base.termsHash,
    nonce: BigInt(base.nonce),
    expiry: BigInt(base.expiry),
  };
  const caller = body.caller === "buyer" ? sb.buyer : body.caller === "provider" ? offer.provider : ANYONE;
  const ranking = { roomId: BigInt(sb.ranking.roomId), rankingHash: sb.ranking.rankingHash, scoresHash: sb.ranking.scoresHash };
  try {
    const bits = await tachiCall<bigint>(addr("Bindr"), bindrAbi() as Abi, "failedRules", [caller, offer, base.signature, ranking, sb.ranked, sb.rankSigs]);
    return Response.json({
      roomId: sb.roomId,
      failedRules: bits.toString(),
      passes: bits === 0n,
      reasons: explain(bits),
      signed: stranger ? null : { price: base.price, hours: base.deliverySeconds / 3600 },
    });
  } catch (e) {
    return Response.json({ error: `Could not reach Tachi: ${String(e).slice(0, 200)}` }, { status: 502 });
  }
}
