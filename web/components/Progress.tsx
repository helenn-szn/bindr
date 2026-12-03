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
  if (refunded) return <p className="money">{n(locked)} locked → refunded in full to the treasury</p>;
  if (paid == null) return <p className="money">{n(locked)} locked in escrow</p>;
  return (
    <p className="money">
      {n(locked)} locked → <b>{n(paid)}</b> paid{to ? ` to ${to}` : ""} → {n(locked - paid)} returned to the treasury
    </p>
  );
}

/** Stages completed for a Room, from its on-chain status. */
export function chainProgress(status: string) {
  return { Open: 1, Awarded: 4, Delivered: 5, Paid: 6, Refunded: 6 }[status] ?? 0;
}
