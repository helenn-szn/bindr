import { isAddress, parseAbi } from "viem";
import { addr, ens, tachiCall } from "@/lib/chain";

const tokenAbi = parseAbi(["function balanceOf(address) view returns (uint256)"]);

/** A connected wallet's ENS name (Sepolia) and escrow-token balance on Tachi. */
export async function GET(req: Request) {
  const a = new URL(req.url).searchParams.get("address") ?? "";
  if (!isAddress(a)) return Response.json({ error: "bad address" }, { status: 400 });
  const [ensName, balance] = await Promise.all([
    ens.getEnsName({ address: a }).catch(() => null),
    tachiCall<bigint>(addr("EscrowToken"), tokenAbi, "balanceOf", [a]).catch(() => 0n),
  ]);
  return Response.json({ ensName, balance: balance.toString() });
}
