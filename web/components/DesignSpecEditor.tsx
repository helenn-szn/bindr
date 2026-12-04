"use client";
import { useState } from "react";
import type { DesignSpec } from "@/lib/services/design";

const STYLES = ["Flat", "Minimal", "Playful", "Elegant", "Bold", "Geometric", "Retro"];
/** "#1d3557", "1d3557", "#abc" or "abc" → "#1d3557" / "#aabbcc"; anything else → null. */
export function hexOf(t: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(t.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return `#${h.toLowerCase()}`;
}

/** One colour: a swatch that opens the picker, and its code, which can be typed over. */
function ColorChip({ value, index, onChange, onRemove }: { value: string; index: number; onChange: (c: string) => void; onRemove: () => void }) {
  const [text, setText] = useState(value);
  const [prev, setPrev] = useState(value);
  if (value !== prev) {
    setPrev(value);
    setText(value);
  }
  const ok = hexOf(text) !== null;
  return (
    <span className={`colorchip ${ok ? "" : "bad"}`}>
      <input type="color" value={value} aria-label={`Colour ${index + 1}: pick`} onChange={(e) => onChange(e.target.value.toLowerCase())} />
      <input
        className="mono colorcode"
        value={text}
        maxLength={7}
        spellCheck={false}
        aria-label={`Colour ${index + 1}: code`}
        onChange={(e) => {
          setText(e.target.value);
          const h = hexOf(e.target.value);
          if (h) onChange(h);
        }}
        onBlur={() => setText(value)}
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
      />
      <button type="button" aria-label="Remove colour" onClick={onRemove}>
        ×
      </button>
    </span>
  );
}

const SWATCHES = ["#6f4e37", "#f2a541", "#1d3557", "#e63946", "#2a9d8f", "#7c3aed", "#0f172a", "#f8fafc"];

/** The buyer's side of a design Room, in plain words: name, what it's for, colours and a style. */
export function DesignSpecEditor({ spec, onChange }: { spec: DesignSpec; onChange: (s: DesignSpec) => void }) {
  const image = spec.kind === "image";
  const set = (p: Partial<DesignSpec>) => onChange({ ...spec, ...p });
  const style = (spec.style ?? "").toLowerCase();
  const [code, setCode] = useState("");
  const addCode = () => {
    const h = hexOf(code);
    if (!h) return;
    if (!spec.colors.includes(h)) set({ colors: [...spec.colors, h] });
    setCode("");
  };
  return (
    <div className="dspec">
      <label htmlFor="dname">{image ? "Give the image a title" : "Brand or business name"}</label>
      <input id="dname" value={spec.name} maxLength={40} placeholder={image ? "e.g. Lagos at sunset" : "e.g. Lagos Bean Co."} onChange={(e) => set({ name: e.target.value })} />

      <label htmlFor="dbrief">{image ? "Describe the picture" : spec.kind === "brand" ? "What's the business and how should it feel?" : "What's it for and how should it feel?"}</label>
      <textarea
        id="dbrief"
        rows={3}
        maxLength={600}
        value={spec.brief}
        placeholder={image ? "e.g. A calm sunset over the lagoon, low hills, a big warm sun. No text." : "e.g. A small coffee roaster. Warm, friendly and simple enough to print on a cup."}
        onChange={(e) => set({ brief: e.target.value })}
      />

      <label>Colours {spec.colors.length ? `(${spec.colors.length} of 5)` : "(optional)"}</label>
      <div className="colorrow">
        {spec.colors.map((c, i) => (
          <ColorChip
            key={i}
            index={i}
            value={c}
            onChange={(v) => set({ colors: spec.colors.map((x, j) => (j === i ? v : x)) })}
            onRemove={() => set({ colors: spec.colors.filter((_, j) => j !== i) })}
          />
        ))}
        {spec.colors.length < 5 && (
          <>
            <button type="button" className="coloradd" onClick={() => set({ colors: [...spec.colors, SWATCHES.find((s) => !spec.colors.includes(s)) ?? "#888888"] })}>
              + Pick a colour
            </button>
            <div className={`codeadd ${code && !hexOf(code) ? "bad" : ""}`}>
              <span className="codeadd-dot" style={{ background: hexOf(code) ?? "transparent" }} />
              <input className="mono" value={code} maxLength={7} spellCheck={false} placeholder="#1d3557" aria-label="Colour code" onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault(); // never submit the Room form from here
                  addCode();
                }
              }} />
              <button type="button" disabled={!hexOf(code)} onClick={addCode}>
                Add
              </button>
            </div>
          </>
        )}
      </div>
      <p className="small muted" style={{ margin: "6px 0 10px" }}>
        Pick a colour, or type its code (like #1d3557 from your brand guide). Sellers must use every colour, or they aren&apos;t paid.
      </p>

      <label>Style</label>
      <div className="stylechips">
        {STYLES.map((s) => (
          <button type="button" key={s} className={style === s.toLowerCase() ? "on" : ""} onClick={() => set({ style: style === s.toLowerCase() ? undefined : s.toLowerCase() })}>
            {s}
          </button>
        ))}
      </div>

      {!image && (
        <label className="checkline">
          <input type="checkbox" checked={spec.showName} onChange={(e) => set({ showName: e.target.checked })} />
          <span>The {spec.kind === "brand" ? "logo" : "design"} must show the name &ldquo;{spec.name || "…"}&rdquo;</span>
        </label>
      )}
      <p className="small muted" style={{ marginTop: 8 }}>
        Delivered as a vector file (SVG): sharp at any size, downloadable as SVG or PNG. Before anyone is paid, Bindr checks it&apos;s a safe, self-contained file
        that follows your brief.
      </p>
    </div>
  );
}
