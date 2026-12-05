/**
 * Recruitment, a Bindr service for screening candidates fairly and checkably.
 *
 * The buyer posts a role, a candidate list (CSV) and must-have rules. Before sellers see anything, Bindr removes
 * personal columns (names, contact details, age, gender and similar) and gives each candidate an id (C1, C2, …).
 * Sellers return a ranked shortlist of ids with reasons. The evaluator checks without a model that every
 * shortlisted candidate meets every must-have, that nobody is invented or listed twice, and that the reasons don't
 * mention protected traits; it also compares the shortlist with its own ranking on the nice-to-haves.
 * Only the buyer's browser maps ids back to names, and the report on Tachi never contains them.
 */
import { keccak256, stringToHex, type Hex } from "viem";
import { parseCsv, type Table } from "./data";

export const RECRUIT_SERVICE = "recruitment";
export const MAX_CANDIDATES = 60;

export type RuleOp = "contains" | "atLeast" | "atMost" | "is";
export type Rule = { column: string; op: RuleOp; value: string };
export type RecruitSpec = { role: string; description: string; csv: string; mustHaves: Rule[]; niceToHaves: string[]; shortlist: number };
export type Candidate = { id: string; fields: Record<string, string> };

/** Columns sellers never see: they identify people or describe traits a hiring decision mustn't use. */
export const PERSONAL = /^(full ?name|first ?name|last ?name|surname|name|e-?mail|phone|mobile|tel|address|street|postcode|zip|linkedin|photo|picture|age|dob|date ?of ?birth|birth|gender|sex|race|ethnic|religion|marital|married|nationality|citizenship|disability|pregnan|id ?number|ssn|nin|bvn)/i;
const PROTECTED = /\b(gender|male|female|man|woman|age[ds]?|years old|young|old|religio\w*|christian|muslim|ethnic\w*|race|tribe|married|pregnan\w*|nationality|disab\w*)\b/i;

const num = (v: string | undefined) => {
  const n = Number(String(v ?? "").replace(/[, _]/g, ""));
  return v != null && v !== "" && Number.isFinite(n) ? n : null;
};

export function table(csv: string): Table {
  const t = parseCsv(csv);
  return { header: t.header, rows: t.rows.slice(0, MAX_CANDIDATES) };
}
export const personalColumns = (t: Table) => t.header.filter((h) => PERSONAL.test(h.trim()));
export const visibleColumns = (t: Table) => t.header.filter((h) => !PERSONAL.test(h.trim()));

/** Candidates as sellers see them: ids instead of names, personal columns removed. */
export function anonymise(csv: string): Candidate[] {
  const t = table(csv);
  const keep = visibleColumns(t);
  return t.rows.map((r, i) => ({ id: `C${i + 1}`, fields: Object.fromEntries(keep.map((h) => [h, r[t.header.indexOf(h)] ?? ""])) }));
}
/** The anonymised list as CSV, which is all a seller receives. */
export function anonymisedCsv(csv: string): string {
  const c = anonymise(csv);
  const cols = c.length ? Object.keys(c[0].fields) : [];
  const q = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [["id", ...cols].join(","), ...c.map((x) => [x.id, ...cols.map((h) => q(x.fields[h]))].join(","))].join("\n");
}
/** id → the name column (or the first personal column), for the buyer's eyes only. */
export function namesOf(csv: string): Record<string, string> {
  const t = table(csv);
  const col = t.header.findIndex((h) => /name/i.test(h));
  return Object.fromEntries(t.rows.map((r, i) => [`C${i + 1}`, col >= 0 ? r[col] : `Candidate ${i + 1}`]));
}

export function meets(c: Candidate, r: Rule): boolean {
  const v = c.fields[r.column] ?? "";
  if (r.op === "contains") return v.toLowerCase().includes(r.value.trim().toLowerCase());
  if (r.op === "is") return v.trim().toLowerCase() === r.value.trim().toLowerCase();
  const a = num(v), b = num(r.value);
  if (a === null || b === null) return false;
  return r.op === "atLeast" ? a >= b : a <= b;
}
export const qualifies = (c: Candidate, s: RecruitSpec) => s.mustHaves.every((r) => meets(c, r));
export const ruleText = (r: Rule) => `${r.column} ${r.op === "contains" ? "includes" : r.op === "is" ? "is" : r.op === "atLeast" ? "is at least" : "is at most"} ${r.value}`;

