import "server-only";
import { schnorr } from "@noble/curves/secp256k1";
import {
  TachiClient,
  buildCallTx,
  evmAddressFromPubKey,
  evmTxHash,
  maxGasFeeSats,
  signEVMTx,
  MAX_GAS_PER_EVM_CALL,
  type EVMReceipt,
} from "@tachibtc/tachi-sdk-ts";
import { TACHI_RPC, EXPLORER } from "./chain";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

/** Server-side Tachi sender for the sandbox buyer key (SANDBOX_BUYER_KEY). Never sent to the browser. */
export function sandboxSender() {
  const raw = process.env.SANDBOX_BUYER_KEY?.trim().replace(/^SANDBOX_BUYER_KEY\s*=\s*/, "").replace(/^['"]|['"]$/g, "");
  if (!raw) return null;
  const key = Uint8Array.from(Buffer.from(raw.replace(/^0x/, ""), "hex"));
  const client = new TachiClient({ baseUrl: TACHI_RPC });
  const owner = hex(schnorr.getPublicKey(key));
  const address = evmAddressFromPubKey(owner) as `0x${string}`;

  async function sats() {
    const { vtxos } = await client.getAddressVtxos(owner);
    return vtxos.filter((v) => !v.spent && !v.locked).reduce((t, v) => t + BigInt(v.amount), 0n);
  }

  /** Sends a call that is expected to revert; returns the on-chain receipt. */
  async function sendExpectingRevert(to: string, data: string): Promise<EVMReceipt & { hash: string; url: string }> {
    const sim = await client.evmCall({ from: address, to, data });
    let gasLimit = BigInt(Math.ceil(Math.max(sim.gas_used, 30_000) * 1.2));
    if (gasLimit > MAX_GAS_PER_EVM_CALL) gasLimit = MAX_GAS_PER_EVM_CALL;
    const fee = maxGasFeeSats({ gasLimit, gasPrice: 1n });
    const { vtxos } = await client.getAddressVtxos(owner);
    const free = vtxos.filter((v) => !v.spent && !v.locked).sort((a, b) => b.amount - a.amount);
    const inputs: string[] = [];
    let have = 0n;
    for (const v of free) {
      if (have >= fee) break;
      inputs.push(v.id);
      have += BigInt(v.amount);
    }
    if (have < fee) throw new Error("The sandbox buyer is out of gas. Top it up with npm run room:sandbox.");
    const tx = buildCallTx({
      inputs,
      outputs: have > fee ? [{ owner, amount: have - fee }] : [],
      pubKey: owner,
      nonce: await client.getEvmNonce(owner),
      gasLimit,
      gasPrice: 1n,
      to,
      data,
    });
    const signed = await signEVMTx(tx, (h) => schnorr.sign(h, key));
    await client.sendEvmTx(signed);
    const hash = await evmTxHash(signed);
    for (let waited = 0; ; waited += 1500) {
      try {
        const r = await client.getEvmReceipt(hash);
        return { ...r, hash, url: `${EXPLORER}/tx/${hash}` };
      } catch (e) {
        if (waited > 45_000) throw e;
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }

  return { address, sats, sendExpectingRevert };
}
