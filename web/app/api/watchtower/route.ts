import { NextResponse } from "next/server";
import { watchtower } from "@/lib/proof";

export async function GET() {
  try {
    return NextResponse.json(await watchtower(), { headers: { "cache-control": "public, s-maxage=60" } });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message).slice(0, 200) }, { status: 502 });
  }
}
