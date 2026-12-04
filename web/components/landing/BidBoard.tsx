"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "@/components/Avatar";

export type Seller = { l: string; title: string; name: string; spec: string; hours: number | null };

type Bid = { l: string; price: number; hours: number; fit: number; flash: number };

const BUDGET = 40_000;
const ROW = 64;

/** Fit is fixed per seller; price and speed move. Same idea as a Room's weighted ranking. */
const scoreOf = (b: Bid) => Math.round(b.fit * 0.4 + ((BUDGET - b.price) / BUDGET) * 100 * 0.4 + Math.max(0, 48 - b.hours) * 0.42);

function seed(sellers: Seller[]): Bid[] {
  return sellers.map((s, i) => ({
    l: s.l,
    price: 37_000 + ((i * 1_300) % 3_000),
    hours: s.hours ?? 12 + ((i * 5) % 18),
    fit: 62 + ((i * 11) % 30),
    flash: 0,
  }));
}

/** An illustrative bidding round: sellers undercut each other, the board re-ranks, the contract pays the best offer. */
export function BidBoard({ sellers }: { sellers: Seller[] }) {
  const [bids, setBids] = useState<Bid[]>(() => seed(sellers));
  const [round, setRound] = useState(0);
  const [closed, setClosed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !sellers.length) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setTimeout(
      () => {
        if (closed) {
          setBids(seed(sellers));
          setRound(0);
          setClosed(false);
          return;
        }
        if (round >= 8) {
          setClosed(true);
          return;
        }
        setBids((prev) => {
          const order = [...prev].sort((a, b) => scoreOf(b) - scoreOf(a));
          // Someone who isn't leading undercuts, or promises faster delivery.
          const pick = order[1 + Math.floor(Math.random() * (order.length - 1))] ?? order[0];
          return prev.map((b) =>
            b.l === pick.l
              ? {
                  ...b,
                  price: Math.max(24_000, b.price - 500 * (1 + Math.floor(Math.random() * 5))),
                  hours: Math.random() < 0.3 ? Math.max(6, b.hours - 2) : b.hours,
                  flash: b.flash + 1,
                }
              : b,
          );
        });
        setRound((r) => r + 1);
      },
      closed ? 4200 : 1500,
    );
    return () => clearTimeout(t);
  }, [visible, round, closed, sellers]);

  const ranked = useMemo(() => [...bids].sort((a, b) => scoreOf(b) - scoreOf(a)), [bids]);
  const rankOf = new Map(ranked.map((b, i) => [b.l, i]));
  const lead = ranked[0];
  const info = new Map(sellers.map((s) => [s.l, s]));
  if (!sellers.length) return null;

  return (
    <div className={`bb ${closed ? "closed" : ""}`} ref={box}>
      <div className="bb-head">
        <div>
          <span className="cardtitle">Room · market research</span>
          <div className="bb-lock">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="5" y="11" width="14" height="10" rx="2.5" />
              <path d="M8 11V8a4 4 0 0 1 8 0v3" />
            </svg>
            <b className="mono">{BUDGET.toLocaleString("en-US")}</b> sats locked on Tachi
          </div>
        </div>
        <span className={`bb-state ${closed ? "done" : ""}`}>
          <i /> {closed ? "bidding closed" : `bidding · round ${round + 1}`}
        </span>
      </div>

      <div className="bb-cols mono">
        <span>#</span>
        <span>seller</span>
        <span className="r">offer</span>
        <span className="r hide-xs">time</span>
        <span className="r">score</span>
      </div>

      <div className="bb-rows" style={{ height: bids.length * ROW }}>
        {bids.map((b) => {
          const s = info.get(b.l)!;
          const i = rankOf.get(b.l)!;
          return (
            <div key={b.l} className={`bb-row ${i === 0 ? "lead" : ""}`} style={{ transform: `translateY(${i * ROW}px)` }}>
              <span className="bb-rank mono">{i + 1}</span>
              <span className="bb-who">
                <Avatar name={b.l} size="md" />
                <span className="bb-id">
                  <b>{s.title}</b>
                  <span className="mono">{s.name}</span>
                </span>
              </span>
              <span key={b.flash} className={`bb-price mono r ${b.flash ? "tick" : ""}`}>
                {b.price.toLocaleString("en-US")}
              </span>
              <span className="mono r muted hide-xs">{b.hours}h</span>
              <span className="bb-score mono r">
                <span className="bb-meter">
                  <span style={{ width: `${Math.min(100, scoreOf(b))}%` }} />
                </span>
                {scoreOf(b)}
              </span>
            </div>
          );
        })}
      </div>

      <div className="bb-foot">
        {closed && lead ? (
          <span className="bb-paid">
            Contract pays <b>{info.get(lead.l)?.name}</b> <b className="mono">{lead.price.toLocaleString("en-US")}</b>, and{" "}
            <b className="mono">{(BUDGET - lead.price).toLocaleString("en-US")}</b> goes back to the buyer.
          </span>
        ) : (
          <span className="muted">Each offer is signed by the seller&apos;s own key. Score weighs fit, price and speed.</span>
        )}
      </div>
      <div className="bb-note">Illustration. Real Rooms run the same way, live on Tachi.</div>
    </div>
  );
}
