"use client";
import { LEVELS, SECTIONS, type EduSpec } from "@/lib/services/education";

const IDEAS: Record<EduSpec["kind"], string[]> = {
  summary: ["Does phonics help children learn to read?", "Mother-tongue instruction in early primary school", "Does homework improve results in secondary school?"],
  lesson: ["Fractions with visual models", "Photosynthesis", "Budgeting for young adults"],
};

/** The buyer's side of an educational research Room: topic, level and anything specific. */
export function EducationEditor({ spec, onChange }: { spec: EduSpec; onChange: (s: EduSpec) => void }) {
  const set = (p: Partial<EduSpec>) => onChange({ ...spec, ...p });
  return (
    <div className="dspec">
      <label htmlFor="etopic">{spec.kind === "summary" ? "What do you want to know?" : "What should the lesson teach?"}</label>
      <input
        id="etopic"
        value={spec.topic}
        maxLength={200}
        placeholder={spec.kind === "summary" ? "e.g. Does phonics help children learn to read?" : "e.g. Fractions with visual models"}
        onChange={(e) => set({ topic: e.target.value })}
      />
      <div className="askq-more" style={{ marginTop: 8 }}>
        <span className="small muted">Try:</span>
        {IDEAS[spec.kind].map((t) => (
          <button type="button" key={t} className="askq-idea" onClick={() => set({ topic: t })}>
            {t}
          </button>
        ))}
      </div>

      <label style={{ marginTop: 14 }}>Who is it for?</label>
      <div className="stylechips">
        {LEVELS.map((l) => (
          <button type="button" key={l} className={spec.level === l ? "on" : ""} onClick={() => set({ level: l })}>
            {l}
          </button>
        ))}
      </div>

      <label htmlFor="enotes">Anything specific? (optional)</label>
      <textarea
        id="enotes"
        rows={2}
        maxLength={500}
        value={spec.notes ?? ""}
        placeholder={spec.kind === "summary" ? "e.g. Focus on studies from Africa; I'm writing a policy brief." : "e.g. 40 pupils, no projector, 45 minutes."}
        onChange={(e) => set({ notes: e.target.value })}
      />
      <p className="small muted" style={{ marginTop: 8 }}>
        You&apos;ll get: {SECTIONS[spec.kind].join(" · ")}. Before anyone is paid, Bindr checks every section is there
        {spec.kind === "summary" ? ", with at least 3 dated sources," : ", with 3+ objectives and a 5-question quiz with answers,"} then the evaluator checks it&apos;s
        accurate and right for the level.
      </p>
    </div>
  );
}