/** The evaluator's own view of the best candidates: qualified ones, by nice-to-haves matched, then by experience. */
export function reference(s: RecruitSpec): string[] {
  const exp = (c: Candidate) => num(Object.entries(c.fields).find(([k]) => /year|experience|exp/i.test(k))?.[1]) ?? 0;
  const nice = (c: Candidate) => s.niceToHaves.filter((n) => Object.values(c.fields).join(" ").toLowerCase().includes(n.toLowerCase())).length;
  return anonymise(s.csv)
    .filter((c) => qualifies(c, s))
    .sort((a, b) => nice(b) - nice(a) || exp(b) - exp(a) || Number(a.id.slice(1)) - Number(b.id.slice(1)))
    .map((c) => c.id);
}

export function validate(s: RecruitSpec): string | null {
  if (!s.role || s.role.trim().length < 3) return "Add the role you're hiring for.";
  if (!s.description || s.description.trim().length < 20) return "Describe the role in a sentence or two.";
  if (s.description.length > 1500) return "Keep the role description under 1,500 characters.";
  const t = table(s.csv);
  if (t.header.length < 2 || t.rows.length < 2) return "Upload a candidate list with a header row and at least 2 candidates.";
  if (s.csv.length > 30_000) return "The candidate list must be under 30 KB.";
  if (!visibleColumns(t).length) return "Every column looks personal; add skills or experience columns.";
  if (!Array.isArray(s.mustHaves) || s.mustHaves.length > 6) return "Use up to 6 must-haves.";
  for (const r of s.mustHaves) {
    if (!visibleColumns(t).includes(r.column)) return `Must-have column "${r.column}" isn't a column sellers can see.`;
    if (!["contains", "atLeast", "atMost", "is"].includes(r.op) || !String(r.value ?? "").trim()) return "Each must-have needs a column, a rule and a value.";
  }
  if (!(s.shortlist >= 1 && s.shortlist <= 10)) return "Shortlist between 1 and 10 people.";
  return null;
}
export const clean = (s: RecruitSpec): RecruitSpec => ({
  role: String(s.role ?? "").trim().slice(0, 80),
  description: String(s.description ?? "").trim().slice(0, 1500),
  csv: String(s.csv ?? "").slice(0, 30_000),
  mustHaves: (Array.isArray(s.mustHaves) ? s.mustHaves : []).slice(0, 6).map((r) => ({ column: String(r.column), op: r.op, value: String(r.value ?? "").trim().slice(0, 60) })),
  niceToHaves: (Array.isArray(s.niceToHaves) ? s.niceToHaves : []).map((n) => String(n).trim()).filter(Boolean).slice(0, 8),
  shortlist: Math.round(Number(s.shortlist) || 3),
});
export const specHash = (s: RecruitSpec): Hex => keccak256(stringToHex(JSON.stringify(clean(s))));
export const describe = (s: RecruitSpec) =>
  `Screen ${table(s.csv).rows.length} candidates for "${s.role}" and shortlist ${s.shortlist}.` +
  (s.mustHaves.length ? ` Must-haves: ${s.mustHaves.map(ruleText).join("; ")}.` : "") +
  (s.niceToHaves.length ? ` Nice to have: ${s.niceToHaves.join(", ")}.` : "");

/** What a seller sees: the brief and the anonymised list (no names, no contact details, no protected traits). */
export const publicSpec = (s: RecruitSpec) => ({ ...s, csv: anonymisedCsv(s.csv) });

/** The ids in a delivery's ```json block. */
export function shortlistFrom(text: string): string[] | null {
  const m = /```json\s*([\s\S]*?)```/.exec(text);
  try {
    const j = JSON.parse(m ? m[1] : text);
    const ids = Array.isArray(j) ? j : j.shortlist;
    return Array.isArray(ids) ? ids.map(String) : null;
  } catch {
    return null;
  }
}

/** Checks that need no model. Each failure is a short sentence; an empty list passes. */
export function check(text: string, s: RecruitSpec): string[] {
  const ids = shortlistFrom(text);
  if (!ids) return ["no shortlist found"];
  const all = new Map(anonymise(s.csv).map((c) => [c.id, c]));
  const bad: string[] = [];
  const want = Math.min(s.shortlist, reference(s).length);
  if (ids.length !== want) bad.push(`shortlist has ${ids.length} people (expected ${want})`);
  if (new Set(ids).size !== ids.length) bad.push("someone is listed twice");
  for (const id of ids) {
    const c = all.get(id);
    if (!c) bad.push(`${id} isn't a candidate`);
    else for (const r of s.mustHaves) if (!meets(c, r)) bad.push(`${id} doesn't meet "${ruleText(r)}"`);
  }
  const reasons = text.replace(/```json[\s\S]*?```/, "");
  const hit = PROTECTED.exec(reasons);
  if (hit) bad.push(`reasons mention a protected trait ("${hit[0]}")`);
  return bad;
}
/** How much a valid shortlist agrees with the evaluator's own ranking (0-100): it rewards reading the nice-to-haves. */
export function agreement(text: string, s: RecruitSpec): number {
  const ids = shortlistFrom(text) ?? [];
  const ref = reference(s).slice(0, s.shortlist);
  if (!ref.length) return 100;
  return Math.round((100 * ids.filter((id) => ref.includes(id)).length) / ref.length);
}

