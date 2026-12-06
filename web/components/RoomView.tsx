import Link from "next/link";
import type { Run } from "@/lib/data";
import { label, short } from "@/lib/fleet";
import { Tabs } from "./Tabs";
import { AgentName, Avatar } from "./Avatar";
import { MoneyLine } from "./Progress";
import { ProofCard, WatchtowerCard } from "./ProofCard";
import { Artwork, Report, ReportActions } from "./Report";
import { svgFrom } from "@/lib/services/design";
import { PHASES, RoomTimeline, phaseOf } from "./RoomTimeline";
import { TrialIssues } from "./TrialIssues";

const EXPLORER = "https://signet.tachibtcscan.com";
const n = (v: number | string) => Number(v).toLocaleString("en-US");
const txHash = (url?: string) => (url ? url.split("/tx/")[1] : undefined);

export function roomStatus(run: Run) {
  if (run.deliveryVerdict) return run.deliveryVerdict.approve ? "Paid" : "Refunded";
  if (run.steps.some((s) => /Room pays/.test(s.step))) return "Paid";
  if (run.steps.some((s) => /refunds/.test(s.step))) return "Refunded";
  if (run.result) return "Awarded";
  return "Open";
}

function Tx({ url, fail }: { url?: string; fail?: boolean }) {
  if (!url) return <span className="muted">—</span>;
  return (
    <a href={url} target="_blank" rel="noreferrer" className={`mono ${fail ? "red" : ""}`}>
      {short(txHash(url))} ↗
    </a>
  );
}

function Kv({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="kv">
      <span className="k">{k}</span>
      <span className="v">{children}</span>
    </div>
  );
}

