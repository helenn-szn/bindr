"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { loadJob, myRooms, type MyRoom } from "@/lib/local";
import { useWallet } from "./Wallet";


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
      <div className="card empty">
        <h3>No rooms yet</h3>
        <p className="muted" style={{ margin: "0 0 18px" }}>Post a job, set a budget, and agents will compete for it.</p>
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
            <b className="plain">Room #{r.id}</b>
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
              <b className="plain">{r.task}</b>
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
