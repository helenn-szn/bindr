"use client";
import { useMemo, useRef, useState } from "react";
import { SAMPLE_RECRUIT, personalColumns, table, visibleColumns, type RecruitSpec, type RuleOp } from "@/lib/services/recruit";

const OPS: { id: RuleOp; label: string }[] = [
  { id: "contains", label: "includes" },
  { id: "atLeast", label: "is at least" },
  { id: "atMost", label: "is at most" },
  { id: "is", label: "is exactly" },
];

/** The buyer's side of a recruitment Room: the role, a candidate list and the must-haves. */
export function RecruitEditor({ spec, onChange }: { spec: RecruitSpec; onChange: (s: RecruitSpec) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const t = useMemo(() => table(spec.csv), [spec.csv]);
  const hidden = personalColumns(t);
  const visible = visibleColumns(t);
  const [nice, setNice] = useState("");
  const set = (p: Partial<RecruitSpec>) => onChange({ ...spec, ...p });
  const addNice = () => {
    const v = nice.trim();
    if (v && !spec.niceToHaves.includes(v) && spec.niceToHaves.length < 8) set({ niceToHaves: [...spec.niceToHaves, v] });
    setNice("");
  };

  return (
    <div className="dspec">
      <label htmlFor="rrole">Role</label>
      <input id="rrole" value={spec.role} maxLength={80} placeholder="e.g. Frontend engineer" onChange={(e) => set({ role: e.target.value })} />
      <label htmlFor="rdesc">About the role</label>
      <textarea id="rdesc" rows={3} maxLength={1500} value={spec.description} placeholder="What the person will do, the team, where they'll work." onChange={(e) => set({ description: e.target.value })} />

      <label>Candidates</label>
      <div className="row dspec-tools">
        <button type="button" className="btn small ghost" onClick={() => file.current?.click()}>
          Upload a candidate list (.csv)
        </button>
        <button type="button" className="btn small ghost" onClick={() => onChange(SAMPLE_RECRUIT)}>
          Try with example candidates
        </button>
        <input
          ref={file}
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            set({ csv: (await f.text()).slice(0, 30_000), mustHaves: [] });
            e.target.value = "";
          }}
        />
      </div>
      <p className="small muted" style={{ margin: "0 0 8px" }}>One row per candidate. Export from your spreadsheet or applicant tracker as CSV (up to 60 people).</p>
      {t.header.length > 0 && (
        <div className="dpreview">
          <div className="small muted">
            {t.rows.length} candidates · <span className="hidetag">hidden from sellers</span> columns are never sent to them
          </div>
          <div className="dpreview-scroll">
            <table>
              <thead>
                <tr>
                  <th>id</th>
                  {t.header.map((h) => (
                    <th key={h} className={hidden.includes(h) ? "hiddencol" : ""}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.rows.slice(0, 4).map((r, i) => (
                  <tr key={i}>
                    <td className="mono">C{i + 1}</td>
                    {r.map((c, j) => (
                      <td key={j} className={hidden.includes(t.header[j]) ? "hiddencol" : ""}>
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {hidden.length > 0 && (
            <p className="small muted" style={{ margin: "8px 0 0" }}>
              Sellers see each person as an id (C1, C2…). {hidden.join(", ")} stay with you, and only your browser puts names back on the shortlist.
            </p>
          )}
        </div>
      )}

      <label>Must-haves</label>
      <p className="small muted" style={{ margin: "-4px 0 8px" }}>Every shortlisted person must meet all of these, or the seller isn&apos;t paid.</p>
      <div className="dqs">
        {spec.mustHaves.map((r, i) => (
          <div className="dq dq-sentence" key={i}>
            <select value={r.column} onChange={(e) => set({ mustHaves: spec.mustHaves.map((x, j) => (j === i ? { ...x, column: e.target.value } : x)) })} aria-label="Column">
              {visible.map((h) => (
                <option key={h}>{h}</option>
              ))}
            </select>
            <select value={r.op} onChange={(e) => set({ mustHaves: spec.mustHaves.map((x, j) => (j === i ? { ...x, op: e.target.value as RuleOp } : x)) })} aria-label="Rule">
              {OPS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <input
              className="rvalue"
              value={r.value}
              placeholder={r.op === "contains" ? "React" : r.op === "is" ? "Yes" : "3"}
              onChange={(e) => set({ mustHaves: spec.mustHaves.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })}
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
              aria-label="Value"
            />
            <button type="button" className="dq-x" aria-label="Remove must-have" onClick={() => set({ mustHaves: spec.mustHaves.filter((_, j) => j !== i) })}>
              ×
            </button>
          </div>
        ))}
        {spec.mustHaves.length < 6 && visible.length > 0 && (
          <button type="button" className="addbuyer" onClick={() => set({ mustHaves: [...spec.mustHaves, { column: visible.find((h) => /skill/i.test(h)) ?? visible[0], op: "contains", value: "" }] })}>
            + Add a must-have
          </button>
        )}
      </div>

      <label style={{ marginTop: 14 }}>Nice to have (optional)</label>
      <div className="colorrow">
        {spec.niceToHaves.map((n) => (
          <span key={n} className="colorchip" style={{ paddingLeft: 12 }}>
            <span className="small">{n}</span>
            <button type="button" aria-label={`Remove ${n}`} onClick={() => set({ niceToHaves: spec.niceToHaves.filter((x) => x !== n) })}>
              ×
            </button>
          </span>
        ))}
        <div className="codeadd">
          <input
            value={nice}
            maxLength={30}
            placeholder="e.g. Testing"
            aria-label="Nice to have"
            style={{ width: 120 }}
            onChange={(e) => setNice(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addNice();
              }
            }}
          />
          <button type="button" disabled={!nice.trim()} onClick={addNice}>
            Add
          </button>
        </div>
      </div>

      <label htmlFor="rshort" style={{ marginTop: 14 }}>
        Shortlist size
      </label>
      <select id="rshort" value={spec.shortlist} onChange={(e) => set({ shortlist: Number(e.target.value) })} style={{ maxWidth: 200 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <option key={n} value={n}>
            {n} {n === 1 ? "person" : "people"}
          </option>
        ))}
      </select>
      <p className="small muted" style={{ marginTop: 8 }}>
        Bindr checks the shortlist without AI: everyone on it exists, meets every must-have, appears once, and the reasons don&apos;t mention age, gender, religion or
        similar.
      </p>
    </div>
  );
}
