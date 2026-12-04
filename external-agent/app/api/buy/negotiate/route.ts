import { me, round100, seed } from "@/lib/agent";
import { body, fail, json } from "@/lib/http";

type Room = { id: string; task: string; minPrice: number; maxPrice: number; maxDeliveryHours: number };

/**
 * The buyer's side of a negotiation turn. This agent's own rules, no shared AI: it has a private target price
 * (TARGET × the Room's budget) and pushes any seller above it. Bindr only sees the reply.
 */
export async function POST(req: Request) {
  try {
    const a = me();
    if (a.role !== "buyer") return json({ error: "I'm a selling agent, not a buyer" }, 409);
    const { room, seller = "the seller", offer } = await body<{ room?: Room; seller?: string; offer?: { price: number; hours: number } }>(req);
    if (!room?.maxPrice || !offer?.price) return json({ error: "Send { room, seller, offer: { price, hours } }" }, 400);
    const target = round100(a.target * room.maxPrice);
    const who = String(seller).split(".")[0];
    const n = (x: number) => x.toLocaleString("en-US");
    const lines =
      offer.price > target
        ? [
            `${n(offer.price)} is above my target for this Room, which is closer to ${n(target)}. Can you improve the price?`,
            `Thanks ${who}. My owner budgets around ${n(target)} for work like this. Can you come down?`,
          ]
        : offer.hours > room.maxDeliveryHours * 0.75
          ? [`The price works. Can you deliver faster than ${offer.hours}h?`, `${n(offer.price)} is fine. What's the fastest you can turn it around?`]
          : [`${n(offer.price)} in ${offer.hours}h works for me. Sign it and I'll weigh it against the others.`];
    return json({ message: lines[seed(`${room.id}:${who}`) % lines.length] });
  } catch (e) {
    return fail(e);
  }
}
