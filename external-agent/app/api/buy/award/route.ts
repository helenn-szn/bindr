import { encodeFunctionData, type Address, type Hex } from "viem";
import { call, roomsAbi } from "@/lib/chain";
import { myRoom } from "@/lib/buyer";
import { body, fail, json } from "@/lib/http";

type Offer = { roomId: string; provider: Address; payout: Address; price: string; deliverySeconds: number; termsHash: Hex; nonce: string; expiry: string };
type Ranking = { roomId: string; rankingHash: Hex; scoresHash: Hex };

/**
 * Only a Room's buyer can award it. This agent checks the award with the contract's own rule check
 * (failedRules, as itself) and only then sends it with its own key. A bad award never leaves this server.
 */
export async function POST(req: Request) {
  try {
    const { roomId = "", offer, signature, ranking, ranked, rankSigs } = await body<{
      roomId?: string;
      offer?: Offer;
      signature?: Hex;
      ranking?: Ranking;
      ranked?: Address[];
      rankSigs?: Hex[];
    }>(req);
    const { a, rooms, r } = await myRoom(roomId);
    if (r.status === 2 && offer && r.winner.toLowerCase() === offer.provider.toLowerCase()) return json({ already: true, tx: null, error: "Already awarded" });
    if (r.status !== 1) return json({ error: "Won't award: the Room isn't open" }, 409);
    if (!offer || !signature || !ranking || !ranked || !rankSigs) return json({ error: "Send { roomId, offer, signature, ranking, ranked, rankSigs }" }, 400);
    if (offer.roomId !== roomId || ranking.roomId !== roomId) return json({ error: "Won't award: the offer is for another Room" }, 422);
    const args = [
      {
        roomId: BigInt(offer.roomId),
        provider: offer.provider,
        payout: offer.payout,
        price: BigInt(offer.price),
        deliverySeconds: offer.deliverySeconds,
        termsHash: offer.termsHash,
        nonce: BigInt(offer.nonce),
        expiry: BigInt(offer.expiry),
      },
      signature,
      { roomId: BigInt(ranking.roomId), rankingHash: ranking.rankingHash, scoresHash: ranking.scoresHash },
      ranked,
      rankSigs,
    ] as const;
    const bits = await call<bigint>(rooms, roomsAbi, "failedRules", [a.account.address, ...args]);
    if (bits !== 0n) return json({ error: `Won't award: the contract would reject it (rule bits ${bits.toString(2)})` }, 422);
    const tx = await a.tachi.send(rooms, encodeFunctionData({ abi: roomsAbi, functionName: "award", args }));
    return json({ tx: tx.url });
  } catch (e) {
    return fail(e, (e as { status?: number }).status ?? 500);
  }
}
