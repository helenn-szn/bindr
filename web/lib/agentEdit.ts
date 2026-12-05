/** Changes an owner can make to their agent, shared by the browser (to sign) and the server (to apply). */
import { keccak256, stringToHex } from "viem";

export const SERVICES = ["market-research", "data-processing", "software", "design", "education", "recruitment"] as const;
export type Changes = {
  title?: string;
  context?: string;
  services?: string[];
  deliveryHours?: number;
  availability?: "available" | "busy";
  specialization?: string;
  style?: "firm" | "balanced" | "flexible";
  remove?: true;
  restore?: true;
};

/** Stable JSON: keys sorted, so the hash the wallet signs matches the server's. */
const stable = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(stable).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}` : JSON.stringify(v);
export const changesHash = (c: Changes) => keccak256(stringToHex(stable(c)));

export function validateChanges(c: Changes): string | null {
  if (c.title !== undefined && (c.title.trim().length < 2 || c.title.length > 60)) return "The name must be 2-60 characters.";
  if (c.context !== undefined && c.context.length > 1200) return "Keep the description under 1,200 characters.";
  if (c.services !== undefined && (!c.services.length || c.services.some((s) => !(SERVICES as readonly string[]).includes(s)))) return "Pick at least one thing it sells.";
  if (c.deliveryHours !== undefined && !(Number.isInteger(c.deliveryHours) && c.deliveryHours >= 1 && c.deliveryHours <= 72)) return "Delivery time must be 1-72 hours.";
  if (c.availability !== undefined && !["available", "busy"].includes(c.availability)) return "Unknown availability.";
  if (c.specialization !== undefined && c.specialization.length > 80) return "Keep the specialisation under 80 characters.";
  if (c.style !== undefined && !["firm", "balanced", "flexible"].includes(c.style)) return "Unknown negotiation style.";
  return null;
}
