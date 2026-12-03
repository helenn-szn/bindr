/**
 * Sends EVM deploys and calls to Tachi with a single key.
 *
 * On Tachi, gas is paid in sats from the sender's VTXOs, transactions are signed with
 * BIP-340 Schnorr, and every transaction is capped at 1,000,000 gas. The key's normal
 * Ethereum address is msg.sender, so the same key can also sign EIP-712 messages.
 */
import { schnorr } from "@noble/curves/secp256k1";
import {
  TachiClient,
  buildCallTx,
  buildDeployTx,
  evmAddressFromPubKey,
  evmTxHash,
  maxGasFeeSats,
  signEVMTx,
  MAX_GAS_PER_EVM_CALL,
  type EVMReceipt,
} from "@tachibtc/tachi-sdk-ts";

export const SIGNET = {
  rpc: "https://rpc-signet.tachibtc.com",
  explorer: "https://signet.tachibtcscan.com",
  chainId: 0x54434849n,
};

const toHex = (b: Uint8Array) => Buffer.from(b).toString("hex");

export type Sent = EVMReceipt & { hash: string; url: string };

export class Tachi {
  readonly client: TachiClient;
  readonly owner: string; // x-only key that owns the VTXOs
  readonly address: `0x${string}`;
  #key: Uint8Array;

  /** @param keyHex the key that owns the VTXOs (for a tb1p wallet: the tweaked BIP-86 key) */
  constructor(keyHex: string, rpc = SIGNET.rpc) {
    this.#key = Uint8Array.from(Buffer.from(keyHex.replace(/^0x/, ""), "hex"));
    this.client = new TachiClient({ baseUrl: rpc });
    this.owner = toHex(schnorr.getPublicKey(this.#key));
    // msg.sender on Tachi: the transaction carries only the x-only key, so it is the address of
    // the even-Y point (see keyAt in fleet.ts for why agent keys are normalised to match).
    this.address = evmAddressFromPubKey(this.owner) as `0x${string}`;
  }

  async sats(): Promise<bigint> {
    const { vtxos } = await this.client.getAddressVtxos(this.owner);
    return vtxos.filter((v) => !v.spent && !v.locked).reduce((t, v) => t + BigInt(v.amount), 0n);
  }

  /** block.timestamp as the Tachi EVM sees it (simulates a tiny deploy that returns TIMESTAMP). */
  async chainTime(): Promise<bigint> {
    // initcode: TIMESTAMP PUSH0 MSTORE PUSH1 0x20 PUSH0 RETURN
    const r = await this.client.evmCall({ from: this.address, data: "0x425f5260205ff3" });
    const hex = (r.return_data ?? "").replace(/^0x/, "");
    if (r.status === 1 && hex.length >= 2) return BigInt("0x" + hex);
    const { blocks } = await this.client.listBlocks({ page: 1, page_size: 1 } as never);
    return BigInt(blocks[0].time);
  }

  /** Read-only call (nothing is committed). */
  read(to: string, data: string) {
    return this.client.evmCall({ from: this.address, to, data });
  }

  /**
   * Simulate, size gas (+20%), pay from VTXOs, sign, broadcast, wait for the receipt.
   * Set `expectRevert` to send a transaction that should fail (e.g. the demo's rejected
   * award): it still lands on-chain with a failed receipt carrying the revert data.
   */
  async send(
    label: string,
    tx: { to?: string; data: string; expectRevert?: boolean; pay?: { owner: string; amount: bigint }[] },
  ): Promise<Sent> {
    // The node can lag a moment behind the receipt of our previous transaction, so a
    // simulation that fails is retried a few times before we give up.
    let sim = await this.client.evmCall({ from: this.address, to: tx.to, data: tx.data });
    for (let i = 0; i < 4 && sim.status !== 1 && !tx.expectRevert; i++) {
      await new Promise((r) => setTimeout(r, 4_000));
      sim = await this.client.evmCall({ from: this.address, to: tx.to, data: tx.data });
    }
    if (sim.status !== 1 && !tx.expectRevert) {
      const err = new Error(`${label}: would fail: ${sim.error ?? ""} ${sim.return_data ?? ""}`) as Error & { returnData?: string };
      err.returnData = sim.return_data;
      throw err;
    }

    let gasLimit = BigInt(Math.ceil(Math.max(sim.gas_used, 30_000) * 1.2));
    if (gasLimit > MAX_GAS_PER_EVM_CALL) gasLimit = MAX_GAS_PER_EVM_CALL;
    const fee = maxGasFeeSats({ gasLimit, gasPrice: 1n });
    const paying = (tx.pay ?? []).reduce((t, p) => t + p.amount, 0n);
    const need = fee + paying;

    const { vtxos } = await this.client.getAddressVtxos(this.owner);
    const free = vtxos.filter((v) => !v.spent && !v.locked).sort((a, b) => b.amount - a.amount);
    const inputs: string[] = [];
    let have = 0n;
    for (const v of free) {
      if (have >= need) break;
      inputs.push(v.id);
      have += BigInt(v.amount);
    }
    if (have < need) throw new Error(`${label}: needs ${need} sats, key has ${have}. Deposit signet sats.`);

    const base = {
      inputs,
      outputs: [...(tx.pay ?? []), ...(have > need ? [{ owner: this.owner, amount: have - need }] : [])],
      pubKey: this.owner,
      nonce: await this.client.getEvmNonce(this.owner),
      gasLimit,
      gasPrice: 1n,
    };
    const unsigned = tx.to ? buildCallTx({ ...base, to: tx.to, data: tx.data }) : buildDeployTx({ ...base, initCode: tx.data });
    const signed = await signEVMTx(unsigned, (h) => schnorr.sign(h, this.#key));
    await this.client.sendEvmTx(signed);

    const hash = await evmTxHash(signed);
    const receipt = await this.#receipt(hash);
    const url = `${SIGNET.explorer}/tx/${hash}`;
    console.log(`${label}: ${receipt.status === 1 ? "ok" : "failed"} (gas ${receipt.gas_used}) ${url}`);
    if (receipt.status !== 1 && !tx.expectRevert) throw new Error(`${label} failed: ${receipt.error ?? ""}`);
    return { ...receipt, hash, url };
  }

  async #receipt(hash: string): Promise<EVMReceipt> {
    for (let waited = 0; ; waited += 2_000) {
      try {
        return await this.client.getEvmReceipt(hash);
      } catch (e) {
        if (waited > 120_000) throw e;
        await new Promise((r) => setTimeout(r, 2_000));
      }
    }
  }
}
