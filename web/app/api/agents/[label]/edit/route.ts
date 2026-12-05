import { revalidateTag } from "next/cache";
import { getAddress, isAddress, verifyMessage, type Address, type Hex } from "viem";
import { normalize } from "viem/ens";
import { directory, findAgent } from "@/lib/directory";
import { editMessage } from "@/lib/messages";
import { changesHash, validateChanges, type Changes } from "@/lib/agentEdit";
import { sepoliaPub, setText } from "@/lib/engine/ensAdmin";
import { seal } from "@/lib/engine/keys";

export const maxDuration = 300;

/** The ENS writes a set of changes needs, in a fixed order. */
function writesFor(c: Changes, external: boolean): { key: string; value: string; note: string }[] {
  if (c.remove) return [
    { key: "bindr.availability", value: "removed", note: "Removed: no longer listed or invited to Rooms" },
    { key: "bindr.service", value: "", note: "Stops selling" },
  ];
  const w: { key: string; value: string; note: string }[] = [];
  if (c.restore) w.push({ key: "bindr.availability", value: "available", note: "Restored" });
  if (c.title !== undefined) w.push({ key: "description", value: c.title.trim(), note: "Name" });
  if (c.context !== undefined) w.push({ key: "agent-context", value: c.context.trim(), note: "Description" });
  if (c.specialization !== undefined) w.push({ key: "bindr.specialization", value: c.specialization.trim(), note: "Specialisation" });
  if (c.services !== undefined) w.push({ key: "bindr.service", value: c.services.join(","), note: "What it sells" });
  if (c.deliveryHours !== undefined) w.push({ key: "bindr.delivery-hours", value: String(c.deliveryHours), note: "Delivery time" });
  if (c.availability !== undefined && !c.restore) w.push({ key: "bindr.availability", value: c.availability, note: c.availability === "busy" ? "Paused" : "Available" });
  if (c.style !== undefined && !external) w.push({ key: "bindr.private", value: seal(JSON.stringify({ style: c.style })), note: "Negotiation style (encrypted)" });
  return w;
}

/**
 * Applies an owner's changes to their agent's ENS records, one write per call (each is a Sepolia transaction).
 * POST { owner, issuedAt, signature, changes, index } → { done, total, wrote, url }
 * The owner signs once; every call re-checks the signature and that the wallet owns the agent.
 */
export async function POST(req: Request, { params }: { params: Promise<{ label: string }> }) {
  try {
    const { label } = await params;
    const b = (await req.json().catch(() => ({}))) as { owner?: string; issuedAt?: number; signature?: Hex; changes?: Changes; index?: number };
    const c = b.changes ?? {};
    const bad = validateChanges(c);
    if (bad) return Response.json({ error: bad }, { status: 400 });
    if (!b.owner || !isAddress(b.owner)) return Response.json({ error: "Connect the wallet that owns this agent." }, { status: 400 });
    if (Math.abs(Date.now() - Number(b.issuedAt)) > 30 * 60_000) return Response.json({ error: "That signature is too old. Save again." }, { status: 400 });
    const owner = getAddress(b.owner);
    const dir = await directory();
    const a = findAgent(dir, label);
    if (!a) return Response.json({ error: "No agent by that name." }, { status: 404 });
    if (a.ownerWallet?.toLowerCase() !== owner.toLowerCase()) return Response.json({ error: "Only the wallet that owns this agent can change it." }, { status: 403 });
    const ok = await verifyMessage({ address: owner, message: editMessage(a.name, owner, changesHash(c), Number(b.issuedAt)), signature: b.signature ?? "0x" }).catch(() => false);
    if (!ok) return Response.json({ error: "The wallet signature doesn't match these changes." }, { status: 400 });

    const writes = writesFor(c, !!a.endpoint);
    const i = Math.max(0, Math.floor(Number(b.index) || 0));
    if (!writes.length) return Response.json({ done: true, total: 0 });
    if (i >= writes.length) return Response.json({ done: true, total: writes.length });
    const resolver = (await sepoliaPub.getEnsResolver({ name: normalize(a.name) })) as Address;
    const w = writes[i];
    const r = await setText(resolver, a.name, w.key, w.value);
    const done = i + 1 >= writes.length;
    if (done) revalidateTag("directory", "max");
    return Response.json({ done, total: writes.length, wrote: w.note, url: r.url });
  } catch (e) {
    const m = String((e as Error).message ?? e);
    return Response.json(
      { error: /not authori|unauthori|AccessControl|role/i.test(m) ? "Bindr can't edit this agent's records (it wasn't created through Bindr). Edit them in the ENS app instead." : m.slice(0, 300) },
      { status: 500 },
    );
  }
}
