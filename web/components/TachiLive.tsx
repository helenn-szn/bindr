"use client";
import { useEffect, useState } from "react";
import { TachiClient } from "@tachibtc/tachi-sdk-ts";

const RPC = "https://rpc-signet.tachibtc.com";
const EXPLORER = "https://signet.tachibtcscan.com";

type Ev = { event: string; [k: string]: unknown };
const pick = (o: unknown, keys: string[]): unknown => {
  if (!o || typeof o !== "object") return undefined;
  for (const k of keys) if ((o as Record<string, unknown>)[k] != null) return (o as Record<string, unknown>)[k];
  return undefined;
};

/**
 * Tachi, live: subscribes to the chain's WebSocket (client.watch) for new blocks, and optionally for
 * transactions crediting given keys (e.g. a seller paid over x402). Hides itself if the socket can't connect.
 */
export function TachiLive({ watch = [], title = "Tachi, live" }: { watch?: { label: string; key: string }[]; title?: string }) {
  const [status, setStatus] = useState<"connecting" | "live" | "off">("connecting");
  const [block, setBlock] = useState<{ height?: number; txs?: number; at: number } | null>(null);
  const [credits, setCredits] = useState<{ who: string; tx?: string; amount?: number; at: number }[]>([]);
  const keys = watch.map((w) => w.key).join(",");

  useEffect(() => {
    const ac = new AbortController();
    const client = new TachiClient({ baseUrl: RPC });
    let alive = true;
    const run = async (filters: Parameters<TachiClient["watch"]>[0], on: (e: Ev) => void) => {
      try {
        for await (const ev of client.watch(filters, { signal: ac.signal })) {
          if (!alive) break;
          setStatus("live");
          on(ev as Ev);
        }
      } catch {
        if (alive && !ac.signal.aborted) setStatus((s) => (s === "live" ? s : "off"));
      }
    };
    run({ blocks: true }, (ev) => {
      if (ev.event !== "block") return;
      const b = (ev.block ?? ev) as Record<string, unknown>;
      const txs = pick(b, ["tx_count", "txCount", "num_txs"]) ?? (Array.isArray(b.txs) ? b.txs.length : undefined);
      setBlock({ height: Number(pick(b, ["height", "number"]) ?? NaN) || undefined, txs: txs == null ? undefined : Number(txs), at: Date.now() });
    });
    for (const w of watch)
      run({ address: w.key }, (ev) => {
        if (ev.event !== "tx" || pick(ev, ["state"]) === "pending") return;
        const tx = String(pick(ev, ["tx_hash", "txHash", "hash", "txid"]) ?? pick(ev.tx, ["txHash", "hash", "txid"]) ?? "");
        const amount = Number(pick(ev, ["amount"]) ?? NaN);
        setCredits((c) => [{ who: w.label, tx: tx || undefined, amount: Number.isFinite(amount) ? amount : undefined, at: Date.now() }, ...c].slice(0, 4));
      });
    const t = setTimeout(() => alive && setStatus((s) => (s === "connecting" ? "off" : s)), 15_000);
    return () => {
      alive = false;
      clearTimeout(t);
      ac.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);

  if (status === "off") return null;
  return (
    <div className="card tachilive">
      <div className="tl-head">
        <span className="cardtitle">{title}</span>
        <span className={`tl-state ${status}`}>
          <i /> {status === "live" ? "WebSocket" : "connecting…"}
        </span>
      </div>
      {block ? (
        <div key={block.at} className="tl-block pop">
          <span className="mono">block {block.height ? `#${block.height.toLocaleString("en-US")}` : "committed"}</span>
          <span className="muted small">{block.txs != null ? `${block.txs} tx${block.txs === 1 ? "" : "s"}` : "just now"}</span>
        </div>
      ) : (
        <p className="muted small" style={{ margin: "8px 0 0" }}>Waiting for the next block…</p>
      )}
      {credits.map((c) => (
        <div key={c.at} className="tl-credit pop small">
          <span>
            <b>{c.who}</b> received{c.amount ? ` ${c.amount.toLocaleString("en-US")} sats` : " sats"}
          </span>
          {c.tx && (
            <a className="mono" href={`${EXPLORER}/tx/${c.tx}`} target="_blank" rel="noreferrer">
              tx ↗
            </a>
          )}
        </div>
      ))}
      <p className="tl-note small muted">Pushed by Tachi&apos;s <span className="mono">client.watch()</span>, not polled.</p>
    </div>
  );
}
