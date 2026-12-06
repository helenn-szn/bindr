"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { loadJob, saveJob, saveMyRoom } from "@/lib/local";
import { RoomView } from "./RoomView";
import { LiveFeed, Offers } from "./LiveFeed";
import { Avatar } from "./Avatar";
import { RoomTimeline } from "./RoomTimeline";
import { TachiLive } from "./TachiLive";
import type { Run } from "@/lib/data";
import { namesOf, shortlistFrom, type RecruitSpec } from "@/lib/services/recruit";

type Job = Run & {
  id: string;
  stage: string;
  cursor: number;
  turn?: number;
  error?: string;
  draft?: Record<string, { price: number; hours: number; terms: string }>;
  staff?: { buyer: string };
  providers: { name: string; owner?: string; endpoint?: string }[];
  fieldOnly?: string[];
  attempts: number;
  recruit?: RecruitSpec;
  report?: string;
};

/** Recruitment: the shortlist with names put back, in this browser only (the report on Tachi has ids, never names). */
function NamedShortlist({ j }: { j: Job }) {
  if (!j.recruit || !j.report) return null;
  const ids = shortlistFrom(j.report);
  if (!ids?.length) return null;
  const names = namesOf(j.recruit.csv);
  const why = Object.fromEntries([...j.report.matchAll(/^\d+\.\s+\*\*(C\d+)\*\*:\s*(.+)$/gm)].map((m) => [m[1], m[2]]));
  return (
    <div className="card">
      <span className="cardtitle">Your shortlist, with names</span>
      <p className="small muted" style={{ margin: "4px 0 10px" }}>Only your browser knows these names. Sellers and the report on Tachi only ever saw ids.</p>
      <ol className="namedlist">
        {ids.map((id) => (
          <li key={id}>
            <b>{names[id] ?? id}</b> <span className="mono small muted">{id}</span>
            {why[id] && <div className="small muted">{why[id]}</div>}
          </li>
        ))}
      </ol>
    </div>
  );
}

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

function trialReview(job: Job) {
  return job.stage === "trial" && job.cursor === 0 && job.providers.some((p) => job.fieldOnly?.includes(p.name));
}

