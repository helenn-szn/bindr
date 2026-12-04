"use client";
import { useEffect, useState } from "react";
import { SAMPLE_SOFTWARE, type SoftwareSpec, type Test } from "@/lib/services/software";

type Row = { args: string; expect: string; hidden: boolean };
const show = (v: unknown) => JSON.stringify(v);
const toRow = (t: Test): Row => ({ args: JSON.stringify(t.args).slice(1, -1), expect: show(t.expect), hidden: !!t.hidden });
/** Lenient: `"Hello", 2` and `["Hello", 2]` both mean two arguments; a bare word is a string. */
function parseArgs(s: string): unknown[] | null {
  for (const c of [`[${s}]`, s]) {
    try {
      const v = JSON.parse(c);
      if (Array.isArray(v)) return c === s ? v : v;
    } catch {}
  }
  return null;
}
function parseValue(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

/** The buyer's side of a software Room: the function to write, and tests, some of them hidden from sellers. */
export function SoftwareSpecEditor({ spec, onChange }: { spec: SoftwareSpec; onChange: (s: SoftwareSpec) => void }) {
  const [rows, setRows] = useState<Row[]>(() => spec.tests.map(toRow));
  useEffect(() => {
    onChange({ ...spec, tests: rows.map((r) => ({ args: parseArgs(r.args) ?? [], expect: parseValue(r.expect), hidden: r.hidden })) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);
  const set = (i: number, r: Partial<Row>) => setRows((cur) => cur.map((x, j) => (j === i ? { ...x, ...r } : x)));

  return (
    <div className="dspec">
      <label htmlFor="fn">Function to write</label>
      <div className="row dspec-tools">
        <button
          type="button"
          className="btn small ghost"
          onClick={() => {
            setRows(SAMPLE_SOFTWARE.tests.map(toRow));
            onChange(SAMPLE_SOFTWARE);
          }}
        >
          Use the sample (slugify)
        </button>
        <span className="muted small">Sellers write it in JavaScript. It runs in a locked sandbox: no network, no files.</span>
      </div>
      <input id="fn" className="mono" value={spec.fn} maxLength={40} placeholder="slugify" onChange={(e) => onChange({ ...spec, fn: e.target.value.replace(/[^\w$]/g, "") })} />
      <label htmlFor="desc">What it should do</label>
      <textarea id="desc" rows={3} maxLength={800} value={spec.description} placeholder="Turn a title into a URL slug: lowercase, hyphens between words, no symbols." onChange={(e) => onChange({ ...spec, description: e.target.value })} />

      <label>Tests (hidden ones are never shown to sellers, so they can&apos;t just hard-code the answers)</label>
      <div className="dqs">
        {rows.map((r, i) => {
          const bad = parseArgs(r.args) === null;
          return (
            <div className="dq tq" key={i}>
              <span className="dq-n mono">{i + 1}</span>
              <span className="mono small muted">{spec.fn || "fn"}(</span>
              <input className={`mono ${bad ? "invalid" : ""}`} value={r.args} placeholder={'"Hello World"'} onChange={(e) => set(i, { args: e.target.value })} aria-label={`Test ${i + 1} arguments`} />
              <span className="mono small muted">) →</span>
              <input className="mono" value={r.expect} placeholder={'"hello-world"'} onChange={(e) => set(i, { expect: e.target.value })} aria-label={`Test ${i + 1} expected result`} />
              <button type="button" className={`tq-hide ${r.hidden ? "on" : ""}`} onClick={() => set(i, { hidden: !r.hidden })} aria-pressed={r.hidden}>
                {r.hidden ? "hidden" : "visible"}
              </button>
              <button type="button" className="dq-x" aria-label="Remove test" onClick={() => setRows((cur) => cur.filter((_, j) => j !== i))}>
                ×
              </button>
            </div>
          );
        })}
        {rows.length < 12 && (
          <button type="button" className="addbuyer" onClick={() => setRows((cur) => [...cur, { args: "", expect: "", hidden: false }])}>
            + Add a test
          </button>
        )}
      </div>
    </div>
  );
}
