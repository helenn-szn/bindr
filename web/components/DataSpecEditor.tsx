"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { MAX_CSV, SAMPLE_QUERIES, describe, numericColumns, parseCsv, sampleCsv, understand, type DataSpec, type Op, type Query, type Table } from "@/lib/services/data";

type Item = { key: number; ask: string; q?: Omit<Query, "id">; status: "ok" | "typing" | "thinking" | "unclear"; why?: string; edit?: boolean };
const pretty = (c: string) => c.replace(/[_-](ngn|usd|eur|gbp|naira)$/i, "").replace(/[_-]+/g, " ");
let seq = 0;
const fromQueries = (qs: Query[]): Item[] => qs.map((q) => ({ key: ++seq, ask: q.ask ?? describe(q), q: { ...q, id: undefined } as Omit<Query, "id">, status: "ok" }));

/** Questions anyone could ask of this table, as starting points. */
function suggestions(t: Table): string[] {
  const numeric = numericColumns(t);
  const labels = t.header.filter((h) => !numeric.includes(h) && !/date|time|day/i.test(h));
  const money = numeric.find((c) => /revenue|sales|amount|total|price|value|cost/i.test(c)) ?? numeric[0];
  const other = numeric.find((c) => c !== money);
  const out: string[] = [];
  if (money && labels[0]) out.push(`What's the total ${pretty(money)} for each ${pretty(labels[0])}?`);
  if (money && labels[1]) out.push(`Which ${pretty(labels[1])} has the most ${pretty(money)}?`);
  if (other) out.push(`What's the average ${pretty(other)}?`);
  if (labels[1]) out.push(`How many rows are there for each ${pretty(labels[1])}?`);
  return out.slice(0, 4);
}

