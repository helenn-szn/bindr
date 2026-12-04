import { me, node, TACHI_ID } from "@/lib/agent";
import { body, fail, json } from "@/lib/http";

const SEPOLIA_ID = 11155111;

/** ENSIP-28: this agent's key consents to being listed on its own ENS name (and no other). */
export async function POST(req: Request) {
  try {
    const a = me();
    const { name, expiresAt } = await body<{ name?: string; expiresAt?: number }>(req);
    if (name !== a.name) return json({ error: `I only consent to ${a.name}` }, 400);
    const exp = BigInt(expiresAt ?? Math.floor(Date.now() / 1000) + 365 * 86400);
    const signature = await a.account.signTypedData({
      domain: { name: "ENS Name Owned Accounts", version: "1", chainId: SEPOLIA_ID },
      types: {
        Consent: [
          { name: "node", type: "bytes32" },
          { name: "accountChainId", type: "uint256" },
          { name: "account", type: "address" },
          { name: "expiresAt", type: "uint256" },
        ],
      },
      primaryType: "Consent",
      message: { node: node(a.name), accountChainId: BigInt(TACHI_ID), account: a.account.address, expiresAt: exp },
    });
    return json({ account: a.account.address, chainId: TACHI_ID, expiresAt: exp.toString(), signature });
  } catch (e) {
    return fail(e);
  }
}
