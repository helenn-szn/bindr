import { TachiClient } from "@tachibtc/tachi-sdk-ts";
import { TACHI_RPC } from "./chain";

const tachi = new TachiClient({ baseUrl: TACHI_RPC, timeoutMs: 12_000 });

/** Bindr's Taurus vault on Bitcoin signet: the deposit that funds every agent's gas. */
export const BINDR_VAULT = "tb1pej2tkz6hum2khh893n42tc5v7n6mghq4lzk4p5uasgayq330ctest8fg2h";

export type Proof = {
  tx: string;
  type: string;
  state: string;
  time: number;
  epoch: number;
  /** The VTXO the transaction spent; the HAT proof is scoped to it. */
  vtxo: string | null;
  hat: { proof: string; btcHeight: number; btcTime: number } | null;
  rip: boolean;
  epochStatus: string | null;
  epochHats: number | null;
  /** Null until Tachi anchors the epoch in a Bitcoin block. */
  bitcoinBlock: number | null;
  l1Settlement: string | null;
};

/** HAT proof (+ RIP when the daemon has one) for a Tachi transaction, and its epoch's Bitcoin anchor. */
export async function proofFor(hash: string): Promise<Proof> {
  const tx = await tachi.getTransaction(hash);
  const vtxo = tx.vin?.find((v) => v.vtxo_id)?.vtxo_id ?? null;
  const [withHat, withRip, epoch] = await Promise.all([
    vtxo ? tachi.getTransaction(hash, { hat: true, vtxoId: vtxo }).catch(() => null) : null,
    tachi.getTransaction(hash, { rip: true }).catch(() => null),
    tx.epoch ? tachi.getEpoch({ id: tx.epoch }).catch(() => null) : null,
  ]);
  const h = withHat?.hat;
  const anchor = h?.btc_height || epoch?.bitcoin_block_height || null;
  return {
    tx: tx.txHash ?? hash,
    type: tx.type,
    state: tx.state,
    time: tx.time,
    epoch: tx.epoch,
    vtxo,
    hat: h?.proof ? { proof: h.proof, btcHeight: h.btc_height, btcTime: h.btc_timestamp } : null,
    rip: withRip?.rip != null,
    epochStatus: epoch?.status ?? null,
    epochHats: epoch?.hat_count ?? null,
    bitcoinBlock: anchor,
    l1Settlement: epoch?.l1_settlement_txid || null,
  };
}

export type Watchtower = {
  mode: string;
  lastScannedHeight: number;
  receipts: number;
  /** Receipts that mention Bindr's vault: unexpected L1 spends of its funding. */
  vaultAlerts: number;
};

export async function watchtower(): Promise<Watchtower> {
  const [s, r] = await Promise.all([tachi.getWatchtowerStatus(), tachi.getWatchtowerReceipts().catch(() => ({}) as Record<string, unknown>)]);
  const list = Array.isArray((r as { receipts?: unknown[] }).receipts) ? ((r as { receipts: unknown[] }).receipts) : [];
  return {
    mode: s.mode,
    lastScannedHeight: s.last_scanned_height,
    receipts: s.receipt_count,
    vaultAlerts: list.filter((x) => JSON.stringify(x).includes(BINDR_VAULT)).length,
  };
}