/** The buyer's side of a data-processing Room: a spreadsheet, and questions typed in plain English. */
export function DataSpecEditor({ spec, onChange }: { spec: DataSpec; onChange: (s: DataSpec) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const t = useMemo(() => parseCsv(spec.csv), [spec.csv]);
  const [items, setItems] = useState<Item[]>(() => (spec.queries.length ? fromQueries(spec.queries) : [{ key: ++seq, ask: "", status: "typing" }]));
  const timers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  // Only questions Bindr understood go into the Room; each becomes an exact check.
  useEffect(() => {
    const queries = items.filter((i) => i.q && i.status === "ok").map((i, n) => ({ ...i.q!, id: `q${n + 1}`, ask: i.ask.trim() || undefined }) as Query);
    onChange({ ...spec, queries });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const patch = (key: number, p: Partial<Item>) => setItems((cur) => cur.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const interpret = (key: number, ask: string, csv: string) => {
    clearTimeout(timers.current[key]);
    if (ask.trim().length < 4) return patch(key, { status: "typing", q: undefined });
    timers.current[key] = setTimeout(async () => {
      const q = understand(ask, parseCsv(csv)); // instant, in the browser
      if (q) return patch(key, { q, status: "ok", why: undefined });
      patch(key, { status: "thinking" });
      try {
        const r = await fetch("/api/data/understand", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: ask, csv }) });
        const j = (await r.json()) as { query?: Omit<Query, "id">; unclear?: string };
        if (j.query) patch(key, { q: j.query, status: "ok", why: undefined });
        else patch(key, { q: undefined, status: "unclear", why: j.unclear });
      } catch {
        patch(key, { q: undefined, status: "unclear", why: "Couldn't reach Bindr to read that question. Try again." });
      }
    }, 450);
  };
  const setAsk = (key: number, ask: string) => {
    patch(key, { ask, status: "typing", edit: false });
    interpret(key, ask, spec.csv);
  };
  const add = (ask = "") => {
    const key = ++seq;
    setItems((cur) => [...cur.filter((x) => x.ask.trim() || x.q), { key, ask, status: "typing" }]);
    if (ask) interpret(key, ask, spec.csv);
  };
  const loadTable = (name: string, csv: string, qs: Query[]) => {
    onChange({ name, csv, queries: qs });
    setItems(qs.length ? fromQueries(qs) : [{ key: ++seq, ask: "", status: "typing" }]);
  };
  const ideas = suggestions(t).filter((s) => !items.some((i) => i.ask.trim() === s));
  const understood = items.filter((i) => i.status === "ok").length;

  return (
    <div className="dspec">
      <label>Your spreadsheet</label>
      <div className="row dspec-tools">
        <button type="button" className="btn small ghost" onClick={() => file.current?.click()}>
          Upload a spreadsheet (.csv)
        </button>
        <button type="button" className="btn small ghost" onClick={() => loadTable("sales.csv", sampleCsv(), SAMPLE_QUERIES)}>
          Try with example sales data
        </button>
        <input
          ref={file}
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            loadTable(f.name.slice(0, 60), (await f.text()).slice(0, MAX_CSV), []);
            e.target.value = "";
          }}
        />
      </div>
      <p className="small muted" style={{ margin: "0 0 8px" }}>
        In Excel or Google Sheets: File → Download → CSV. Small files only (up to 20 KB).
      </p>
      {t.header.length > 0 && (
        <div className="dpreview">
          <div className="small muted">
            {spec.name} · {t.rows.length} rows · first {Math.min(4, t.rows.length)} shown
          </div>
          <div className="dpreview-scroll">
            <table>
              <thead>
                <tr>
                  {t.header.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.rows.slice(0, 4).map((r, i) => (
                  <tr key={i}>
                    {r.map((c, j) => (
                      <td key={j}>{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <details className="dspec-raw">
        <summary className="small muted">Or paste the data as text</summary>
        <textarea rows={5} className="mono" spellCheck={false} placeholder={"date,region,product,units,revenue\n2026-01-02,North,Storage,12,150.00"} value={spec.csv} onChange={(e) => onChange({ ...spec, csv: e.target.value.slice(0, MAX_CSV) })} />
      </details>

      <label>What do you want to know?</label>
      <p className="small muted" style={{ margin: "-4px 0 10px" }}>
        Ask in your own words. Bindr shows how it will check each answer against your spreadsheet before anyone is paid, so a seller that skips rows
        doesn&apos;t get your money.
      </p>
      <div className="askq-list">
        {items.map((it, i) => (
          <div key={it.key} className={`askq ${it.status}`}>
            <div className="askq-row">
              <span className="dq-n mono">{i + 1}</span>
              <input
                value={it.ask}
                maxLength={240}
                disabled={t.header.length === 0}
                placeholder={t.header.length ? suggestions(t)[0] ?? "e.g. What's the total revenue for each store?" : "Upload a spreadsheet first"}
                aria-label={`Question ${i + 1}`}
                onChange={(e) => setAsk(it.key, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault(); // never submit the Room from a question box
                    if (it.q && items.length < 6) add();
                  }
                }}
              />
              <button type="button" className="dq-x" aria-label="Remove question" onClick={() => setItems((cur) => (cur.length > 1 ? cur.filter((x) => x.key !== it.key) : [{ key: ++seq, ask: "", status: "typing" }]))}>
                ×
              </button>
            </div>
            {it.status === "ok" && it.q && (
              <div className="askq-read">
                <span className="askq-tick" aria-hidden>
                  ✓
                </span>
                <span>
                  Bindr will check: <b>{describe({ ...it.q, id: "q" })}</b>
                </span>
                <button type="button" className="askq-edit" onClick={() => patch(it.key, { edit: !it.edit })}>
                  {it.edit ? "Done" : "Not quite? Adjust"}
                </button>
              </div>
            )}
            {it.status === "thinking" && <div className="askq-read muted">Reading your question…</div>}
            {it.status === "unclear" && (
              <div className="askq-read bad">
                <span>{it.why}</span>
                <button type="button" className="askq-edit" onClick={() => patch(it.key, { edit: true, status: "ok", q: { op: "sum", column: numericColumns(t)[0] } })}>
                  Build it instead
                </button>
              </div>
            )}
            {it.edit && it.q && <QueryMenus t={t} q={it.q} onChange={(q) => patch(it.key, { q, status: "ok" })} />}
          </div>
        ))}
      </div>
      {t.header.length > 0 && items.length < 6 && (
        <div className="askq-more">
          {ideas.length > 0 && <span className="small muted">Try:</span>}
          {ideas.map((s) => (
            <button type="button" key={s} className="askq-idea" onClick={() => add(s)}>
              {s}
            </button>
          ))}
          <button type="button" className="askq-idea plus" onClick={() => add()}>
            + Another question
          </button>
        </div>
      )}
      {items.some((i) => i.ask.trim() && i.status === "unclear") && (
        <p className="small" style={{ color: "var(--bad-soft, #f87171)", marginTop: 8 }}>
          Only the {understood} question{understood === 1 ? "" : "s"} with a ✓ will be checked. Rephrase or build the others, or remove them.
        </p>
      )}
    </div>
  );
}

const OPS: { id: Op; label: string }[] = [
  { id: "sum", label: "the total" },
  { id: "average", label: "the average" },
  { id: "max", label: "the biggest" },
  { id: "min", label: "the smallest" },
  { id: "count", label: "how many rows" },
  { id: "top", label: "the top" },
];

/** The exact question, as menus, for adjusting what Bindr understood. */
function QueryMenus({ t, q, onChange }: { t: Table; q: Omit<Query, "id">; onChange: (q: Omit<Query, "id">) => void }) {
  const numeric = numericColumns(t);
  const text = t.header.filter((h) => !numeric.includes(h));
  const set = (p: Partial<Query>) => onChange({ ...q, ...p });
  return (
    <div className="dq dq-sentence askq-menus">
      <span>Show me</span>
      <select value={q.op} onChange={(e) => set({ op: e.target.value as Op, column: q.column ?? numeric[0], label: q.label ?? text[0], n: q.n ?? 3 })} aria-label="What to work out">
        {OPS.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      {q.op === "top" && (
        <>
          <select value={q.n ?? 3} onChange={(e) => set({ n: Number(e.target.value) })} aria-label="How many">
            {[1, 2, 3, 5].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <select value={q.label ?? ""} onChange={(e) => set({ label: e.target.value })} aria-label="Which kind of item">
            {text.map((h) => (
              <option key={h}>{h}</option>
            ))}
          </select>
          <span>ranked by</span>
        </>
      )}
      {q.op !== "count" && (
        <>
          {q.op !== "top" && <span>of</span>}
          <select value={q.column ?? ""} onChange={(e) => set({ column: e.target.value })} aria-label="Which column">
            {numeric.map((h) => (
              <option key={h}>{h}</option>
            ))}
          </select>
        </>
      )}
      {q.op !== "top" && (
        <select value={q.groupBy ?? ""} onChange={(e) => set({ groupBy: e.target.value || undefined })} aria-label="Split by">
          <option value="">overall</option>
          {text.map((h) => (
            <option key={h} value={h}>
              for each {h}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
