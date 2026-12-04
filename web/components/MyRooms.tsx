"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { loadJob, myRooms, type MyRoom } from "@/lib/local";
import { useWallet } from "./Wallet";
import { Avatar } from "./Avatar";


type Status = { id: string; status: string; winnerName: string | null; price: number; maxPrice: number };

export function MyRooms() {
  const [list, setList] = useState<MyRoom[] | null>(null);
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [owned, setOwned] = useState<Status[]>([]);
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

  if (list === null) return null;
  const known = new Set(list.map((r) => r.roomId).filter(Boolean));
  const fromWallet = owned.filter((r) => !known.has(r.id));
  if (!list.length && !fromWallet.length)
    return (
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
    );

  return (
    <div className="stackg">
      {fromWallet.map((r) => (
        <Link key={`w${r.id}`} href={`/rooms/${r.id}`} className="card roomcard">
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", alignItems: "flex-start" }}>
            <span className="row" style={{ flexWrap: "nowrap" }}>
              {r.winnerName ? <Avatar name={r.winnerName} /> : <span className="avatar ghost" />}
              <b className="plain">Room #{r.id}</b>
            </span>
            <span className={`pill ${r.status === "Paid" ? "ok" : r.status === "Refunded" ? "bad" : "live"}`}>{r.status}</span>
          </div>
          <div className="muted small" style={{ marginTop: 6 }}>
            Opened from your wallet{r.winnerName ? ` · ${r.winnerName}` : ""}
            {r.status === "Paid" ? ` · paid ${r.price.toLocaleString("en-US")} · ${(r.maxPrice - r.price).toLocaleString("en-US")} returned to you` : ""}
          </div>
        </Link>
      ))}
      {list.map((r) => {
        const s = r.roomId ? status[r.roomId] : undefined;
        const local = loadJob<{ stage: string; deliveryVerdict?: { approve: boolean } }>(r.jobId)?.job;
        const label = s?.status ?? (local ? (local.stage === "done" ? (local.deliveryVerdict?.approve === false ? "Refunded" : "Paid") : local.stage === "failed" ? "Stopped" : "In progress") : "Open");
        const href = `/rooms/live/${r.jobId}`;
        return (
          <Link key={r.jobId} href={href} className="card roomcard">
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", alignItems: "flex-start" }}>
              <span className="row" style={{ flexWrap: "nowrap", minWidth: 0 }}>
                {s?.winnerName ? <Avatar name={s.winnerName} /> : <span className="avatar ghost" />}
                <b className="plain clamp1">{r.task}</b>
              </span>
              <span className={`pill ${label === "Paid" ? "ok" : label === "Refunded" || label === "Stopped" ? "bad" : "live"}`}>{label}</span>
            </div>
            <div className="muted small" style={{ marginTop: 6 }}>
              {r.roomId ? `Room #${r.roomId} · ` : ""}
              {new Date(r.createdAt).toLocaleString()}
              {s?.winnerName ? ` · ${s.winnerName}` : ""}
              {s && s.status === "Paid" ? ` · paid ${s.price.toLocaleString("en-US")}` : ""}
            </div>
          </Link>
        );
      })}
    </div>
  );
}
