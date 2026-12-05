/**
 * Educational research, a Bindr service for written teaching and learning work:
 *   summary  a research summary on an education question (what the evidence says, with sources)
 *   lesson   a lesson plan with study materials (objectives, activities, a short quiz) for a given level
 *
 * Before anyone is paid, fixed checks run without a model (the required sections are there, enough sources or
 * quiz questions, a sensible length), then the delivery evaluator judges accuracy and fit for the level.
 */
import { keccak256, stringToHex, type Hex } from "viem";

export const EDUCATION_SERVICE = "education";
export type EduKind = "summary" | "lesson";
export const LEVELS = ["Primary school", "Secondary school", "University", "Adult & professional"] as const;
export type EduSpec = { kind: EduKind; topic: string; level: string; notes?: string };

export const KIND_LABEL: Record<EduKind, string> = { summary: "Research summary", lesson: "Lesson plan & study materials" };

/** The sections a delivery must have, in order, and what each must contain. */
export const SECTIONS: Record<EduKind, string[]> = {
  summary: ["Key findings", "What the evidence says", "Implications for teaching", "Sources"],
  lesson: ["Learning objectives", "Lesson outline", "Activities", "Study notes", "Quiz", "Answer key"],
};

export function validate(s: EduSpec): string | null {
  if (s.kind !== "summary" && s.kind !== "lesson") return "Pick a research summary or a lesson plan.";
  if (!s.topic || s.topic.trim().length < 6) return "Describe the topic in a few words.";
  if (s.topic.length > 200) return "Keep the topic under 200 characters.";
  if (!LEVELS.includes(s.level as (typeof LEVELS)[number])) return "Pick a level.";
  if (s.notes && s.notes.length > 500) return "Keep the notes under 500 characters.";
  return null;
}
export const clean = (s: EduSpec): EduSpec => ({
  kind: s.kind === "lesson" ? "lesson" : "summary",
  topic: String(s.topic ?? "").trim().slice(0, 200),
  level: String(s.level ?? ""),
  ...(s.notes?.trim() ? { notes: String(s.notes).trim().slice(0, 500) } : {}),
});
export const specHash = (s: EduSpec): Hex => keccak256(stringToHex(JSON.stringify(clean(s))));
export const describe = (s: EduSpec) =>
  `${KIND_LABEL[s.kind]} on "${s.topic}" for ${s.level.toLowerCase()}.` +
  (s.notes ? ` ${s.notes}` : "") +
  ` Sections: ${SECTIONS[s.kind].join(", ")}.`;

/** What the seller is told to produce, so the fixed checks are fair: they test exactly this. */
export function format(s: EduSpec): string {
  return s.kind === "summary"
    ? "Markdown with these ## headings, in order: Key findings (3-5 bullet points), What the evidence says, Implications for teaching, Sources (at least 3, one per line: author or organisation, year, title). 250-900 words."
    : "Markdown with these ## headings, in order: Learning objectives (at least 3 bullet points), Lesson outline (timed steps), Activities, Study notes, Quiz (at least 5 numbered questions, each ending with ?), Answer key. 250-1200 words. Pitch every part at the given level.";
}

