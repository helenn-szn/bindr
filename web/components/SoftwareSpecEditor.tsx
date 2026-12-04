"use client";
import { useEffect, useState } from "react";
import { SOFTWARE_PRESETS, fnIn, type SoftwareKind, type SoftwareSpec, type Test } from "@/lib/services/software";

type Row = { args: string; expect: string; hidden: boolean };

/** Plain text stays plain; only values that would read as something else (numbers, true, lists) get quotes. */
function showVal(v: unknown): string {
  if (typeof v === "string") {
    try {
      JSON.parse(v);
      return JSON.stringify(v); // "123" or "true" as text needs its quotes
    } catch {
      return v;
    }
  }
  return JSON.stringify(v);
}
const toRow = (t: Test): Row => ({ args: t.args.length === 1 ? showVal(t.args[0]) : JSON.stringify(t.args).slice(1, -1), expect: showVal(t.expect), hidden: !!t.hidden });
/** Anything typed is one text input unless it reads as a value or a list of values ("a", 2). */
function parseArgs(s: string): unknown[] {
  try {
    const v = JSON.parse(`[${s}]`);
    if (Array.isArray(v) && s.trim()) return v;
  } catch {}
  return [s];
}
function parseValue(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}
const fnFrom = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .trim()
    .split(/\s+/)
    .slice(0, 4)
    .map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w))
    .join("")
    .replace(/^\d+/, "") || "solve";

/** The buyer's side of a software Room, in plain words: what the tool should do and examples of right answers. */
export function SoftwareSpecEditor({ kind, spec, onChange }: { kind: SoftwareKind; spec: SoftwareSpec; onChange: (s: SoftwareSpec) => void }) {
  const presets = SOFTWARE_PRESETS.filter((p) => p.kind === kind);
  const api = kind === "api";
  const [rows, setRows] = useState<Row[]>(() => spec.tests.map(toRow));
  const [preset, setPreset] = useState<string>(() => presets.find((p) => p.spec.fn === spec.fn)?.id ?? "custom");
  const [name, setName] = useState("");
  useEffect(() => {
    onChange({ ...spec, tests: rows.map((r) => ({ args: parseArgs(r.args), expect: parseValue(r.expect), hidden: r.hidden })) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);
  const set = (i: number, r: Partial<Row>) => setRows((cur) => cur.map((x, j) => (j === i ? { ...x, ...r } : x)));
  const pick = (id: string) => {
    setPreset(id);
    const p = presets.find((x) => x.id === id);
    if (p) {
      setRows(p.spec.tests.map(toRow));
      onChange(p.spec);
    } else {
      setName("");
      setRows([{ args: "", expect: "", hidden: false }]);
      onChange({ kind, fn: api ? "handle" : "solve", description: "", tests: [], ...(kind === "debug" ? { starter: "" } : {}) });
    }
  };
  const secret = rows.filter((r) => r.hidden).length;

  return (
    <div className="dspec">
      <label>{kind === "debug" ? "Which code needs fixing?" : api ? "Which API do you need?" : "What should the code do?"}</label>
      <div className="presetpick">
        {presets.map((p) => (
          <button type="button" key={p.id} className={preset === p.id ? "on" : ""} onClick={() => pick(p.id)}>
            <strong>{p.title}</strong>
            <span className="small muted">{p.blurb}</span>
          </button>
        ))}
        <button type="button" className={preset === "custom" ? "on" : ""} onClick={() => pick("custom")}>
          <strong>{kind === "debug" ? "My own code" : "Something else"}</strong>
          <span className="small muted">{kind === "debug" ? "Paste the code that gives wrong answers" : api ? "Describe your own endpoint" : "Describe your own small tool"}</span>
        </button>
      </div>

      {kind === "debug" && (
        <>
          <label htmlFor="starter">The code that has bugs</label>
          <textarea
            id="starter"
            rows={6}
            className="mono"
            spellCheck={false}
            maxLength={6000}
            value={spec.starter ?? ""}
            placeholder={"function average(nums) {\n  ...\n}"}
            onChange={(e) => onChange({ ...spec, starter: e.target.value, fn: fnIn(e.target.value) ?? spec.fn })}
          />
          <p className="small muted" style={{ margin: "-4px 0 8px" }}>JavaScript. Sellers send back a fixed version of {spec.fn ? <code>{spec.fn}</code> : "it"}.</p>
        </>
      )}
      {preset === "custom" && kind === "generate" && (
        <>
          <label htmlFor="swname">Give it a short name</label>
          <input
            id="swname"
            value={name}
            maxLength={40}
            placeholder="e.g. Price formatter"
            onChange={(e) => {
              setName(e.target.value);
              onChange({ ...spec, fn: fnFrom(e.target.value) });
            }}
          />
        </>
      )}
      <label htmlFor="desc">{kind === "debug" ? "What should it do when it works?" : api ? "What should the endpoint do?" : "Describe it in plain words"}</label>
      <textarea
        id="desc"
        rows={3}
        maxLength={800}
        value={spec.description}
        placeholder="e.g. Turn a number into a price with two decimals and a dollar sign, so 5 becomes $5.00."
        onChange={(e) => onChange({ ...spec, description: e.target.value })}
      />

      <label>Examples of right answers</label>
      <p className="small muted" style={{ margin: "-4px 0 8px" }}>
        Sellers&apos; code must get every example right before anyone is paid. Mark a few as <strong>secret</strong>: sellers never see those, so they can&apos;t
        fake it by memorising the answers.
      </p>
      <div className="dqs">
        <div className="tq tq-head small muted" aria-hidden>
          <span />
          <span>{api ? "If it gets this request…" : "If you give it…"}</span>
          <span />
          <span>{api ? "it should answer…" : "it should give back…"}</span>
          <span />
          <span />
        </div>
        {rows.map((r, i) => (
          <div className="dq tq" key={i}>
            <span className="dq-n mono">{i + 1}</span>
            <input className={api ? "mono" : ""} value={r.args} placeholder={api ? '{"method":"GET","path":"/"}' : "Hello World"} onChange={(e) => set(i, { args: e.target.value })} aria-label={`Example ${i + 1}: what you give it`} />
            <span className="muted">→</span>
            <input className={api ? "mono" : ""} value={r.expect} placeholder={api ? '{"status":200,"body":{}}' : r.args ? "(nothing / empty)" : "hello-world"} onChange={(e) => set(i, { expect: e.target.value })} aria-label={`Example ${i + 1}: what it should give back`} />
            <button type="button" className={`tq-hide ${r.hidden ? "on" : ""}`} onClick={() => set(i, { hidden: !r.hidden })} aria-pressed={r.hidden} title="Secret examples are never shown to sellers">
              {r.hidden ? "🔒 secret" : "shown"}
            </button>
            <button type="button" className="dq-x" aria-label="Remove example" onClick={() => setRows((cur) => cur.filter((_, j) => j !== i))}>
              ×
            </button>
          </div>
        ))}
        {rows.length < 12 && (
          <button type="button" className="addbuyer" onClick={() => setRows((cur) => [...cur, { args: "", expect: "", hidden: false }])}>
            + Add an example
          </button>
        )}
      </div>
      <p className="small muted" style={{ marginTop: 8 }}>
        {rows.length} examples, {secret} secret. {secret === 0 && rows.length > 2 ? "Tip: make one or two secret. " : ""}Sellers write the tool; Bindr runs it in a locked box
        (no internet, no files) to check it.
      </p>
    </div>
  );
}
