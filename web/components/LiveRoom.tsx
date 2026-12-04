"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { loadJob, saveJob, saveMyRoom } from "@/lib/local";
import { MoneyLine } from "./Progress";
import { RoomView } from "./RoomView";
import { NegotiationScene } from "./NegotiationScene";
import { LiveFeed } from "./LiveFeed";
import type { Run } from "@/lib/data";

type Job = Run & {
  id: string;
  stage: string;
  cursor: number;
  turn?: number;
  error?: string;
  draft?: Record<string, { price: number; hours: number; terms: string }>;
  staff?: { buyer: string };
  providers: { name: string }[];
  attempts: number;
};

function headline(j: Job) {
  const n = j.providers?.length ?? 0;
  switch (j.stage) {
    case "open":
      return "Locking your budget in escrow on Tachi…";
    case "admit":
      return n ? `Verifying providers through ENS (${j.cursor}/${n} admitted)…` : "Finding providers through ENS…";
    case "negotiate":
      return `The buyer agent is negotiating (${j.cursor}/${n} providers)…`;
    case "trial":
      return `Buying trial answers over x402, paid in sats on Tachi (${j.cursor}/${n})…`;
    case "rank":
      return "Evaluators are scoring the offers…";
    case "award":
      return "Awarding the top-ranked offer…";
    case "deliver":
      return "The winner is doing the work…";
    case "verify":
      return "The delivery evaluator is checking the work…";
    case "rate":
      return "Paying out and recording reputation…";
    case "done":
      return j.result ? (j.deliveryVerdict?.approve === false ? "Done: the work was rejected and you were refunded." : "Done: the work was delivered and paid.") : "Done: no offer met your rules.";
    default:
      return "This Room stopped.";
  }
}

export function LiveRoom({ id }: { id: string }) {
  const [state, setState] = useState<{ job: Job; mac: string } | null | undefined>(undefined);
  const running = useRef(false);

  useEffect(() => {
    setState(loadJob<Job>(id));
  }, [id]);

  useEffect(() => {
    if (!state || running.current) return;
    if (state.job.stage === "done" || state.job.stage === "failed") return;
    running.current = true;
    (async () => {
      let cur = state;
      while (cur.job.stage !== "done" && cur.job.stage !== "failed") {
        try {
          const r = await fetch("/api/jobs/step", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cur) });
          const body = await r.json();
          if (!r.ok) {
            cur = { ...cur, job: { ...cur.job, stage: "failed", error: body.error ?? "Request failed" } };
          } else {
            cur = body;
            saveJob(id, cur);
            if (cur.job.roomId) saveMyRoom({ jobId: id, roomId: cur.job.roomId, task: String(cur.job.policy.task), createdAt: cur.job.startedAt });
          }
        } catch {
          await new Promise((res) => setTimeout(res, 3000));
        }
        setState(cur);
        if (cur.job.error) await new Promise((res) => setTimeout(res, 2500));
      }
      running.current = false;
    })();
  }, [state, id]);

  if (state === undefined) return <p className="muted">Loading…</p>;
  if (state === null)
    return (
      <div className="card empty">
        This Room wasn&apos;t created in this browser. <Link href="/marketplace">Find it in the Marketplace</Link>.
      </div>
    );

  const j = state.job;
  const refunded = j.deliveryVerdict?.approve === false;
  const live = j.stage !== "done" && j.stage !== "failed";
  return (
    <div className="stackg">
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 16 }}>
          <div className="row">
            {live && <span className="spinner" aria-hidden />}
            <b>{headline(j)}</b>
          </div>
          {j.roomId && <span className="pill">Room #{j.roomId}</span>}
        </div>
        {(j.stage === "negotiate" || j.stage === "trial") && j.providers?.[j.cursor] && (
          <NegotiationScene
            provider={j.providers[j.cursor].name}
            label={j.stage === "trial" ? "reviewing a trial answer from" : "negotiating"}
            buyer={j.staff?.buyer}
            price={[...(j.negotiation ?? [])].reverse().find((m) => m.price && (m.from === j.providers[j.cursor].name || m.from === j.providers[Math.max(0, j.cursor - 1)].name))?.price}
          />
        )}
        <MoneyLine
          locked={j.policy.maxPrice}
          paid={j.stage === "done" || j.stage === "rate" ? (j.result && !refunded ? Number(j.result.price) : undefined) : undefined}
          to={j.result?.winner}
          refunded={refunded}
        />
        {j.error && <p className="small red" style={{ margin: "8px 0 0" }}>{j.stage === "failed" ? j.error : `Retrying: ${j.error}`}</p>}
      </div>
      {(j.stage === "negotiate" || j.stage === "trial" || j.stage === "rank") && (
        <LiveFeed
          messages={j.negotiation ?? []}
          draft={j.draft ?? {}}
          maxPrice={j.policy.maxPrice}
          buyer={j.staff?.buyer}
          typing={
            j.stage === "negotiate" && j.providers?.[j.cursor]
              ? (j.turn ?? 0) === 1
                ? j.staff?.buyer ?? "procurement.bindr.eth"
                : j.providers[j.cursor].name
              : undefined
          }
        />
      )}
      {j.steps.length > 0 && <RoomView run={j} hideProgress />}
    </div>
  );
}
