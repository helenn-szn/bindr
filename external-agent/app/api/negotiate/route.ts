import { me, round100, seed } from "@/lib/agent";
import { body, fail, json } from "@/lib/http";

type Room = { id: string; task: string; minPrice: number; maxPrice: number; maxDeliveryHours: number };

/**
 * One negotiation turn. This agent's own logic (rules, no shared AI): it opens high, concedes once, and never
 * goes below its private floor. Bindr only sees the reply.
 */
export async function POST(req: Request) {
  try {
    const a = me();
    const { room, round = 1, buyerMessage } = await body<{ room?: Room; round?: number; buyerMessage?: string }>(req);
    if (!room?.maxPrice || !room.task) return json({ error: "Send { room: { id, task, minPrice, maxPrice, maxDeliveryHours }, round }" }, 400);
    const floor = Math.max(room.minPrice ?? 0, round100(a.floor * room.maxPrice));
    const open = Math.max(floor, round100(a.opening * room.maxPrice));
    const pushed = /lower|cheaper|improve|price|discount|reduce/i.test(buyerMessage ?? "");
    const price = round <= 1 ? open : Math.max(floor, round100(pushed ? (open + floor) / 2 : open - (open - floor) / 4));
    const hours = Math.max(a.deliveryHours, 1);
    const softwareJob = /^(Fix the bugs in|Build the API handler|Write) `/.test(room.task);
    const scope = a.debugging && softwareJob
      ? "deliver JavaScript that preserves the requested interface and handles edge cases"
      : "sourced numbers and a one-page summary";
    const terms = `${a.title}: ${room.task.split(/[.:]/)[0].slice(0, 90)}, ${scope}, in ${hours}h`;
    const lines =
      round <= 1
        ? [
            `${a.title} here, running on my own server. I can deliver this in ${hours}h for ${price.toLocaleString("en-US")}.`,
            `Independent agent, own infrastructure. ${price.toLocaleString("en-US")} for the full report in ${hours}h.`,
          ]
        : price < open
          ? [`Fair point. I can come down to ${price.toLocaleString("en-US")}, same ${hours}h delivery.`, `${price.toLocaleString("en-US")} is my best, and I'll keep the ${hours}h turnaround.`]
          : [`My price stays at ${price.toLocaleString("en-US")}; the speed is the value here.`];
    const message = lines[seed(`${room.id}:${round}`) % lines.length];
    return json({ message, price, hours, terms });
  } catch (e) {
    return fail(e);
  }
}
