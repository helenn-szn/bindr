"use client";
import { useMemo, useRef } from "react";
import { MAX_CSV, SAMPLE_QUERIES, describe, parseCsv, sampleCsv, type DataSpec, type Op, type Query } from "@/lib/services/data";

const OPS: { id: Op; label: string }[] = [
  { id: "sum", label: "Total" },
  { id: "average", label: "Average" },
  { id: "max", label: "Largest" },
  { id: "count", label: "Count rows" },
  { id: "top", label: "Top N" },
];

/** The buyer's side of a data-processing Room: a CSV and up to 6 questions, each of which can be checked exactly. */
export function DataSpecEditor({ spec, onChange }: { spec: DataSpec; onChange: (s: DataSpec) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const t = useMemo(() => parseCsv(spec.csv), [spec.csv]);
  const numeric = t.header.filter((_, i) => t.rows.some((r) => r[i] !== "" && Number.isFinite(Number(r[i].replace(/[, _]/g, "")))));
  const text = t.header.filter((h) => !numeric.includes(h));
  const set = (i: number, q: Partial<Query>) => onChange({ ...spec, queries: spec.queries.map((x, j) => (j === i ? { ...x, ...q } : x)) });
  const nextId = () => `q${Math.max(0, ...spec.queries.map((q) => Number(q.id.slice(1)) || 0)) + 1}`;

  return (
    <div className="dspec">
      <label htmlFor="csv">Dataset (CSV)</label>
      <div className="row dspec-tools">
        <button type="button" className="btn small ghost" onClick={() => onChange({ name: "sales.csv", csv: sampleCsv(), queries: SAMPLE_QUERIES })}>
          Use sample sales data
        </button>
        <button type="button" className="btn small ghost" onClick={() => file.current?.click()}>
          Upload a CSV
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
        {t.header.length > 0 && (
          <span className="muted small mono">
            {spec.name} · {t.rows.length} rows · {t.header.length} columns
          </span>
        )}
      </div>
      <textarea id="csv" rows={5} className="mono" spellCheck={false} placeholder={"date,region,product,units,revenue\n2026-01-02,North,Storage,12,150.00"} value={spec.csv} onChange={(e) => onChange({ ...spec, csv: e.target.value.slice(0, MAX_CSV) })} />

      <label>Questions (each answer is checked exactly before anyone is paid)</label>
      <div className="dqs">
        {spec.queries.map((q, i) => (
          <div className="dq" key={q.id}>
            <span className="dq-n mono">{i + 1}</span>
            <select value={q.op} onChange={(e) => set(i, { op: e.target.value as Op, column: q.column ?? numeric[0], label: q.label ?? text[0], n: q.n ?? 3 })}>
              {OPS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            {q.op === "top" && (
              <>
                <select value={q.n ?? 3} onChange={(e) => set(i, { n: Number(e.target.value) })}>
                  {[1, 2, 3, 5].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
                <select value={q.label ?? ""} onChange={(e) => set(i, { label: e.target.value })}>
                  {t.header.map((h) => (
                    <option key={h}>{h}</option>
                  ))}
                </select>
                <span className="muted small">by</span>
              </>
            )}
            {q.op !== "count" && (
              <select value={q.column ?? ""} onChange={(e) => set(i, { column: e.target.value })}>
                {numeric.map((h) => (
                  <option key={h}>{h}</option>
                ))}
              </select>
            )}
            {q.op !== "top" && (
              <select value={q.groupBy ?? ""} onChange={(e) => set(i, { groupBy: e.target.value || undefined })}>
                <option value="">overall</option>
                {t.header.map((h) => (
                  <option key={h} value={h}>
                    by {h}
                  </option>
                ))}
              </select>
            )}
            <button type="button" className="dq-x" aria-label="Remove question" onClick={() => onChange({ ...spec, queries: spec.queries.filter((_, j) => j !== i) })}>
              ×
            </button>
            <span className="dq-desc small muted">{describe(q)}</span>
          </div>
        ))}
        {spec.queries.length < 6 && t.header.length > 0 && (
          <button type="button" className="addbuyer" onClick={() => onChange({ ...spec, queries: [...spec.queries, { id: nextId(), op: "sum", column: numeric[0], groupBy: text[0] }] })}>
            + Add a question
          </button>
        )}
      </div>
    </div>
  );
}
