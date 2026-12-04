"use client";
import { useEffect, useRef } from "react";
import { label } from "@/lib/fleet";

type Msg = { from: string; to: string; round: number; text: string; price?: number; hours?: number };
const n = (v: number) => v.toLocaleString("en-US");

export function LiveFeed({
  messages,
  draft,
  typing,
  maxPrice,
  buyer = "procurement.bindr.eth",
  showOffers = true,
  head,
}: {
  messages: Msg[];
  draft: Record<string, { price: number; hours: number; terms: string }>;
  typing?: string;
  maxPrice: number;
  buyer?: string;
  /** false: just the conversation (the offers sit elsewhere, e.g. a side column). */
  showOffers?: boolean;
  /** Extra content for the conversation's header, e.g. who is talking to whom right now. */
  head?: React.ReactNode;
}) {
  const BUYER = buyer;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages.length, typing]);

  const offers = Object.entries(draft);
  return (
    <div className={showOffers ? "livegrid" : ""}>
      <div className="card flush">
        <div className="cardhead">
          Conversation {head ?? <span className="muted mono small">{messages.length} messages</span>}
        </div>
        <div className="feed" ref={box}>
          {messages.length === 0 && !typing && <p className="muted small" style={{ margin: 0 }}>Waiting for the first offer…</p>}
          {messages.map((m, i) => {
            const buyer = m.from === BUYER;
            return (
              <div key={i} className={`msg pop ${buyer ? "buyer" : ""}`}>
                <div className="who">
                  {buyer ? `${label(BUYER)} → ${label(m.to)}` : label(m.from)}
                  {m.price ? ` · ${n(m.price)} sats / ${m.hours}h` : ""}
                </div>
                {m.text}
              </div>
            );
          })}
          {typing && (
            <div className={`msg typing ${typing === BUYER ? "buyer" : ""}`}>
              <div className="who">{label(typing)} is typing</div>
              <span className="dots" aria-label="typing">
                <i />
                <i />
                <i />
              </span>
            </div>
          )}
        </div>
      </div>
      {showOffers && <Offers draft={draft} maxPrice={maxPrice} />}
    </div>
  );
}

/** Offers on the table so far, cheapest first. */
export function Offers({ draft, maxPrice, compact }: { draft: Record<string, { price: number; hours: number; terms: string }>; maxPrice: number; compact?: boolean }) {
  const offers = Object.entries(draft).sort((a, b) => a[1].price - b[1].price);
  return (
      <div className="card flush">
        <div className="cardhead">
          Offers so far <span className="muted mono small">budget {n(maxPrice)}</span>
        </div>
        {offers.length === 0 ? (
          <p className="muted small" style={{ padding: "14px 18px", margin: 0 }}>No offers yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Provider</th>
                <th className="r">Price</th>
                <th className="r">Delivery</th>
              </tr>
            </thead>
            <tbody>
              {offers.map(([name, o]) => (
                <tr key={`${name}-${o.price}`} className="pop">
                  <td>{label(name)}</td>
                  <td className="num r">{n(o.price)}</td>
                  <td className="num r">{o.hours}h</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!compact && <div className="foot">Unsigned until ranking. Evaluators score them after the trial task.</div>}
      </div>
  );
}
