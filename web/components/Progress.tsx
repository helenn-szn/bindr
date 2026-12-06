const LABELS = ["Posted", "Offers", "Ranked", "Awarded", "Delivered", "Paid"];

/** Room progress. `at` = number of completed stages (0-6); `refunded` turns the last stage into "Refunded". */
export function Progress({ at, refunded, active }: { at: number; refunded?: boolean; active?: boolean }) {
  return (
    <ol className="progress" aria-label="Room progress">
      {LABELS.map((l, i) => {
        const done = i < at;
        const now = active && i === at;
        const label = i === 5 && refunded ? "Refunded" : l;
        return (
          <li key={l} className={`${done ? "done" : ""} ${now ? "now" : ""} ${i === 5 && refunded ? "bad" : ""}`}>
            <span className="pip">{done ? "✓" : i + 1}</span>
            <span className="pl">{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function MoneyLine({ locked, paid, to, refunded }: { locked: number; paid?: number; to?: string | null; refunded?: boolean }) {
  const n = (v: number) => v.toLocaleString("en-US");
  const pct = paid != null && !refunded ? Math.max(2, Math.min(100, (paid / locked) * 100)) : 0;
  return (
    <div className="money">
      <div className="mbar" aria-hidden>
        {refunded ? (
          <span className="seg back" style={{ width: "100%" }} />
        ) : paid == null ? (
          <span className="seg lock" style={{ width: "100%" }} />
        ) : (
          <>
            <span className="seg paid" style={{ width: `${pct}%` }} />
            <span className="seg back" style={{ width: `${100 - pct}%` }} />
          </>
        )}
      </div>
      <div className="mlegend">
        <span>
          <i className="k lock" />
          <b className="w">{n(locked)}</b> BXT locked
        </span>
        {refunded ? (
          <span>
            <i className="k back" />
            refunded in full
          </span>
        ) : paid == null ? (
          <span className="muted">waiting for an award</span>
        ) : (
          <>
            <span>
              <i className="k paid" />
              <b>{n(paid)}</b> BXT paid{to ? ` to ${to}` : ""}
            </span>
            <span>
              <i className="k back" />
              <b className="w">{n(locked - paid)}</b> BXT returned
            </span>
          </>
        )}
      </div>
    </div>
  );
}

/** Stages completed for a Room, from its on-chain status. */
export function chainProgress(status: string) {
  return { Open: 1, Awarded: 4, Delivered: 5, Paid: 6, Refunded: 6 }[status] ?? 0;
}
