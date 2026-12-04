"use client";
import type { DesignSpec } from "@/lib/services/design";

const STYLES = ["Flat", "Minimal", "Playful", "Elegant", "Bold", "Geometric", "Retro"];
const SWATCHES = ["#6f4e37", "#f2a541", "#1d3557", "#e63946", "#2a9d8f", "#7c3aed", "#0f172a", "#f8fafc"];

/** The buyer's side of a design Room, in plain words: name, what it's for, colours and a style. */
export function DesignSpecEditor({ spec, onChange }: { spec: DesignSpec; onChange: (s: DesignSpec) => void }) {
  const image = spec.kind === "image";
  const set = (p: Partial<DesignSpec>) => onChange({ ...spec, ...p });
  const style = (spec.style ?? "").toLowerCase();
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
          <span key={i} className="colorchip">
            <input type="color" value={c} aria-label={`Colour ${i + 1}`} onChange={(e) => set({ colors: spec.colors.map((x, j) => (j === i ? e.target.value.toLowerCase() : x)) })} />
            <span className="mono small">{c}</span>
            <button type="button" aria-label="Remove colour" onClick={() => set({ colors: spec.colors.filter((_, j) => j !== i) })}>
              ×
            </button>
          </span>
        ))}
        {spec.colors.length < 5 && (
          <button type="button" className="coloradd" onClick={() => set({ colors: [...spec.colors, SWATCHES.find((s) => !spec.colors.includes(s)) ?? "#888888"] })}>
            + Add a colour
          </button>
        )}
      </div>
      <p className="small muted" style={{ margin: "4px 0 10px" }}>Sellers must use every colour you pick, or they aren&apos;t paid.</p>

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
