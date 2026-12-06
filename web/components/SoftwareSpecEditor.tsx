"use client";
import { useRef, useState } from "react";
import { JavaScriptTokens } from "./JavaScriptTokens";
import { SOFTWARE_PRESETS, fnIn, type SoftwareKind, type SoftwareSpec, type Test } from "@/lib/services/software";

type Row = { args: string; expect: string; hidden: boolean };

const toRow = (t: Test): Row => ({ args: JSON.stringify(t.args), expect: JSON.stringify(t.expect), hidden: !!t.hidden });

function parseJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

function parseArgs(s: string): unknown[] | undefined {
  const value = parseJson(s);
  return Array.isArray(value) ? value : undefined;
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

/** The buyer's software brief and JSON test cases. */
export function SoftwareSpecEditor({ kind, spec, onChange }: { kind: SoftwareKind; spec: SoftwareSpec; onChange: (s: SoftwareSpec) => void }) {
  const presets = SOFTWARE_PRESETS.filter((p) => p.kind === kind);
  const api = kind === "api";
  const [rows, setRows] = useState<Row[]>(() => spec.tests.map(toRow));
  const [preset, setPreset] = useState<string>(() => presets.find((p) => p.spec.fn === spec.fn)?.id ?? "custom");
  const [name, setName] = useState("");
  const codePreview = useRef<HTMLPreElement>(null);
  const updateRows = (next: Row[]) => {
    setRows(next);
    const tests = next.flatMap((row) => {
      const args = parseArgs(row.args);
      const expect = parseJson(row.expect);
      return args && expect !== undefined ? [{ args, expect, hidden: row.hidden }] : [];
    });
    onChange({ ...spec, tests: tests.length === next.length ? tests : [] });
  };
  const set = (i: number, row: Partial<Row>) => updateRows(rows.map((current, j) => (j === i ? { ...current, ...row } : current)));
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
  const hiddenCount = rows.filter((r) => r.hidden).length;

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
          <div className="js-editor">
            <pre ref={codePreview} aria-hidden="true"><JavaScriptTokens source={spec.starter ?? ""} />{"\n"}</pre>
          <textarea
            id="starter"
            rows={6}
            wrap="off"
            spellCheck={false}
            maxLength={6000}
            value={spec.starter ?? ""}
            placeholder={"function average(nums) {\n  ...\n}"}
            onChange={(e) => onChange({ ...spec, starter: e.target.value, fn: fnIn(e.target.value) ?? spec.fn })}
            onScroll={(e) => {
              if (codePreview.current) {
                codePreview.current.scrollTop = e.currentTarget.scrollTop;
                codePreview.current.scrollLeft = e.currentTarget.scrollLeft;
              }
            }}
          />
          </div>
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

      <label>Test cases</label>
      <p className="small muted" style={{ margin: "-4px 0 8px" }}>
        Enter arguments as a JSON array, with one item per function parameter. For one array argument, wrap it in another array,
        like <code>[[1, 2, 3]]</code>. Use valid JSON for the expected result, including quotes around strings.
      </p>
      <p className="small muted" style={{ margin: "0 0 8px" }}>
        Sellers see visible tests and must pass every test before payment. Add at least two tests, including one visible test.
      </p>
      <div className="dqs">
        <div className="tq tq-head small muted" aria-hidden>
          <span />
          <span>Arguments JSON</span>
          <span />
          <span>Expected JSON</span>
          <span>Visibility</span>
          <span />
        </div>
        {rows.map((r, i) => {
          const argsError = r.args && !parseArgs(r.args) ? "Arguments must be a valid JSON array." : "";
          const expectedError = r.expect && parseJson(r.expect) === undefined ? "Expected result must be valid JSON." : "";
          const errors = [argsError, expectedError].filter(Boolean).join(" ");
          const errorId = `test-error-${i}`;
          return (
            <div className="dq tq" key={i}>
              <span className="dq-n mono">{i + 1}</span>
              <div className="tq-field tq-args">
                <span className="tq-field-label small muted" aria-hidden>Arguments JSON</span>
                <input
                  required className={argsError ? "invalid" : ""} value={r.args}
                  placeholder={api ? '[{"method":"GET","path":"/"}]' : '["Hello World"]'}
                  onChange={(e) => set(i, { args: e.target.value })}
                  ref={(input) => input?.setCustomValidity(argsError)}
                  aria-label={`Test ${i + 1}: arguments JSON`} aria-invalid={!!argsError}
                  aria-describedby={argsError ? errorId : undefined}
                />
              </div>
              <span className="muted" aria-hidden>→</span>
              <div className="tq-field tq-expected">
                <span className="tq-field-label small muted" aria-hidden>Expected JSON</span>
                <input
                  required className={expectedError ? "invalid" : ""} value={r.expect}
                  placeholder={api ? '{"status":200,"body":{}}' : '"hello-world"'}
                  onChange={(e) => set(i, { expect: e.target.value })}
                  ref={(input) => input?.setCustomValidity(expectedError)}
                  aria-label={`Test ${i + 1}: expected JSON`} aria-invalid={!!expectedError}
                  aria-describedby={expectedError ? errorId : undefined}
                />
              </div>
              <select value={r.hidden ? "hidden" : "visible"} onChange={(e) => set(i, { hidden: e.target.value === "hidden" })} aria-label={`Test ${i + 1}: visibility`}>
                <option value="visible">Visible</option>
                <option value="hidden">Hidden</option>
              </select>
              <button type="button" className="dq-x" aria-label={`Remove test ${i + 1}`} onClick={() => updateRows(rows.filter((_, j) => j !== i))}>
                ×
              </button>
              {errors && <p className="tq-errors small red" id={errorId}>{errors}</p>}
            </div>
          );
        })}
        {rows.length < 12 && (
          <button type="button" className="addbuyer" onClick={() => updateRows([...rows, { args: "", expect: "", hidden: false }])}>
            + Add a test
          </button>
        )}
      </div>
      <p className="small muted" style={{ marginTop: 8 }}>
        {rows.length - hiddenCount} visible, {hiddenCount} hidden
      </p>
    </div>
  );
}
