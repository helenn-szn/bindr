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
import {
  buildTachiTxPaymentRequest,
  buildTachiTxPaymentRequestPay,
  broadcastTachiTx,
  encodeTachiTx,
  getAccountNonce,
  getFeeEstimate,
  signTachiTx,
  tachiTxHash,
  waitForTachiTxCommit,
} from "@tachibtc/taurus-vault-core";
import { secp256k1 } from "@noble/curves/secp256k1";
import { TACHI_RPC, EXPLORER } from "../chain";

export type Ledger = { hash: string; url: string; txHex: string };

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
export type Sent = EVMReceipt & { hash: string; url: string };

/** A broadcast that lost a race: same nonce, or coins another transaction just spent. Worth rebuilding. */
const conflict = (e: unknown) => /nonce|spent|locked|conflict|double|already|mempool|in use|vtxo/i.test(String((e as Error)?.message ?? e));
const jitter = (n: number) => new Promise((r) => setTimeout(r, 1200 * n + Math.random() * 1500));

/** One Tachi key: reads, chain clock, and signed calls paid in sats from its VTXOs. */
export class TachiKey {
  readonly client = new TachiClient({ baseUrl: TACHI_RPC });
  readonly owner: string;
  readonly address: `0x${string}`;
  #key: Uint8Array;