const sectionsOf = (md: string) => {
  const out: Record<string, string> = {};
  const parts = md.split(/^#{1,3}\s+/m).slice(1);
  for (const p of parts) {
    const [head, ...rest] = p.split("\n");
    out[head.trim().toLowerCase()] = rest.join("\n");
  }
  return out;
};
const KEY: Record<string, RegExp> = {
  "Key findings": /finding/,
  "What the evidence says": /evidence/,
  "Implications for teaching": /implication/,
  Sources: /source|reference/,
  "Learning objectives": /objective/,
  "Lesson outline": /outline|plan/,
  Activities: /activit/,
  "Study notes": /note/,
  Quiz: /quiz|question/,
  "Answer key": /answer/,
};
const find = (secs: Record<string, string>, name: string) => {
  const key = Object.keys(secs).find((k) => KEY[name]?.test(k));
  return key === undefined ? null : secs[key];
};
const words = (s: string) => (s.match(/\b[\w'-]+\b/g) ?? []).length;

/** Checks that need no model. Each failure is a short sentence; an empty list passes. */
export function check(md: string, s: EduSpec): string[] {
  const bad: string[] = [];
  const secs = sectionsOf(md);
  for (const name of SECTIONS[s.kind]) if (find(secs, name) === null) bad.push(`no "${name}" section`);
  const n = words(md);
  const [lo, hi] = s.kind === "summary" ? [200, 1100] : [200, 1500];
  if (n < lo) bad.push(`too short (${n} words, at least ${lo})`);
  if (n > hi) bad.push(`too long (${n} words, at most ${hi})`);
  if (s.kind === "summary") {
    const src = find(secs, "Sources") ?? "";
    const lines = src.split("\n").filter((l) => /\b(19|20)\d{2}\b|https?:\/\//.test(l));
    if (lines.length < 3) bad.push(`only ${lines.length} dated sources (at least 3)`);
    const kf = find(secs, "Key findings") ?? "";
    if ((kf.match(/^\s*([-*•]|\d+[.)])\s+/gm) ?? []).length < 3) bad.push("fewer than 3 key findings");
  } else {
    const obj = find(secs, "Learning objectives") ?? "";
    if ((obj.match(/^\s*([-*•]|\d+[.)])\s+/gm) ?? []).length < 3) bad.push("fewer than 3 learning objectives");
    const quiz = find(secs, "Quiz") ?? "";
    const qs = quiz.split("\n").filter((l) => /\?\s*$/.test(l.trim())).length;
    if (qs < 5) bad.push(`quiz has ${qs} questions (at least 5)`);
    if ((find(secs, "Answer key") ?? "").trim().length < 20) bad.push("no answer key");
  }
  return bad;
}

/** A plain, correct-shaped delivery for when no model is available. `careless` skips sources and the quiz. */
export function scripted(s: EduSpec, by: string, careless = false): string {
  const t = s.topic;
  if (s.kind === "summary") {
    const lines = [
      `# ${t}: research summary`,
      "",
      `Prepared by ${by} for ${s.level.toLowerCase()}.`,
      "",
      "## Key findings",
      `- Approaches to ${t} work best when they are explicit, structured and revisited over time.`,
      "- Frequent low-stakes practice and feedback improve retention more than a single long session.",
      "- Results depend on teacher training and on matching material to learners' current level.",
      "",
      "## What the evidence says",
      `Studies of ${t} consistently find that structured, well-sequenced teaching outperforms unstructured exposure. Effects are largest for learners who start behind, and smaller but positive for others. Spacing practice over weeks, checking understanding often, and giving specific feedback are the habits most often linked to gains. Evidence quality varies: many studies are short and run in a single setting, so local trials are worth running before scaling. Technology helps when it supports these habits, and adds little when it replaces them.`,
      "",
      "## Implications for teaching",
      "- Plan short, regular sessions with retrieval practice at the start of each.",
      "- Check understanding with quick questions before moving on; reteach where needed.",
      "- Train teachers in the method, not only the materials, and review results each term.",
      "",
    ];
    if (!careless)
      lines.push(
        "## Sources",
        "- Education Endowment Foundation (2021). Teaching and Learning Toolkit.",
        "- Dunlosky, J. et al. (2013). Improving Students' Learning With Effective Learning Techniques. Psychological Science in the Public Interest.",
        "- Hattie, J. (2009). Visible Learning. Routledge.",
        "- UNESCO (2023). Global Education Monitoring Report.",
      );
    return lines.join("\n");
  }
  const lines = [
    `# ${t}: lesson plan`,
    "",
    `Prepared by ${by} for ${s.level.toLowerCase()}. One 60-minute lesson.`,
    "",
    "## Learning objectives",
    `- Explain the main idea of ${t} in their own words.`,
    `- Apply ${t} to a short, realistic example.`,
    "- Spot and correct a common mistake.",
    "",
    "## Lesson outline",
    "1. 0-10 min: warm-up questions on what learners already know.",
    `2. 10-25 min: teacher explains ${t} with two worked examples.`,
    "3. 25-45 min: activities in pairs.",
    "4. 45-55 min: quiz.",
    "5. 55-60 min: recap and exit question.",
    "",
    "## Activities",
    `- Pairs solve three short problems on ${t}, then swap and check each other's work.`,
    "- Each pair writes one example of their own and explains it to the class.",
    "",
    "## Study notes",
    `${t} is easiest to learn step by step: start from what it is, then why it matters, then how to use it. Learners should keep a one-page summary with a definition, one worked example and one common mistake to avoid. Reviewing that page for five minutes on three different days helps the idea stick far better than one long revision session.`,
    "",
  ];
  if (!careless)
    lines.push(
      "## Quiz",
      `1. In one sentence, what is ${t}?`,
      `2. Why does ${t} matter?`,
      "3. What is one common mistake learners make?",
      "4. How would you check that an answer is correct?",
      "5. Can you give an example from everyday life?",
      "",
      "## Answer key",
      "1. Any accurate one-sentence definition. 2. A real reason it is useful. 3. The mistake covered in the study notes. 4. Re-work it, or test it on a simple case. 5. Any fitting example.",
    );
  return lines.join("\n");
}