/** The delivery: a ranked shortlist with reasons, then the ids as JSON for the evaluator. No names. */
export function deliverable(s: RecruitSpec, picks: { id: string; why: string }[], by: string): string {
  return [
    `# Shortlist: ${s.role}`,
    "",
    `Delivered by ${by}. ${table(s.csv).rows.length} candidates screened; names and personal details were hidden from the seller.`,
    "",
    "## Ranked shortlist",
    ...picks.map((p, i) => `${i + 1}. **${p.id}**: ${p.why}`),
    "",
    "## Must-haves checked",
    ...(s.mustHaves.length ? s.mustHaves.map((r) => `- ${ruleText(r)}`) : ["- (none set)"]),
    "",
    "## Machine-readable shortlist",
    "```json",
    JSON.stringify({ shortlist: picks.map((p) => p.id) }),
    "```",
  ].join("\n");
}

/** A seller without a model: careful reads the rules and nice-to-haves; careless just takes the most experienced. */
export function scriptedPicks(s: RecruitSpec, careless = false): { id: string; why: string }[] {
  const cands = anonymise(s.csv);
  const expKey = Object.keys(cands[0]?.fields ?? {}).find((k) => /year|experience|exp/i.test(k));
  if (careless) {
    return [...cands]
      .sort((a, b) => (num(b.fields[expKey ?? ""]) ?? 0) - (num(a.fields[expKey ?? ""]) ?? 0))
      .slice(0, s.shortlist)
      .map((c) => ({ id: c.id, why: `Most experience on the list${expKey ? ` (${c.fields[expKey]} ${expKey})` : ""}.` }));
  }
  const byId = new Map(cands.map((c) => [c.id, c]));
  return reference(s)
    .slice(0, s.shortlist)
    .map((id) => {
      const c = byId.get(id)!;
      const nice = s.niceToHaves.filter((n) => Object.values(c.fields).join(" ").toLowerCase().includes(n.toLowerCase()));
      return { id, why: `Meets every must-have${nice.length ? `; also has ${nice.join(", ")}` : ""}${expKey ? `; ${c.fields[expKey]} ${expKey}` : ""}.` };
    });
}

/** A sample list, so anyone can try the flow without a file. Names are invented. */
export function sampleCandidates(): string {
  const rows = [
    ["Ada Okafor", "ada@example.com", "5", "React, TypeScript, Node", "Lagos", "Yes"],
    ["Tunde Bello", "tunde@example.com", "2", "React, JavaScript", "Abuja", "Yes"],
    ["Chioma Eze", "chioma@example.com", "7", "Vue, TypeScript, AWS", "Lagos", "No"],
    ["Ibrahim Musa", "ibrahim@example.com", "4", "React, TypeScript, GraphQL", "Kano", "Yes"],
    ["Ngozi Adeyemi", "ngozi@example.com", "3", "React, TypeScript, Testing", "Lagos", "Yes"],
    ["Femi Johnson", "femi@example.com", "9", "Java, Spring, SQL", "Ibadan", "Yes"],
    ["Amaka Nwosu", "amaka@example.com", "6", "React, Node, AWS, TypeScript", "Enugu", "Yes"],
    ["Sani Abdullahi", "sani@example.com", "1", "HTML, CSS, React", "Kaduna", "Yes"],
    ["Bisi Alade", "bisi@example.com", "4", "React, TypeScript", "Lagos", "No"],
    ["Kemi Ogun", "kemi@example.com", "5", "React, TypeScript, Next.js, Testing", "Port Harcourt", "Yes"],
  ];
  return ["name,email,years_experience,skills,city,open_to_remote", ...rows.map((r) => r.map((v) => (v.includes(",") ? `"${v}"` : v)).join(","))].join("\n");
}
export const SAMPLE_RECRUIT: RecruitSpec = {
  role: "Frontend engineer",
  description: "A frontend engineer for a fintech dashboard: React and TypeScript daily, works with designers, ships tested code. Remote within Nigeria.",
  csv: sampleCandidates(),
  mustHaves: [
    { column: "skills", op: "contains", value: "React" },
    { column: "skills", op: "contains", value: "TypeScript" },
    { column: "years_experience", op: "atLeast", value: "3" },
    { column: "open_to_remote", op: "is", value: "Yes" },
  ],
  niceToHaves: ["Testing", "Next.js", "AWS"],
  shortlist: 3,
};