  constructor(keyHex: string) {
    this.#key = Uint8Array.from(Buffer.from(keyHex.replace(/^0x/, ""), "hex"));
    this.owner = hex(schnorr.getPublicKey(this.#key));
    this.address = evmAddressFromPubKey(this.owner) as `0x${string}`;
  }

  /** Signer in the shape taurus-vault-core expects (BIP-340 for Tachi ledger txs). */
  private signer() {
    const k = this.#key;
    return {
      publicKey: Buffer.from(secp256k1.getPublicKey(k, true)),
      sign: (h: Uint8Array) => Buffer.from(secp256k1.sign(h, k).toCompactRawBytes()),
      signSchnorr: (h: Uint8Array) => Buffer.from(schnorr.sign(h, k)),
    };
  }

  /** Free VTXOs covering `need` sats, largest first. */
  private async inputs(need: bigint) {
    const { vtxos } = await this.client.getAddressVtxos(this.owner);
    const free = vtxos.filter((v) => !v.spent && !v.locked).sort((a, b) => b.amount - a.amount);
    const out: { vtxoId: Buffer; valueSats: bigint }[] = [];
    let have = 0n;
    for (const v of free) {
      if (have >= need) break;
      out.push({
        vtxoId: Buffer.from(v.id, "hex"),
        valueSats: BigInt(v.amount),
      });
      have += BigInt(v.amount);
    }
    if (have < need) throw new Error(`${this.address} has ${have} sats, needs ${need}`);
    return out;
  }

  private async ledgerSend(
    build: (a: { senderXOnly: Buffer; inputs: { vtxoId: Buffer; valueSats: bigint }[]; feeSats: bigint; nonce: bigint }) => Parameters<typeof signTachiTx>[0],
    amount: bigint,
  ): Promise<Ledger> {
    const est = await getFeeEstimate({ baseUrl: TACHI_RPC });
    const feeSats = BigInt(Math.max(est.recommendedFeeSats, est.minFeeSats, 1));
    const senderXOnly = Buffer.from(this.owner, "hex");
    // Two Rooms can spend from the same key at once: if our nonce or coins were just taken, rebuild and resend.
    let tx: Awaited<ReturnType<typeof signTachiTx>> | undefined;
    for (let attempt = 1; ; attempt++) {
      const nonce = await getAccountNonce(senderXOnly, { baseUrl: TACHI_RPC });
      tx = await signTachiTx(
        build({
          senderXOnly,
          inputs: await this.inputs(amount + feeSats),
          feeSats,
          nonce,
        }),
        this.signer(),
      );
      try {
        await broadcastTachiTx(tx, {
          url: `${TACHI_RPC}/tachi_txBroadcastSync`,
        });
        break;
      } catch (e) {
        if (attempt >= 4 || !conflict(e)) throw e;
        await jitter(attempt);
      }
    }
    const hash = Buffer.from(tachiTxHash(tx)).toString("hex");
    const st = await waitForTachiTxCommit(hash, {
      baseUrl: TACHI_RPC,
      overallTimeoutMs: 90_000,
    });
    if (st.code !== 0) throw new Error(`Tachi rejected the transaction: ${st.log}`);
    return {
      hash,
      url: `${EXPLORER}/tx/${hash}`,
      txHex: Buffer.from(encodeTachiTx(tx)).toString("hex"),
    };
  }

  /** Opens an on-chain payment request to this key (x402: the seller's side). Its ID is the tx hash. */
  requestPayment(amountSats: bigint, memo: string) {
    return this.ledgerSend(
      (a) =>
        buildTachiTxPaymentRequest({
          ...a,
          amountSats,
          expiryHeight: 0n,
          memo: memo.slice(0, 200),
        }),
      0n,
    );
  }

  /** Pays an open payment request in sats (x402: the buyer's side). */
  payRequest(requestId: string, payeeXOnly: string, amountSats: bigint) {
    return this.ledgerSend(
      (a) =>
        buildTachiTxPaymentRequestPay({
          ...a,
          to: Buffer.from(payeeXOnly, "hex"),
          amountSats,
          requestId: Buffer.from(requestId, "hex"),
        }),
      amountSats,
    );
  }

  async sats() {
    const { vtxos } = await this.client.getAddressVtxos(this.owner);
    return vtxos.filter((v) => !v.spent && !v.locked).reduce((t, v) => t + BigInt(v.amount), 0n);
  }

  async chainTime(): Promise<bigint> {
    const r = await this.client.evmCall({
      from: this.address,
      data: "0x425f5260205ff3",
    });
    const h = (r.return_data ?? "").replace(/^0x/, "");
    if (r.status === 1 && h.length >= 2) return BigInt("0x" + h);
    return BigInt(Math.floor(Date.now() / 1000));
  }

  async send(
    to: string,
    data: string,
    opts: {
      expectRevert?: boolean;
      pay?: { owner: string; amount: bigint }[];
    } = {},
  ): Promise<Sent> {
    let sim = await this.client.evmCall({ from: this.address, to, data });
    for (let i = 0; i < 3 && sim.status !== 1 && !opts.expectRevert; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      sim = await this.client.evmCall({ from: this.address, to, data });
    }
    if (sim.status !== 1 && !opts.expectRevert) {
      const e = new Error(`would fail: ${sim.error ?? ""} ${sim.return_data ?? ""}`) as Error & { returnData?: string };
      e.returnData = sim.return_data;
      throw e;
    }
    let gasLimit = BigInt(Math.ceil(Math.max(sim.gas_used, 30_000) * 1.2));
    if (gasLimit > MAX_GAS_PER_EVM_CALL) gasLimit = MAX_GAS_PER_EVM_CALL;
    const fee = maxGasFeeSats({ gasLimit, gasPrice: 1n });
    // Optional VTXO payments riding along with the call (how the treasury hands gas to a new agent).
    const paying = (opts.pay ?? []).reduce((t, p) => t + p.amount, 0n);
    const need = fee + paying;
    // Two Rooms can spend from the same key at once (the treasury does): on a nonce or coin clash, rebuild and resend.
    let signed!: Awaited<ReturnType<typeof signEVMTx>>;
    for (let attempt = 1; ; attempt++) {
      const { vtxos } = await this.client.getAddressVtxos(this.owner);
      const free = vtxos.filter((v) => !v.spent && !v.locked).sort((a, b) => b.amount - a.amount);
      const inputs: string[] = [];
      let have = 0n;
      for (const v of free) {
        if (have >= need) break;
        inputs.push(v.id);
        have += BigInt(v.amount);
      }
      if (have < need) throw new Error(`${this.address} is out of Tachi gas`);
      const tx = buildCallTx({
        inputs,
        outputs: [...(opts.pay ?? []), ...(have > need ? [{ owner: this.owner, amount: have - need }] : [])],
        pubKey: this.owner,
        nonce: await this.client.getEvmNonce(this.owner),
        gasLimit,
        gasPrice: 1n,
        to,
        data,
      });
      signed = await signEVMTx(tx, (h) => schnorr.sign(h, this.#key));
      try {
        await this.client.sendEvmTx(signed);
        break;
      } catch (e) {
        if (attempt >= 4 || !conflict(e)) throw e;
        await jitter(attempt);
      }
    }
    const hash = await evmTxHash(signed);
    for (let waited = 0; ; waited += 1500) {
      try {
        const r = await this.client.getEvmReceipt(hash);
        const out = { ...r, hash, url: `${EXPLORER}/tx/${hash}` };
        if (r.status !== 1 && !opts.expectRevert) throw Object.assign(new Error(`transaction failed: ${r.error ?? ""}`), { receipt: out });
        return out;
      } catch (e) {
        if ((e as { receipt?: unknown }).receipt) throw e;
        if (waited > 45_000) throw e;
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }
}
