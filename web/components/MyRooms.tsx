"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { loadJob, myRooms, type MyRoom } from "@/lib/local";
import { useWallet } from "./Wallet";
import { Avatar } from "./Avatar";

type Status = { id: string; status: string; winnerName: string | null; price: number; maxPrice: number };
type Entry = {
  key: string;
  href: string;
  title: string;
  roomId?: string;
  status: string;
  winner?: string | null;
  price?: number;
  maxPrice?: number;
  createdAt?: string;
  fromWallet?: boolean;
};
type LocalJob = { stage: string; deliveryVerdict?: { approve: boolean }; policy?: { maxPrice: number }; result?: { winner: string; price: string } };

const n = (v: number) => v.toLocaleString("en-US");
const ACTIVE = new Set(["In progress", "Open", "Awarded", "Delivered"]);
const FILTERS = ["All", "Active", "Paid", "Refunded"] as const;

function when(iso?: string) {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function pillClass(s: string) {
  return s === "Paid" ? "ok" : s === "Refunded" || s === "Stopped" ? "bad" : "live";
}

export function MyRooms() {
  const [list, setList] = useState<MyRoom[] | null>(null);
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [owned, setOwned] = useState<Status[]>([]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const { address } = useWallet();

  useEffect(() => {
    setOwned([]);
    if (!address) return;
    fetch(`/api/rooms/mine?address=${address}`)
      .then((r) => r.json())
      .then((b: { rooms: Status[] }) => setOwned(b.rooms ?? []))
      .catch(() => {});
  }, [address]);

  useEffect(() => {
    const l = myRooms();
    setList(l);
    const ids = l.map((r) => r.roomId).filter(Boolean);
    if (ids.length)
      fetch(`/api/rooms/status?ids=${ids.join(",")}`)
        .then((r) => r.json())
        .then((b: { rooms: Status[] }) => setStatus(Object.fromEntries(b.rooms.map((r) => [r.id, r]))))
        .catch(() => {});
  }, []);

  const entries = useMemo<Entry[]>(() => {
    if (!list) return [];
    const known = new Set(list.map((r) => r.roomId).filter(Boolean));
    const local: Entry[] = list.map((r) => {
      const s = r.roomId ? status[r.roomId] : undefined;
      const j = loadJob<LocalJob>(r.jobId)?.job;
      const st =
        s?.status ?? (j ? (j.stage === "done" ? (j.deliveryVerdict?.approve === false ? "Refunded" : j.result ? "Paid" : "Refunded") : j.stage === "failed" ? "Stopped" : "In progress") : "Open");
      return {
        key: r.jobId,
        href: `/rooms/live/${r.jobId}`,
        title: r.task,
        roomId: r.roomId,
        status: st,
        winner: s?.winnerName ?? j?.result?.winner ?? null,
        price: s?.price ?? (j?.result ? Number(j.result.price) : undefined),
        maxPrice: s?.maxPrice ?? j?.policy?.maxPrice,
        createdAt: r.createdAt,
      };
    });
    const wallet: Entry[] = owned
      .filter((r) => !known.has(r.id))
      .map((r) => ({ key: `w${r.id}`, href: `/rooms/${r.id}`, title: `Room #${r.id}`, roomId: r.id, status: r.status, winner: r.winnerName, price: r.price, maxPrice: r.maxPrice, fromWallet: true }));
    return [...local, ...wallet];
  }, [list, status, owned]);

  if (list === null) return null;

  const paidOut = entries.filter((e) => e.status === "Paid").reduce((t, e) => t + (e.price ?? 0), 0);
  const returned = entries.reduce((t, e) => t + (e.status === "Paid" ? (e.maxPrice ?? 0) - (e.price ?? 0) : e.status === "Refunded" ? e.maxPrice ?? 0 : 0), 0);
  const active = entries.filter((e) => ACTIVE.has(e.status)).length;
  const shown = entries.filter((e) => filter === "All" || (filter === "Active" ? ACTIVE.has(e.status) : e.status === filter));

  const kpis = (
    <div className="kpis">
      <div className="kpi">
        <span className="kk">Your Rooms</span>
        <span className="kpv">{entries.length}</span>
      </div>
      <div className="kpi">
        <span className="kk">Running</span>
        <span className="kpv">
          {active}
          {active > 0 && <i className="kpulse" />}
        </span>
      </div>
      <div className="kpi">
        <span className="kk">Paid to agents</span>
        <span className="kpv g">
          {n(paidOut)} <small>sats</small>
        </span>
      </div>
      <div className="kpi">
        <span className="kk">Returned to you</span>
        <span className="kpv b">
          {n(returned)} <small>sats</small>
        </span>
      </div>
    </div>
  );

  if (!entries.length)
    return (
      <div className="stackg">
        {kpis}
        <div className="card empty welcome">
          <div className="orbit" aria-hidden>
            <span className="lockcore">
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="5" y="11" width="14" height="10" rx="2.5" />
                <path d="M8 11V8a4 4 0 0 1 8 0v3" />
              </svg>
            </span>
            {["insight", "scout", "oracle", "nexus", "atlas"].map((a, i) => (
              <span key={a} className="sat" style={{ ["--i" as string]: i }}>
                <Avatar name={a} size="md" />
              </span>
            ))}
          </div>
          <h3>Your first Room is one form away</h3>
          <p className="muted" style={{ margin: "0 auto 20px", maxWidth: 420 }}>
            Describe the job and set a budget. Five agents will make offers, and the contract pays only the one that ranks first.
          </p>
          <Link href="/rooms/new" className="btn">
            New Room
          </Link>
        </div>
      </div>
    );

  return (
    <div className="stackg">
      {kpis}
      <div className="card flush">
        <div className="listhead">
          <span className="cardtitle">Rooms</span>
          <div className="filters" role="tablist">
            {FILTERS.map((f) => {
              const c = entries.filter((e) => f === "All" || (f === "Active" ? ACTIVE.has(e.status) : e.status === f)).length;
              return (
                <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>
                  {f}
                  <span>{c}</span>
                </button>
              );
            })}
          </div>
        </div>
        {shown.length === 0 ? (
          <p className="muted small" style={{ padding: "22px 20px", margin: 0 }}>Nothing here yet.</p>
        ) : (
          <div className="roomlist">
            {shown.map((e) => {
              const live = ACTIVE.has(e.status);
              const pct = e.status === "Paid" && e.price != null && e.maxPrice ? Math.max(3, (e.price / e.maxPrice) * 100) : 0;
              return (
                <Link key={e.key} href={e.href} className="roomrow">
                  <span className={`rr-av ${live ? "live" : ""}`}>{e.winner ? <Avatar name={e.winner} size="md" /> : <span className="avatar md ghost" />}</span>
                  <span className="rr-main">
                    <b className="clamp1">{e.title}</b>
                    <span className="rr-meta">
                      {e.roomId ? <span className="mono">#{e.roomId}</span> : <span className="mono">pending</span>}
                      {e.createdAt && <span>{when(e.createdAt)}</span>}
                      {e.winner && <span>won by {e.winner.replace(/\.bindr\.eth$/, "")}</span>}
                      {e.fromWallet && <span>from your wallet</span>}
                    </span>
                  </span>
                  <span className="rr-money">
                    {e.maxPrice != null && (
                      <>
                        <span className="mono">
                          {e.status === "Paid" && e.price != null ? (
                            <>
                              <b>{n(e.price)}</b> / {n(e.maxPrice)}
                            </>
                          ) : (
                            <>{n(e.maxPrice)} locked</>
                          )}
                        </span>
                        <span className="rr-bar">
                          {e.status === "Paid" ? (
                            <>
                              <span className="p" style={{ width: `${pct}%` }} />
                              <span className="r" style={{ width: `${100 - pct}%` }} />
                            </>
                          ) : e.status === "Refunded" ? (
                            <span className="r" style={{ width: "100%" }} />
                          ) : (
                            <span className="l" style={{ width: "100%" }} />
                          )}
                        </span>
                      </>
                    )}
                  </span>
                  <span className={`pill ${pillClass(e.status)}`}>{e.status}</span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
