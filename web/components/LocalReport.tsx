"use client";
import { useEffect, useState } from "react";
import { loadJob, myRooms } from "@/lib/local";
import { Report } from "./Report";

/**
 * A Room seen from the chain: the report itself isn't stored on Tachi, only its hash. If this browser opened the
 * Room, it still holds the report, so show it (and check it against the on-chain hash).
 */
export function LocalReport({ roomId, onChainHash, winner, task }: { roomId: string; onChainHash: string | null; winner?: string | null; task?: string | null }) {
  const [report, setReport] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const mine = myRooms().find((r) => r.roomId === roomId);
    const job = mine ? loadJob<{ report?: string }>(mine.jobId)?.job : null;
    setReport(job?.report ?? null);
  }, [roomId]);
  if (report === undefined) return null;
  if (report) return <Report report={report} roomId={roomId} winner={winner} task={task} onChainHash={onChainHash} />;
  if (!onChainHash) return null;
  return (
    <div className="card">
      <span className="cardtitle">Delivery</span>
      <p className="small muted" style={{ margin: "8px 0 10px" }}>
        The report went to whoever opened this Room. Tachi stores only its fingerprint, so anyone holding the report can prove it&apos;s the one
        that was delivered.
      </p>
      <div className="kv">
        <span className="k">Report hash on Tachi</span>
        <span className="v reporthash">{onChainHash}</span>
      </div>
    </div>
  );
}
