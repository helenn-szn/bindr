import { evmAddressFromPubKey } from "@tachibtc/tachi-sdk-ts";
import { call, roomsAbi } from "@/lib/chain";
import { myRoom } from "@/lib/buyer";
import { body, fail, json } from "@/lib/http";

/**
 * x402, the buyer's side: pays a seller's Tachi payment request for its trial answer, from this agent's own sats.
 * It checks everything against the chain first, so nobody can use this endpoint to drain it:
 *   the Room is open and names this agent as its buyer; the payee is a seller admitted to that Room;
 *   the payment request exists on Tachi and was opened by that seller; the price is under MAX_TRIAL_SATS.
 */
export async function POST(req: Request) {
  try {
    const { roomId = "", requestId = "", payTo = "", sats = "0" } = await body<{ roomId?: string; requestId?: string; payTo?: string; sats?: string }>(req);
    const { a, rooms, r } = await myRoom(roomId);
    const reject = (why: string, status = 422) => json({ error: `Won't pay: ${why}` }, status);
    if (r.status !== 1) return reject("the Room isn't open");
    if (!/^[0-9a-f]{64}$/i.test(requestId) || !/^[0-9a-f]{64}$/i.test(payTo)) return reject("send { roomId, requestId, payTo, sats }", 400);
    const amount = BigInt(sats);
    if (amount <= 0n || amount > a.maxTrialSats) return reject(`${amount} sats is over my ${a.maxTrialSats} sat limit for a trial`);
    const seller = evmAddressFromPubKey(payTo) as `0x${string}`;
    const payout = await call<string>(rooms, roomsAbi, "payoutOf", [BigInt(roomId), seller]);
    if (/^0x0{40}$/i.test(payout)) return reject("the payee isn't a seller admitted to this Room");
    const tx = await a.tachi.client.getTransaction(requestId);
    if (tx.type !== "payment_request" || tx.state !== "committed") return reject("that payment request isn't on Tachi");
    if (!tx.vout?.some((o) => o.owner?.toLowerCase() === payTo.toLowerCase())) return reject("the payment request wasn't opened by that seller");
    const pay = await a.tachi.payRequest(requestId.toLowerCase(), payTo.toLowerCase(), amount);
    return json({ url: pay.url, txHex: pay.txHex, hash: pay.hash });
  } catch (e) {
    return fail(e, (e as { status?: number }).status ?? 500);
  }
}
