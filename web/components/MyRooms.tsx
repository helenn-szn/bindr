"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { loadJob, myRooms, type MyRoom } from "@/lib/local";


type Status = { id: string; status: string; winnerName: string | null; price: number; maxPrice: number };

export function MyRooms() {
  const [list, setList] = useState<MyRoom[] | null>(null);
  const [status, setStatus] = useState<Record<string, Status>>({});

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
  if (!list.length)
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