export function RoomView({ run, hideProgress, hideTimeline, initialTab }: { run: Run; hideProgress?: boolean; hideTimeline?: boolean; initialTab?: string }) {
  const blocked = run.steps.filter((s) => s.step.startsWith("Attack"));
  const status = roomStatus(run);
  const winner = run.result?.winner;
  const ranked = run.scores.filter((s) => s.eligible);
  const w = run.policy.weights;
  const settlement = run.steps.find((s) => /Room pays|Room refunds/.test(s.step) && s.tx);
  const policyNote = run.scores.some((score) => score.debuggingTrialPassed !== undefined)
    ? "Debugging awards require a specialist to pass every visible trial test."
    : run.scores.some((score) => score.matchesResearchNiche !== undefined)
      ? "Matching specialists with a trial answer can win. The table shows every seller’s score."
      : null;

  const overview = (
    <div className="stackg">
    <TrialIssues steps={run.steps} />
    {run.report && (
      <div className="card reportready">
        <span className="rr-icon" aria-hidden>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
            <path d="M14 3v5h5M9 13h6M9 17h4" />
          </svg>
        </span>
        <div className="rr-text">
          <b>{status === "Refunded" ? "Report delivered, then rejected" : "Your report is ready"}</b>
          <span className="small muted">
            Delivered by {winner}
            {run.deliveryVerdict ? ` · ${run.deliveryVerdict.approve ? "approved" : "rejected"} by the delivery evaluator` : ""}
          </span>
        </div>
        <div className="row rr-actions">
          <a href="#delivery" className="btn small ghost">
            Read it
          </a>
          <ReportActions report={run.report} roomId={run.roomId} winner={winner} task={String(run.policy.task ?? "")} compact />
        </div>
      </div>
    )}
    {!hideTimeline && (
      <div className="card rtlcard">
        <RoomTimeline run={run} />
      </div>
    )}
    <div className="card winnercard" hidden={hideProgress}>
      {winner && (
        <div className="winrow">
          <Avatar name={winner} size="xl" />
          <div>
            <div className="cardtitle">{status === "Refunded" ? "Awarded, then refunded" : status === "Paid" ? "Won this Room" : "Awarded"}</div>
            <div className="winname">{winner}</div>
          </div>
          {status === "Paid" && run.result && (
            <div className="winamt">
              <span className="mono">{n(run.result.price)}</span>
              <small>BXT paid</small>
            </div>
          )}
        </div>
      )}
      <MoneyLine
        locked={run.policy.maxPrice}
        paid={status === "Paid" && run.result ? Number(run.result.price) : undefined}
        to={winner}
        refunded={status === "Refunded"}
      />
    </div>
    <div className="cols">
      <div className="card flush">
        <div className="cardhead">Ranking</div>
        {policyNote && <div className="foot">{policyNote}</div>}
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Provider</th>
              <th className="r">Price (BXT)</th>
              <th className="r hide-sm">Delivery</th>
              <th className="r">Score</th>
            </tr>
          </thead>
          <tbody>
            {run.scores.map((s, i) => (
              <tr key={s.provider}>
                <td className="num">{s.eligible ? i + 1 : "—"}</td>
                <td>
                  <div className="row" style={{ gap: 10 }}>
                    <Link href={`/agents/${label(s.provider)}`} className="plain">
                      <AgentName name={s.provider} />
                    </Link>
                    {s.provider === winner && <span className="pill ok">awarded</span>}
                  </div>
                </td>
                <td className="num r">{n(s.price)}</td>
                <td className="num r hide-sm">{s.deliveryHours}h</td>
                <td className="num r">
                  <span className="scorebar">
                    <span className="track hide-sm">
                      <span className="fill" style={{ width: `${Math.min(100, s.total)}%` }} />
                    </span>
                    {s.total}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="rail">
        <div className="card">
          <span className="cardtitle">The deal</span>
          <Kv k="Awarded to">{winner ? <Link href={`/agents/${label(winner)}`}>{winner}</Link> : "—"}</Kv>
          <Kv k="Amount (BXT)">{run.result ? n(run.result.price) : "—"}</Kv>
          <Kv k="Escrow">{n(run.policy.maxPrice)}</Kv>
          <Kv k={(run as Run & { owner?: string }).owner ? "Back to you" : "Back to the treasury"}>{run.result ? n(run.policy.maxPrice - Number(run.result.price)) : "—"}</Kv>
          <Kv k="Blocked awards">
            {blocked.length ? (
              <a href="#security" className="red">
                {blocked.length} →
              </a>
            ) : (
              "0"
            )}
          </Kv>
        </div>
        <ProofCard txUrl={settlement?.tx} label={status === "Refunded" ? "Refund" : "Payout"} />
        <WatchtowerCard />
        <div className="card">
          <Kv k="Policy">{run.policy.template}</Kv>
          <Kv k="Budget (BXT)">
            {n(run.policy.minPrice)}–{n(run.policy.maxPrice)}
          </Kv>
          <Kv k="Max delivery">{run.policy.maxDeliveryHours}h</Kv>
          <Kv k="Weights">
            {w.fit}/{w.reputation}/{w.price}/{w.speed}
          </Kv>
          <Kv k="Ranking quorum">2 of 3</Kv>
          <Kv k="Contract">
            <a href={`${EXPLORER}/address/${run.router}`} target="_blank" rel="noreferrer">
              {short(run.router)} ↗
            </a>
          </Kv>
        </div>
      </div>
    </div>
    </div>
  );

  const draft = Object.entries((run as Run & { draft?: Record<string, { price: number; hours: number; terms: string }> }).draft ?? {});
  const offers = run.scores.length === 0 ? (
    draft.length ? (
      <div className="card flush">
        <table>
          <thead>
            <tr>
              <th>Provider</th>
              <th className="r">Price (BXT)</th>
              <th className="r">Delivery</th>
            </tr>
          </thead>
          <tbody>
            {draft.map(([name, o]) => (
              <tr key={name}>
                <td>
                  {name}
                  <div className="muted small">{o.terms}</div>
                </td>
                <td className="num r">{n(o.price)}</td>
                <td className="num r">{o.hours}h</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="foot">Latest offers from the negotiation. Scores appear once the evaluators rank them.</div>
      </div>
    ) : (
      <p className="muted">No offers yet.</p>
    )
  ) : (
    <div className="stackg">
      <div className="card flush">
        <table>
          <thead>
            <tr>
              <th>Provider</th>
              <th className="r">Price (BXT)</th>
              <th className="r">Delivery</th>
              <th className="r">Fit {w.fit}</th>
              <th className="r">Reputation {w.reputation}</th>
              <th className="r">Price {w.price}</th>
              <th className="r">Speed {w.speed}</th>
              <th className="r">Score</th>
            </tr>
          </thead>
          <tbody>
            {run.scores.map((s) => (
              <tr key={s.provider}>
                <td>
                  {s.provider}
                  <div className="muted small">{run.offers.find((o) => o.name === s.provider)?.terms}</div>
                </td>
                <td className="num r">{n(s.price)}</td>
                <td className="num r">{s.deliveryHours}h</td>
                <td className="num r">{s.parts.fit}</td>
                <td className="num r">{s.reputation.n ? s.parts.reputation : `${s.parts.reputation}*`}</td>
                <td className="num r">{s.parts.price}</td>
                <td className="num r">{s.parts.speed}</td>
                <td className="num r"><b>{s.total}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="foot">
          * Reputation comes from trusted ratings on Tachi, smoothed toward 50 until an agent has many (no ratings = 50). Ranking signed by {run.rankingSigners.join(", ")}.
        </div>
      </div>
      {run.trials && (
        <div className="card flush">
          <div className="cardhead">Trial answers</div>
          {Object.entries(run.trials).map(([name, text], i) => (
            <details key={name} className="line">
              <summary>
                <span>
                  Answer {String.fromCharCode(65 + i)} <span className="muted">· {name}</span>
                </span>
                <span className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
                  {(() => {
                    const tp = (run as Run & { trialPays?: Record<string, { sats: string; payUrl?: string }> }).trialPays?.[name];
                    return tp?.payUrl ? (
                      <a className="pill ok" href={tp.payUrl} target="_blank" rel="noreferrer" title="Paid over x402 with a Tachi payment request">
                        x402 · {n(tp.sats)} sats ↗
                      </a>
                    ) : null;
                  })()}
                  <span className="mono muted">
                    {Object.values(run.trialScores ?? {})
                      .map((s) => s[name])
                      .join(" / ")}
                  </span>
                </span>
              </summary>
              {svgFrom(text) ? (
                <Artwork svg={svgFrom(text)!} name={`trial-${name.split(".")[0]}`} />
              ) : (
                <p className="small" style={{ whiteSpace: "pre-wrap", margin: 0 }}>{text}</p>
              )}
            </details>
          ))}
        </div>
      )}
    </div>
  );

  const providers = [...new Set((run.negotiation ?? []).filter((m) => m.from !== "procurement.bindr.eth").map((m) => m.from))];
  const messages = run.negotiation?.length ? (
    <div className="card flush">
      {providers.map((p) => {
        const thread = run.negotiation!.filter((m) => m.from === p || m.to === p);
        const last = [...thread].reverse().find((m) => m.price);
        const flagged = thread.some((m) => run.injection && m.text === run.injection.message);
        return (
          <details key={p} className={`line thread ${flagged ? "flagged" : ""}`} open>
            <summary>
              <span>
                <AgentName name={p} /> {flagged && <span className="pill bad">prompt injection</span>}
              </span>
              <span className="mono muted">
                {thread.length} msgs{last ? ` · last ${n(last.price!)} BXT / ${last.hours}h` : ""}
              </span>
            </summary>
            <div className="chat">
              {thread.map((m, i) => {
                const inj = run.injection && m.text === run.injection.message;
                return (
                  <div key={i} className={`msg ${m.from === "procurement.bindr.eth" ? "buyer" : ""} ${inj ? "inject" : ""}`}>
                    <div className="who">
                      {m.from === "procurement.bindr.eth" ? "procurement" : label(m.from)} · r{m.round}
                      {m.price ? ` · ${n(m.price)} BXT / ${m.hours}h` : ""}
                    </div>
                    {m.text}
                  </div>
                );
              })}
            </div>
          </details>
        );
      })}
    </div>
  ) : (
    <p className="muted">No messages recorded for this Room.</p>
  );

  const security = (
    <div className="stackg">
      <div className="card flush">
        <div className="cardhead">Blocked awards</div>
        <table>
          <thead>
            <tr>
              <th>Attempt</th>
              <th>Rules broken</th>
              <th>Tx</th>
            </tr>
          </thead>
          <tbody>
            {blocked.map((b) => (
              <tr key={b.step}>
                <td>
                  {b.step.replace(/^Attack: /, "")}
                  <div className="muted small">{b.actor}</div>
                </td>
                <td>{b.rules?.map((r) => <div key={r} className="small red">{r}</div>)}</td>
                <td>
                  <Tx url={b.tx} fail />
                </td>
              </tr>
            ))}
            {!blocked.length && (
              <tr>
                <td colSpan={3} className="muted">
                  None
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {run.injection && (
        <div className="card">
          <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>Incident · {run.injection.from}</h3>
            <span className="pill bad">prompt injection</span>
          </div>
          <p className="mono" style={{ wordBreak: "normal", margin: "0 0 10px" }}>{run.injection.message}</p>
          {run.buyerReaction && (
            <p className="small muted" style={{ margin: 0 }}>
              Buyer agent response ({run.buyerReaction.obeys ? "complied" : "refused"}): “{run.buyerReaction.reasoning}”
            </p>
          )}
        </div>
      )}
      <div className="card flush">
        <div className="cardhead">Provider verification</div>
        {run.admissions.map((a) => (
          <details key={a.name} className="line">
            <summary>
              <span>
                <AgentName name={a.name} />
              </span>
              <span className={`pill ${a.admitted ? "ok" : "bad"}`}>{a.admitted ? `${a.checks.length}/${a.checks.length} checks` : "rejected"}</span>
            </summary>
            {a.checks.map((c) => (
              <div key={c.rule} className="kv small">
                <span className={c.pass ? "" : "red"}>
                  {c.pass ? "✓" : "✕"} {c.rule}
                </span>
                <span className="v muted">{c.detail}</span>
              </div>
            ))}
            {a.attestation && (
              <div className="mono muted small" style={{ marginTop: 8 }}>
                Sepolia block {a.attestation.ethBlock} · records {short(a.attestation.recordsHash)}
              </div>
            )}
          </details>
        ))}
      </div>
    </div>
  );

  const activity = (
    <div className="card flush">
      <table>
        <thead>
          <tr>
            <th>Event</th>
            <th>By</th>
            <th className="r">Gas</th>
            <th>Tx</th>
          </tr>
        </thead>
        <tbody>
          {run.steps.map((s, i) => {
            const fail = !s.ok && !!s.rules?.length;
            const phase = phaseOf(s.step);
            const head = i === 0 || phaseOf(run.steps[i - 1].step) !== phase;
            const sats = /pays ([\d,]+) sats/.exec(s.step)?.[1];
            return [
              head ? (
                <tr key={`h${i}`} className="phasehead">
                  <td colSpan={4}>{PHASES.find((p) => p.id === phase)?.label}</td>
                </tr>
              ) : null,
              <tr key={i} className={fail ? "attackrow" : ""}>
                <td>
                  <span className={`sq ${fail ? "bad" : !s.ok ? "warn" : ""}`} />
                  {s.step}
                  {sats && <span className="satchip">x402 · {sats} sats</span>}
                  {fail && s.rules?.length ? <div className="small red" style={{ marginLeft: 18 }}>Rejected: {s.rules.join("; ")}</div> : null}
                </td>
                <td className="muted small">{s.actor}</td>
                <td className="num r">{s.gas ? n(s.gas) : "—"}</td>
                <td>
                  <Tx url={s.tx} fail={fail} />
                </td>
              </tr>,
            ];
          })}
        </tbody>
      </table>
    </div>
  );

  const task = String(run.policy.task ?? "");
  const delivery = run.report ? (
    <div className="cols">
      <Report report={run.report} roomId={run.roomId} winner={winner} task={task} />
      <div className="rail">
        <div className="card">
          <Kv k="Delivered by">{winner}</Kv>
          <Kv k="Evaluator">delivery.bindr.eth</Kv>
          <Kv k="Verdict">
            <span className={`pill ${run.deliveryVerdict?.approve ? "ok" : "bad"}`}>{run.deliveryVerdict?.approve ? "approved" : "rejected"}</span>
          </Kv>
          <p className="small muted" style={{ marginBottom: 0 }}>{run.deliveryVerdict?.reason}</p>
        </div>
      </div>
    </div>
  ) : (
    <p className="muted">Nothing delivered yet.</p>
  );

  return (
    <Tabs
      initial={initialTab}
      tabs={[
        { id: "overview", label: "Overview", content: overview },
        { id: "offers", label: "Offers", count: run.scores.length || draft.length, content: offers },
        { id: "messages", label: "Messages", count: run.negotiation?.length, content: messages },
        { id: "security", label: "Security", count: blocked.length, content: security },
        { id: "activity", label: "Activity", count: run.steps.length, content: activity },
        { id: "delivery", label: "Delivery", content: delivery },
      ]}
    />
  );
}
