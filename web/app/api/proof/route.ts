import { NextResponse } from "next/server";
import { proofFor } from "@/lib/proof";

export async function GET(req: Request) {
  const tx = new URL(req.url).searchParams.get("tx")?.replace(/^0x/, "").toLowerCase() ?? "";
  if (!/^[0-9a-f]{64}$/.test(tx)) return NextResponse.json({ error: "tx must be a 32-byte hex hash" }, { status: 400 });
  try {
    const p = await proofFor(tx);
    // Anchored proofs never change; unanchored ones are re-checked each minute.
    return NextResponse.json(p, { headers: { "cache-control": p.bitcoinBlock ? "public, s-maxage=86400" : "public, s-maxage=60" } });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message).slice(0, 200) }, { status: 502 });
  }
}
