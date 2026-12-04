"use client";

import { useEffect, useState } from "react";
import type { Proof, Watchtower } from "@/lib/proof";

const EXPLORER = "https://signet.tachibtcscan.com";
const cut = (h?: string | null) => (h ? `${h.slice(0, 8)}…${h.slice(-6)}` : "—");

function useJson<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    if (!url) return;
    let live = true;
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => live && setData(j))
      .catch(() => live && setErr(true));
    return () => {
      live = false;
    };
  }, [url]);
  return { data, err };
}

/** HAT proof for the Room's settlement transaction, and whether its epoch is anchored in Bitcoin yet. */
export function ProofCard({ txUrl, label = "Settlement" }: { txUrl?: string; label?: string }) {
  const hash = txUrl?.split("/tx/")[1];
  const { data: p, err } = useJson<Proof>(hash ? `/api/proof?tx=${hash}` : null);
  const [open, setOpen] = useState(false);
  if (!hash) return null;
  return (
    <div className="card proofcard">
      <div className="proofhead">
        <span className="cardtitle">Proof on Bitcoin</span>
        {p ? (
          <span className={`pill ${p.hat ? "ok" : ""}`}>{p.hat ? "HAT proof ✓" : "no HAT yet"}</span>
        ) : (
          <span className="pill">{err ? "unavailable" : "checking…"}</span>
        )}
      </div>
      <p className="small muted" style={{ margin: "6px 0 4px" }}>
        {label} transaction, timestamped by Tachi&apos;s Hash-Anchored Timestamp proof. Anyone can check it without trusting Bindr.
      </p>
      {p && (
        <>
          <div className="kv">
            <span className="k">Transaction</span>
            <a className="v" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">
              {cut(hash)} ↗
            </a>
          </div>
          <ol className="proofladder">
            <li className={p.state === "committed" ? "done" : ""}>
              <b>Committed on Tachi</b>
              <span>{p.state}</span>
            </li>
            <li className={p.epochStatus === "closed" ? "done" : ""}>
              <b>Sealed in epoch #{p.epoch.toLocaleString("en-US")}</b>
              <span>{p.epochStatus === "closed" ? "closed: can't be rewritten" : p.epochStatus ?? "open"}</span>
            </li>
            <li className={p.hat ? "done" : ""}>
              <b>HAT proof issued</b>
              <span>{p.hat ? cut(p.hat.proof) : "not yet"}</span>
            </li>
            <li className={p.bitcoinBlock ? "done" : "wait"}>
              <b>Anchored in Bitcoin</b>
              <span>{p.bitcoinBlock ? `block ${p.bitcoinBlock.toLocaleString("en-US")}` : "pending: Tachi Signet anchors epochs to Bitcoin in batches"}</span>
            </li>
          </ol>
          <button className="prooftoggle small" onClick={() => setOpen((o) => !o)}>
            {open ? "Hide proof" : "Show proof"}
          </button>
          {open && (
            <div className="proofraw mono small">
              <div>
                <span className="muted">hat.proof</span> {p.hat?.proof ?? "—"}
              </div>
              <div>
                <span className="muted">vtxo</span> {p.vtxo ?? "—"}
              </div>
              <div>
                <span className="muted">rip</span> {p.rip ? "present" : "not published for this tx"}
              </div>
              {p.l1Settlement && (
                <div>
                  <span className="muted">L1 settlement</span> {p.l1Settlement}
                </div>
              )}
              <a href={`/api/proof?tx=${hash}`} target="_blank" rel="noreferrer">
                raw JSON ↗
              </a>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Tachi's watchtower: is anyone spending the vault that funds Bindr's agents behind Tachi's back? */
export function WatchtowerCard() {
  const { data: w, err } = useJson<Watchtower>("/api/watchtower");
  const clear = w && w.vaultAlerts === 0;
  return (
    <div className="card proofcard">
      <div className="proofhead">
        <span className="cardtitle">Watchtower</span>
        <span className={`pill ${w ? (clear ? "ok" : "bad") : ""}`}>{w ? (clear ? "vault safe" : `${w.vaultAlerts} alert${w.vaultAlerts > 1 ? "s" : ""}`) : err ? "unavailable" : "checking…"}</span>
      </div>
      <p className="small muted" style={{ margin: "6px 0 4px" }}>
        Tachi watches Bitcoin for any spend of the Taurus vault that funds the agents&apos; gas.
      </p>
      {w && (
        <>
          <div className="kv">
            <span className="k">Mode</span>
            <span className="v">{w.mode}</span>
          </div>
          <div className="kv">
            <span className="k">Scanned to</span>
            <span className="v">Bitcoin block {w.lastScannedHeight.toLocaleString("en-US")}</span>
          </div>
          <div className="kv">
            <span className="k">Unexpected spends</span>
            <span className={`v ${clear ? "green" : "red"}`}>{w.vaultAlerts}</span>
          </div>
        </>
      )}
    </div>
  );
}
