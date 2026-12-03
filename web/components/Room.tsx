import Link from "next/link";
import type { Run } from "@/lib/data";
import { label, short } from "@/lib/fleet";

const fmt = (n: number | string) => Number(n).toLocaleString("en-US");

export function Timeline({ run }: { run: Run }) {
  return (
    <ul className="steps">
      {run.steps.map((s, i) => {
        const fail = !s.ok && !!s.rules?.length;
        return (
          <li key={i} className={fail ? "fail" : ""}>
            <div>
              {s.step}{" "}
              {s.tx && (
                <a href={s.tx} target="_blank" rel="noreferrer" className={`pill ${fail ? "bad" : "btc"}`}>
                  {fail ? "failed tx ↗" : "tx ↗"}
                </a>
              )}
            </div>
            <div className="actor">{s.actor}</div>
            {s.rules?.length ? (
              <ul className="rules">
                {s.rules.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            ) : null}
            {s.note && !fail ? <div className="muted" style={{ fontSize: 13 }}>{s.note}</div> : null}
          </li>
        );
      })}
    </ul>
  );
}

export function Scores({ run }: { run: Run }) {
  const w = run.policy.weights;
  return (
    <div className="card flush">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Provider</th>
            <th>Offer</th>
            <th>Fit {w.fit}%</th>
            <th>Reputation {w.reputation}%</th>
            <th>Price {w.price}%</th>
            <th>Speed {w.speed}%</th>
            <th>Score</th>
          </tr>
        </thead>
        <tbody>
          {run.scores.map((s, i) => (
            <tr key={s.provider} className={!s.eligible ? "out" : i === 0 ? "win" : ""}>
              <td>{s.eligible ? i + 1 : "—"}</td>
              <td>
                <Link href={`/agents/${label(s.provider)}`}>{s.provider}</Link>
              </td>
              <td className="num">
                {fmt(s.price)} · {s.deliveryHours}h
              </td>
              <td className="num">{s.parts.fit}</td>
              <td className="num">
                {s.parts.reputation}
                {s.reputation.n ? <span className="muted"> ·{s.reputation.n}</span> : <span className="muted"> ·new</span>}
              </td>
              <td className="num">{s.parts.price}</td>
              <td className="num">{s.parts.speed}</td>
              <td className="num">
                <b>{s.eligible ? s.total : "ineligible"}</b>
                {!s.eligible && <div className="muted" style={{ fontSize: 12 }}>{s.reasons.join("; ")}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted" style={{ fontSize: 12.5, margin: "8px 10px 12px" }}>
        Signed by {run.rankingSigners.join(" and ")} (2 of 3 required). Score table hash{" "}
        <span className="mono">{short(run.ranking.scoresHash)}</span> is part of the signed ranking the contract checks.
      </p>
    </div>
  );
}

export function Negotiation({ run }: { run: Run }) {
  if (!run.negotiation?.length) return <p className="muted">This Room used scripted offers.</p>;
  const providers = [...new Set(run.negotiation.filter((m) => m.from !== "procurement.bindr.eth").map((m) => m.from))];
  return (
    <div className="grid g2">
      {providers.map((p) => (
        <div className="card" key={p}>
          <h3>
            <Link href={`/agents/${label(p)}`}>{p}</Link>
          </h3>
          <div className="chat">
            {run.negotiation!
              .filter((m) => m.from === p || m.to === p)
              .map((m, i) => {
                const inject = run.injection && m.text === run.injection.message;
                return (
                  <div key={i} className={`msg ${m.from === "procurement.bindr.eth" ? "buyer" : ""} ${inject ? "inject" : ""}`}>
                    <div className="who">
                      {m.from === "procurement.bindr.eth" ? "procurement (buyer)" : label(m.from)} · round {m.round}
                      {m.price ? ` · ${fmt(m.price)} in ${m.hours}h` : ""}
                      {inject ? " · prompt injection" : ""}
                    </div>
                    {m.text}
                  </div>
                );
              })}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Trials({ run }: { run: Run }) {
  if (!run.trials) return null;
  const names = Object.keys(run.trials);
  return (
    <div className="grid g2">
      {names.map((n, i) => {
        const scores = Object.entries(run.trialScores ?? {}).map(([ev, s]) => [ev, s[n]] as const);
        return (
          <div className="card" key={n}>
            <h3>
              Answer {String.fromCharCode(65 + i)} <span className="muted" style={{ fontWeight: 400 }}>· {n}</span>
            </h3>
            <p style={{ fontSize: 14, whiteSpace: "pre-wrap" }}>{run.trials![n]}</p>
            <div className="row">
              {scores.map(([ev, s]) => (
                <span key={ev} className="pill">
                  {label(ev)}: {s}
                </span>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Admissions({ run }: { run: Run }) {
  return (
    <div className="grid g2">
      {run.admissions.map((a) => (
        <details className="card" key={a.name}>
          <summary>
            <b style={{ color: "var(--text)" }}>{a.name}</b>{" "}
            <span className={`pill ${a.admitted ? "ok" : "bad"}`}>{a.admitted ? "admitted" : "rejected"}</span>
          </summary>
          <ul style={{ paddingLeft: 18, fontSize: 14 }}>
            {a.checks.map((c) => (
              <li key={c.rule} style={{ color: c.pass ? "inherit" : "var(--bad)" }}>
                {c.pass ? "✓" : "✗"} {c.rule} <span className="muted">· {c.detail}</span>
              </li>
            ))}
          </ul>
          {a.attestation && (
            <p className="mono muted">
              ENS read at Sepolia block {a.attestation.ethBlock} · records hash {short(a.attestation.recordsHash)} · signed by coordinator.bindr.eth
            </p>
          )}
        </details>
      ))}
    </div>
  );
}

export const money = fmt;
