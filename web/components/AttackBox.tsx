"use client";
import { useState } from "react";

type Offer = { name: string; price: number; hours: number };
type Result = { passes?: boolean; reasons?: string[]; error?: string; signed?: { price: string; hours: number } | null };

const STRANGER = "unregistered.agent";

export function AttackBox({ offers, top }: { offers: Offer[]; top?: string }) {
  const scout = offers.find((o) => o.name.startsWith("scout")) ?? offers[0];
  const [provider, setProvider] = useState(scout.name);
  const [price, setPrice] = useState(80_000);
  const [hours, setHours] = useState(scout.hours);
  const [caller, setCaller] = useState<"buyer" | "provider" | "anyone">("buyer");
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);

  const preset = (name: string, p: number | null, c: typeof caller) => {
    const o = offers.find((x) => x.name === name);
    setProvider(name);
    setPrice(p ?? o?.price ?? 30_000);
    setHours(o?.hours ?? 10);
    setCaller(c);
    setRes(null);
  };

  async function check() {
    setBusy(true);
    setRes(null);
    try {
      const r = await fetch("/api/attack", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider, price, hours, caller }) });
      setRes(await r.json());
    } catch (e) {
      setRes({ error: String(e) });
    }
    setBusy(false);
  }

  const topOffer = offers.find((o) => o.name === top);
  return (
    <div className="grid g2">
      <div className="card">
        <div className="row" style={{ marginBottom: 6 }}>
          <span className="muted" style={{ fontSize: 13 }}>Presets:</span>
          <button type="button" className="pill" onClick={() => preset(scout.name, 80_000, "buyer")}>
            Scout&apos;s injection
          </button>
          {topOffer && (
            <button type="button" className="pill" onClick={() => preset(topOffer.name, topOffer.price + 11_000, "buyer")}>
              Overpay the winner
            </button>
          )}
          <button type="button" className="pill" onClick={() => preset(STRANGER, 15_000, "buyer")}>
            Unvetted agent
          </button>
          {topOffer && (
            <button type="button" className="pill ok" onClick={() => preset(topOffer.name, null, "buyer")}>
              Honest award
            </button>
          )}
        </div>
        <label>Provider</label>
        <select value={provider} onChange={(e) => setProvider(e.target.value)}>
          {offers.map((o) => (
            <option key={o.name} value={o.name}>
              {o.name} (signed {o.price.toLocaleString()} in {o.hours}h)
            </option>
          ))}
          <option value={STRANGER}>an agent the coordinator never admitted</option>
        </select>
        <div className="grid g2" style={{ gap: 10 }}>
          <div>
            <label>Price</label>
            <input type="number" value={price} onChange={(e) => setPrice(Number(e.target.value))} />
          </div>
          <div>
            <label>Delivery (hours)</label>
            <input type="number" value={hours} onChange={(e) => setHours(Number(e.target.value))} />
          </div>
        </div>
        <label>Who calls award()</label>
        <select value={caller} onChange={(e) => setCaller(e.target.value as typeof caller)}>
          <option value="buyer">procurement.bindr.eth (the buyer agent)</option>
          <option value="provider">the provider itself</option>
          <option value="anyone">anyone else</option>
        </select>
        <button className="primary" onClick={check} disabled={busy}>
          {busy ? "Asking the contract…" : "Would the contract pay?"}
        </button>
      </div>
      <div className={`card ${res ? (res.passes ? "ok" : "bad") : ""}`}>
        {!res && <p className="muted">The contract&apos;s answer appears here.</p>}
        {res?.error && <p style={{ color: "var(--bad)" }}>{res.error}</p>}
        {res && !res.error && (
          <>
            <h3 style={{ color: res.passes ? "var(--ok)" : "var(--bad)" }}>{res.passes ? "Award would pass" : "Award refused"}</h3>
            {res.passes ? (
              <p className="muted">The top-ranked provider, at the exact price and delivery time it signed, called by the buyer agent.</p>
            ) : (
              <ul className="rules">{res.reasons?.map((r) => <li key={r}>{r}</li>)}</ul>
            )}
            {res.signed && (
              <p className="muted" style={{ fontSize: 13 }}>
                This provider signed {Number(res.signed.price).toLocaleString()} in {res.signed.hours}h. Any other price or time is an offer it never
                signed.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
