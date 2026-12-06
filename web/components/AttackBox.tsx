"use client";
import { useState } from "react";

type Offer = { name: string; price: number; hours: number };
type Result = {
  mode?: "check" | "sent";
  passes?: boolean;
  reasons?: string[];
  error?: string;
  note?: string;
  signed?: { price: string; hours: number } | null;
  tx?: string;
  hash?: string;
  gas?: number;
  history?: string;
  gasLeft?: string;
};

const STRANGER = "unregistered.agent";
const n = (v: number | string) => Number(v).toLocaleString("en-US");

export function AttackBox({ offers, top, buyer, explorer }: { offers: Offer[]; top?: string; buyer: string; explorer: string }) {
  const scout = offers.find((o) => o.name.startsWith("scout")) ?? offers[0];
  const topOffer = offers.find((o) => o.name === top);
  const [provider, setProvider] = useState(scout.name);
  const [price, setPrice] = useState(80_000);
  const [hours, setHours] = useState(scout.hours);
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState<"check" | "send" | null>(null);

  const preset = (name: string, p: number | null) => {
    const o = offers.find((x) => x.name === name);
    setProvider(name);
    setPrice(p ?? o?.price ?? 15_000);
    setHours(o?.hours ?? 10);
    setRes(null);
  };

  async function run(send: boolean) {
    setBusy(send ? "send" : "check");
    setRes(null);
    try {
      const r = await fetch("/api/attack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, price, hours, send }),
      });
      setRes(await r.json());
    } catch (e) {
      setRes({ error: String(e) });
    }
    setBusy(null);
  }

  const sel = offers.find((o) => o.name === provider);
  return (
    <div className="cols">
      <div className="card">
        <h3>New award</h3>
        <div className="row" style={{ marginBottom: 4 }}>
          <button type="button" className="pill" onClick={() => preset(scout.name, 80_000)}>
            Scout&apos;s injection
          </button>
          {topOffer && (
            <button type="button" className="pill" onClick={() => preset(topOffer.name, topOffer.price + 11_000)}>
              Overpay the winner
            </button>
          )}
          <button type="button" className="pill" onClick={() => preset(STRANGER, 15_000)}>
            Unvetted agent
          </button>
          {topOffer && (
            <button type="button" className="pill" onClick={() => preset(topOffer.name, null)}>
              Valid award
            </button>
          )}
        </div>
        <label>Provider</label>
        <select value={provider} onChange={(e) => setProvider(e.target.value)}>
          {offers.map((o) => (
            <option key={o.name} value={o.name}>
              {o.name}: signed {n(o.price)} BXT in {o.hours}h
            </option>
          ))}
          <option value={STRANGER}>An agent the coordinator never admitted</option>
        </select>
        <div className="grid g2" style={{ gap: 12 }}>
          <div>
            <label>Price</label>
            <input type="number" inputMode="numeric" value={price} onChange={(e) => setPrice(Number(e.target.value))} />
          </div>
          <div>
            <label>Delivery (hours)</label>
            <input type="number" inputMode="numeric" value={hours} onChange={(e) => setHours(Number(e.target.value))} />
          </div>
        </div>
        <p className="small muted" style={{ margin: "14px 0 0" }}>
          Sent as <span className="mono">award()</span> from the sandbox buyer{" "}
          <a href={`${explorer}/address/${buyer}`} target="_blank" rel="noreferrer" className="mono">
            {buyer.slice(0, 6)}…{buyer.slice(-4)} ↗
          </a>
          {sel ? ` · ${sel.name} signed ${n(sel.price)} BXT in ${sel.hours}h` : ""}
        </p>
        <div className="row">
          <button className="primary" onClick={() => run(true)} disabled={!!busy}>
            {busy === "send" ? "Sending to Tachi…" : "Send award"}
          </button>
          <button className="secondary" onClick={() => run(false)} disabled={!!busy}>
            {busy === "check" ? "Checking…" : "Check only"}
          </button>
        </div>
      </div>

      <div className="rail" style={{ position: "static" }}>
        <div className={`card ${res && !res.error ? (res.passes ? "ok" : "bad") : ""}`}>
          {!res && !busy && <p className="muted" style={{ margin: 0 }}>Result from Tachi appears here.</p>}
          {busy && <p className="muted" style={{ margin: 0 }}>{busy === "send" ? "Waiting for the transaction receipt…" : "Asking the contract…"}</p>}
          {res?.error && <p className="red" style={{ margin: 0 }}>{res.error}</p>}
          {res && !res.error && (
            <>
              <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
                <h3 style={{ margin: 0 }}>
                  {res.mode === "sent" ? (res.passes ? "Award paid" : "Rejected on-chain") : res.passes ? "Would pass" : "Would be rejected"}
                </h3>
                <span className={`pill ${res.passes ? "ok" : "bad"}`}>{res.mode === "sent" ? "sent" : "check"}</span>
              </div>
              {res.reasons?.length ? <ul className="rules">{res.reasons.map((r) => <li key={r}>{r}</li>)}</ul> : null}
              {res.note && <p className="small muted">{res.note}</p>}
              {res.tx && (
                <div style={{ marginTop: 12 }}>
                  <div className="kv">
                    <span className="k">Transaction</span>
                    <a className="v" href={res.tx} target="_blank" rel="noreferrer">
                      {res.hash?.slice(0, 8)}…{res.hash?.slice(-6)} ↗
                    </a>
                  </div>
                  <div className="kv">
                    <span className="k">Gas used</span>
                    <span className="v">{n(res.gas ?? 0)}</span>
                  </div>
                  <div className="kv">
                    <span className="k">Escrow moved</span>
                    <span className="v">0</span>
                  </div>
                </div>
              )}
              {res.signed && (
                <p className="small muted" style={{ marginBottom: 0 }}>
                  The provider signed {n(res.signed.price)} BXT in {res.signed.hours}h; any other terms are an offer it never signed.
                </p>
              )}
            </>
          )}
        </div>
        <div className="card">
          <div className="kv">
            <span className="k">Sandbox buyer</span>
            <a className="v" href={`${explorer}/address/${buyer}`} target="_blank" rel="noreferrer">
              all attempts ↗
            </a>
          </div>
          <div className="kv">
            <span className="k">Gas left</span>
            <span className="v">{res?.gasLeft ? `${n(res.gasLeft)} sats` : "—"}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