export function LiveRoom({ id }: { id: string }) {
  const [state, setState] = useState<{ job: Job; mac: string } | null | undefined>(undefined);
  const running = useRef(false);
  const [approvedTrial, setApprovedTrial] = useState<string>();
  const [retryingAdmission, setRetryingAdmission] = useState(false);
  const [retryError, setRetryError] = useState<string>();

  async function retryAdmission() {
    if (!state || retryingAdmission) return;
    setRetryingAdmission(true);
    setRetryError(undefined);
    try {
      const response = await fetch("/api/jobs/step", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...state, retryAdmission: true }),
      });
      if (!response.ok) throw new Error("The retry request failed. Try again.");
      const next = await response.json();
      saveJob(id, next);
      setState(next);
    } catch (error) {
      setRetryError(error instanceof Error ? error.message : String(error));
    } finally {
      setRetryingAdmission(false);
    }
  }

  useEffect(() => {
    setState(loadJob<Job>(id));
  }, [id]);

  useEffect(() => {
    if (!state || running.current) return;
    if (state.job.stage === "done" || state.job.stage === "failed") return;
    if (trialReview(state.job) && approvedTrial !== id) return;
    running.current = true;
    (async () => {
      let cur = state;
      let hiccups = 0;
      while (cur.job.stage !== "done" && cur.job.stage !== "failed" && (!trialReview(cur.job) || approvedTrial === id)) {
        try {
          const r = await fetch("/api/jobs/step", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cur) });
          const body = await r.json().catch(() => ({}));
          if (r.status === 400) {
            // Tampered or unreadable state: the only error a retry can't fix.
            cur = { ...cur, job: { ...cur.job, stage: "failed", error: body.error ?? "Request failed" } };
          } else if (!r.ok) {
            // A timeout, cold start or network blip: the saved state is still good, so try the same step again.
            hiccups++;
            if (hiccups > 8) cur = { ...cur, job: { ...cur.job, stage: "failed", error: body.error ?? `The server kept failing (${r.status}).` } };
            else {
              // Show the hiccup, but resend the signed state untouched (any edit would break its signature).
              setState({ ...cur, job: { ...cur.job, error: `Connection hiccup (${r.status}), retrying…` } });
              await new Promise((res) => setTimeout(res, Math.min(20_000, 2000 * hiccups)));
              continue;
            }
          } else {
            hiccups = 0;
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
  }, [state, id, approvedTrial]);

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
  const nn = (v: number) => v.toLocaleString("en-US");
  const now = (j.stage === "negotiate" || j.stage === "trial") && j.providers?.[j.cursor] ? j.providers[j.cursor].name : null;
  const nowPrice = now ? j.draft?.[now]?.price : undefined;
  const buyerName = j.staff?.buyer ?? "procurement.bindr.eth";
  const pays = j.steps.filter((s) => /pays ([\d,]+) sats/.test(s.step));
  const sats = pays.reduce((t, s) => t + Number(/pays ([\d,]+) sats/.exec(s.step)![1].replace(/,/g, "")), 0);
  const attacks = j.steps.filter((s) => s.step.startsWith("Attack")).length;
  const latest = [...j.steps].reverse().slice(0, 6);
  const specialists = j.providers.filter((p) => j.fieldOnly?.includes(p.name));
  const reviewingTrials = trialReview(j) && approvedTrial !== id;

  const head = (
    <div className="card lv-head">
      <div className="row lv-top">
        <div className="row" style={{ minWidth: 0, gap: 10 }}>
          {live ? <span className="spinner" aria-hidden /> : <span className={`lv-done ${refunded || j.stage === "failed" ? "bad" : ""}`}>{refunded || j.stage === "failed" ? "!" : "✓"}</span>}
          <b className="lv-title">{reviewingTrials ? "Review eligibility before paid trials" : headline(j)}</b>
        </div>
        {j.roomId && <span className="pill">Room #{j.roomId}</span>}
      </div>
      <RoomTimeline run={j} />
      {j.error && <p className="small red" style={{ margin: 0 }}>{j.stage === "failed" ? j.error : `Retrying: ${j.error}`}</p>}
      {retryError && <p className="small red" role="alert">{retryError}</p>}
      {j.stage === "failed" && j.roomId && (
        <div className="row">
          {(j.error?.endsWith(" is out of Tachi gas") || j.error === "The demo treasury is out of gas. Try again later.") && Boolean((j as Job & { _profiles?: unknown[] })._profiles?.[j.cursor]) && (
            <button type="button" className="btn small" disabled={retryingAdmission} onClick={retryAdmission}>
              {retryingAdmission ? "Retrying…" : "Retry seller admission"}
            </button>
          )}
          <Link href={`/rooms/${j.roomId}`}>Check public Room status</Link>
        </div>
      )}
    </div>
  );

  // Finished: the full record of the Room (report, ranking, tabs).
  if (!live)
    return (
      <div className="stackg liveroom">
        {head}
        <NamedShortlist j={j} />
        {j.steps.length > 0 && <RoomView key="done" run={j} hideProgress hideTimeline initialTab="overview" />}
      </div>
    );

  // Running: only what matters right now, on one screen.
  return (
    <div className="lv">
      <div className="lv-main">
        {head}
        {reviewingTrials && (
          <section className="card" aria-labelledby="trial-eligibility">
            <h2 id="trial-eligibility">
              {specialists.length === 1 ? "One matched specialist" : `${specialists.length} matched specialists`}
            </h2>
            <ul>
              {j.providers.map((p) => (
                <li key={p.name}>{p.name} · {j.fieldOnly?.includes(p.name) ? "Specialist candidate" : "Eligible only if no specialist makes a valid offer"}</li>
              ))}
            </ul>
            <p>All listed sellers can receive a trial payment in Signet sats. If at least one specialist makes a valid offer, only valid specialist offers can win.</p>
            <button type="button" className="btn" onClick={() => setApprovedTrial(id)}>Continue to paid trials</button>
          </section>
        )}
        {j.stage === "negotiate" || j.stage === "trial" || j.stage === "rank" || (j.negotiation?.length ?? 0) > 0 ? (
          <LiveFeed
            messages={j.negotiation ?? []}
            draft={j.draft ?? {}}
            maxPrice={j.policy.maxPrice}
            buyer={buyerName}
            showOffers={false}
            head={
              now ? (
                <span className="lv-pair">
                  <Avatar name={buyerName.split(".")[0]} role="buyer" size="sm" />
                  <span className="lv-wire">{nowPrice ? nn(nowPrice) : "…"}</span>
                  <Avatar name={now.split(".")[0]} size="sm" />
                  <span className="mono small muted">{now.split(".")[0]}</span>
                </span>
              ) : undefined
            }
            typing={j.stage === "negotiate" && now ? ((j.turn ?? 0) === 1 ? buyerName : now) : undefined}
          />
        ) : null}
        <div className="card flush">
          <div className="cardhead">
            Latest on Tachi <span className="muted mono small">{j.steps.length} steps</span>
          </div>
          <div className="lv-events">
            {latest.length === 0 && <p className="muted small" style={{ margin: 0, padding: "12px 18px" }}>Starting…</p>}
            {latest.map((s, i) => {
              const bad = !s.ok && !!s.rules?.length;
              return (
                <div key={j.steps.length - i} className={`lv-ev ${bad ? "bad" : ""} ${i === 0 ? "pop" : ""}`}>
                  <span className={`sq ${bad ? "bad" : !s.ok ? "warn" : ""}`} />
                  <span className="lv-evtext">{s.step}</span>
                  {s.tx && (
                    <a href={s.tx} target="_blank" rel="noreferrer" className={`mono small ${bad ? "red" : ""}`}>
                      tx ↗
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <aside className="lv-side">
        <div className="card lv-money">
          <span className="cardtitle">Escrow</span>
          <div className="lv-big">
            <b className="mono">{nn(j.policy.maxPrice)}</b> <span className="muted">BXT locked</span>
          </div>
          <div className="kv">
            <span className="k">Offers allowed</span>
            <span className="v">
              {nn(j.policy.minPrice)}–{nn(j.policy.maxPrice)}
            </span>
          </div>
          <div className="kv">
            <span className="k">Deliver within</span>
            <span className="v">{j.policy.maxDeliveryHours}h</span>
          </div>
          <div className="kv">
            <span className="k">Buying for you</span>
            <span className="v">{buyerName.split(".")[0]}</span>
          </div>
          <div className="kv">
            <span className="k">x402 trials paid</span>
            <span className="v">{pays.length ? `${pays.length} · ${nn(sats)} sats` : "—"}</span>
          </div>
          <div className="kv">
            <span className="k">Attacks blocked</span>
            <span className={`v ${attacks ? "red" : ""}`}>{attacks}</span>
          </div>
        </div>
        {(j.providers?.length ?? 0) > 0 && (
          <div className="card lv-who">
            <span className="cardtitle">Competing</span>
            {j.providers.map((p) => (
              <div key={p.name} className="lv-whorow">
                <Avatar name={p.name.split(".")[0]} size="sm" />
                <span className="mono small">{p.name.split(".")[0]}</span>
                <span className={`pill ${p.endpoint || p.owner ? "blue" : ""}`}>{p.endpoint ? "own server" : p.owner ? `owned by ${p.owner.slice(0, 6)}…` : "Bindr-hosted"}</span>
              </div>
            ))}
            <p className="small muted" style={{ margin: "8px 0 0" }}>
              {j.providers.filter((p) => p.endpoint || p.owner).length} of {j.providers.length} sellers belong to people, not Bindr.
            </p>
          </div>
        )}
        <Offers draft={j.draft ?? {}} maxPrice={j.policy.maxPrice} compact />
        <TachiLive />
      </aside>
    </div>
  );
}
