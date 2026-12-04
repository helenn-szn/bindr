import type { Run } from "@/lib/data";

type Step = Run["steps"][number];
type Mile = { key: string; label: string; sub?: string; tx?: string; state: "done" | "bad" | "todo" };

const n = (v: number) => v.toLocaleString("en-US");
const find = (steps: Step[], re: RegExp) => steps.find((s) => re.test(s.step));
const all = (steps: Step[], re: RegExp) => steps.filter((s) => re.test(s.step));

/** A Room's story at a glance, from its activity log: every milestone, with the transaction that proves it. */
export function milestones(run: Run): Mile[] {
  const s = run.steps;
  const open = find(s, /^Open Room/);
  const admitted = all(s, /^Admit /);
  const pays = all(s, /pays .*sats .*x402|x402\)$/);
  const sats = pays.reduce((t, p) => t + Number(/pays ([\d,]+) sats/.exec(p.step)?.[1]?.replace(/,/g, "") ?? 0), 0);
  const ranked = find(s, /evaluators sign/);
  const attacks = all(s, /^Attack/);
  const award = find(s, /^Award /);
  const deliver = find(s, /\bdelivers\b/);
  const settle = find(s, /Room pays|Room refunds|refunds .* to/);
  // Done once the negotiation step is logged (live Rooms), or once anything after it happened (older records).
  const negotiated = !!find(s, /negotiated with/) || ((run.negotiation?.length ?? 0) > 0 && !!(ranked || award || pays.length));
  const m: Mile[] = [
    { key: "open", label: "Budget locked", sub: open ? `${n(run.policy.maxPrice)} in escrow` : undefined, tx: open?.tx, state: open ? "done" : "todo" },
    { key: "admit", label: "Sellers verified", sub: admitted.length ? `${admitted.length} admitted via ENS` : undefined, tx: admitted[0]?.tx, state: admitted.length ? "done" : "todo" },
    { key: "nego", label: "Negotiated", sub: negotiated ? `${run.negotiation!.length} messages` : undefined, state: negotiated ? "done" : "todo" },
    ...(pays.length
      ? [{ key: "x402", label: "Trials paid", sub: `${pays.length} × x402 · ${n(sats)} sats`, tx: pays[0]?.tx, state: "done" as const }]
      : []),
    { key: "rank", label: "Ranked", sub: ranked ? (/(\d+ of \d+)/.exec(ranked.step)?.[1] ?? "signed") + " signatures" : undefined, state: ranked ? "done" : "todo" },
    ...(attacks.length
      ? [{ key: "attack", label: `${attacks.length} attack${attacks.length > 1 ? "s" : ""} blocked`, sub: "rejected by the contract", tx: attacks[0]?.tx, state: "bad" as const }]
      : []),
    { key: "award", label: "Awarded", sub: run.result ? `${run.result.winner.split(".")[0]} · ${n(Number(run.result.price))}` : undefined, tx: award?.tx, state: award ? "done" : "todo" },
    { key: "deliver", label: "Delivered", sub: deliver ? "report hash on-chain" : undefined, tx: deliver?.tx, state: deliver ? "done" : "todo" },
    {
      key: "settle",
      label: run.deliveryVerdict?.approve === false ? "Refunded" : "Paid",
      sub: settle ? (run.deliveryVerdict?.approve === false ? "budget back to the buyer" : "winner paid, rest returned") : undefined,
      tx: settle?.tx,
      state: settle ? "done" : "todo",
    },
  ];
  return m;
}

export function RoomTimeline({ run }: { run: Run }) {
  const m = milestones(run);
  const next = m.findIndex((x) => x.state === "todo");
  return (
    <ol className="rtl" aria-label="Room timeline">
      {m.map((x, i) => (
        <li key={x.key} className={`rtl-step ${x.state} ${i === next ? "next" : ""}`}>
          <span className="rtl-dot" aria-hidden>
            {x.state === "done" ? "✓" : x.state === "bad" ? "✕" : ""}
          </span>
          <span className="rtl-label">{x.label}</span>
          {x.sub && <span className="rtl-sub">{x.sub}</span>}
          {x.tx && (
            <a className="rtl-tx" href={x.tx} target="_blank" rel="noreferrer">
              tx ↗
            </a>
          )}
        </li>
      ))}
    </ol>
  );
}

/** Groups the activity log by phase, so the log reads as a story instead of 17 flat rows. */
export const PHASES: { id: string; label: string; re: RegExp }[] = [
  { id: "setup", label: "Setup", re: /^(Found on ENS|Rules|Mint|Approve|Open Room|Sent [\d,]+ sats|.* runs on its own server)/ },
  { id: "admit", label: "Admission", re: /^(Admit|Reject|Dropped)/ },
  { id: "trial", label: "Negotiation and x402 trials", re: /(negotiated|HTTP 402|x402|trial|didn't answer)/i },
  { id: "rank", label: "Ranking", re: /(sign offers|evaluators sign|didn't sign|No offer)/ },
  { id: "award", label: "Award", re: /^(Attack|Incident|Award)/ },
  { id: "settle", label: "Delivery and payment", re: /(deliver|Delivery|Rated|rates|Room pays|refund)/i },
];
export const phaseOf = (step: string) => PHASES.find((p) => p.re.test(step))?.id ?? "settle";
