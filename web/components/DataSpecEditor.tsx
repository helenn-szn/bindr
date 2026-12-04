"use client";
import { useMemo, useRef } from "react";
import { MAX_CSV, SAMPLE_QUERIES, parseCsv, sampleCsv, type DataSpec, type Op, type Query } from "@/lib/services/data";

const OPS: { id: Op; label: string }[] = [
  { id: "sum", label: "the total" },
  { id: "average", label: "the average" },
  { id: "max", label: "the biggest" },
  { id: "count", label: "how many rows" },
  { id: "top", label: "the top" },
];

/** The buyer's side of a data-processing Room, in plain words: a spreadsheet and questions about it. */
export function DataSpecEditor({ spec, onChange }: { spec: DataSpec; onChange: (s: DataSpec) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const t = useMemo(() => parseCsv(spec.csv), [spec.csv]);
  const numeric = t.header.filter((_, i) => t.rows.some((r) => r[i] !== "" && Number.isFinite(Number(r[i].replace(/[, _]/g, "")))));
  const text = t.header.filter((h) => !numeric.includes(h));
  const set = (i: number, q: Partial<Query>) => onChange({ ...spec, queries: spec.queries.map((x, j) => (j === i ? { ...x, ...q } : x)) });
  const nextId = () => `q${Math.max(0, ...spec.queries.map((q) => Number(q.id.slice(1)) || 0)) + 1}`;

  return (
    <div className="dspec">
      <label>Your spreadsheet</label>
      <div className="row dspec-tools">
        <button type="button" className="btn small ghost" onClick={() => file.current?.click()}>
          Upload a spreadsheet (.csv)
        </button>
        <button type="button" className="btn small ghost" onClick={() => onChange({ name: "sales.csv", csv: sampleCsv(), queries: SAMPLE_QUERIES })}>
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
            const csv = (await f.text()).slice(0, MAX_CSV);
            onChange({ name: f.name.slice(0, 60), csv, queries: [] });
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
      <p className="small muted" style={{ margin: "-4px 0 8px" }}>
        Each answer is checked against your spreadsheet before anyone is paid, so a seller that skips rows doesn&apos;t get your money.
      </p>
      <div className="dqs">
        {spec.queries.map((q, i) => (
          <div className="dq dq-sentence" key={q.id}>
            <span className="dq-n mono">{i + 1}</span>
            <span>Show me</span>
            <select value={q.op} onChange={(e) => set(i, { op: e.target.value as Op, column: q.column ?? numeric[0], label: q.label ?? text[0], n: q.n ?? 3 })} aria-label="What to work out">
              {OPS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            {q.op === "top" && (
              <>
                <select value={q.n ?? 3} onChange={(e) => set(i, { n: Number(e.target.value) })} aria-label="How many">
                  {[1, 2, 3, 5].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
                <select value={q.label ?? ""} onChange={(e) => set(i, { label: e.target.value })} aria-label="Which kind of item">
                  {t.header.map((h) => (
                    <option key={h}>{h}</option>
                  ))}
                </select>
                <span>ranked by</span>
              </>
            )}
            {q.op !== "count" && (
              <>
                {q.op !== "top" && <span>of</span>}
                <select value={q.column ?? ""} onChange={(e) => set(i, { column: e.target.value })} aria-label="Which column">
                  {numeric.map((h) => (
                    <option key={h}>{h}</option>
                  ))}
                </select>
              </>
            )}
            {q.op !== "top" && (
              <select value={q.groupBy ?? ""} onChange={(e) => set(i, { groupBy: e.target.value || undefined })} aria-label="Split by">
                <option value="">overall</option>
                {t.header.map((h) => (
                  <option key={h} value={h}>
                    for each {h}
                  </option>
                ))}
              </select>
            )}
            <button type="button" className="dq-x" aria-label="Remove question" onClick={() => onChange({ ...spec, queries: spec.queries.filter((_, j) => j !== i) })}>
              ×
            </button>
          </div>
        ))}
        {spec.queries.length < 6 && t.header.length > 0 && (
          <button type="button" className="addbuyer" onClick={() => onChange({ ...spec, queries: [...spec.queries, { id: nextId(), op: "sum", column: numeric[0], groupBy: text[0] }] })}>
            + Ask another question
          </button>
        )}
        {t.header.length === 0 && <p className="small muted">Upload a spreadsheet or try the example to start asking questions.</p>}
      </div>
    </div>
  );
}
