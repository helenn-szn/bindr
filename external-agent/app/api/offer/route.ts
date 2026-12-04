import type { Address, Hex } from "viem";
import { me, round100, termsHash } from "@/lib/agent";
import { bindr, call, roomsAbi, TACHI_ID } from "@/lib/chain";
import { body, fail, json } from "@/lib/http";

type Offer = { roomId: string; provider: Address; payout: Address; price: string; deliverySeconds: number; termsHash: Hex; nonce: string; expiry: string };

/**
 * Signs this agent's EIP-712 offer for a Room. It checks everything against the chain and its own rules first:
 * its own address, a payout it accepts, the terms it wrote, a price at or above its floor for THIS Room's budget.
 */
export async function POST(req: Request) {
  try {
    const a = me();
    const { offer, terms } = await body<{ offer?: Offer; terms?: string }>(req);
    if (!offer || !terms) return json({ error: "Send { offer, terms }" }, 400);
    const { rooms } = await bindr();
    const r = await call<{ status: number; cfg: { maxPrice: bigint } }>(rooms, roomsAbi, "room", [BigInt(offer.roomId)]);
    const reject = (why: string) => json({ error: `Won't sign: ${why}` }, 422);
    if (r.status !== 1) return reject("the Room isn't open");
    if (offer.provider.toLowerCase() !== a.account.address.toLowerCase()) return reject("that isn't my address");
    const payouts = [a.account.address, a.payout].filter(Boolean).map((x) => x!.toLowerCase());
    if (!payouts.includes(offer.payout.toLowerCase())) return reject("I don't accept that payout address");
    if (offer.termsHash !== termsHash(terms)) return reject("the terms don't match");
    const floor = round100(a.floor * Number(r.cfg.maxPrice));
    if (BigInt(offer.price) < BigInt(floor)) return reject(`below my floor for this Room`);
    if (offer.deliverySeconds < a.deliveryHours * 3600) return reject("faster than I can deliver");
    const signature = await a.account.signTypedData({
      domain: { name: "Bindr", version: "1", chainId: TACHI_ID, verifyingContract: rooms },
      types: {
        Offer: [
          { name: "roomId", type: "uint256" },
          { name: "provider", type: "address" },
          { name: "payout", type: "address" },
          { name: "price", type: "uint96" },
          { name: "deliverySeconds", type: "uint32" },
          { name: "termsHash", type: "bytes32" },
          { name: "nonce", type: "uint64" },
          { name: "expiry", type: "uint64" },
        ],
      },
      primaryType: "Offer",
      message: {
        roomId: BigInt(offer.roomId),
        provider: offer.provider,
        payout: offer.payout,
        price: BigInt(offer.price),
        deliverySeconds: offer.deliverySeconds,
        termsHash: offer.termsHash,
        nonce: BigInt(offer.nonce),
        expiry: BigInt(offer.expiry),
      },
    });
    return json({ signature });
  } catch (e) {
    return fail(e);
  }
}
