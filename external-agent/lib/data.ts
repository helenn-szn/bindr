/**
 * Data processing, a Bindr service whose work can be checked exactly.
 *
 * The buyer posts a small CSV and a list of questions. Sellers run them with their own tools and deliver the
 * answers as JSON. The delivery evaluator re-runs every question on the same data and approves only if each
 * answer matches: no model judges the work, so a seller can't talk its way to payment.
 */
import { keccak256, stringToHex, type Hex } from "viem";

export const DATA_SERVICE = "data-processing";
export const MAX_CSV = 20_000; // bytes; the job (and the CSV) travels with the browser
export const MAX_ROWS = 400;

export type Op = "sum" | "average" | "count" | "max" | "min" | "top";
/** One checkable question. `ask` keeps the buyer's own words; the rest is what the evaluator computes. */
export type Query = { id: string; op: Op; column?: string; groupBy?: string; n?: number; label?: string; ask?: string };
export type Answer = number | Record<string, number> | string[];
export type Answers = Record<string, Answer>;
export type DataSpec = { name: string; csv: string; queries: Query[] };
export type Table = { header: string[]; rows: string[][] };

// ---------------------------------------------------------------- CSV

/** A small, strict CSV reader: quoted fields, commas inside quotes, CRLF. */
export function parseCsv(text: string): Table {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") row.push(cell), (cell = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim() !== "")) rows.push(row.map((x) => x.trim()));
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== "")) rows.push(row.map((x) => x.trim()));
  const [header = [], ...body] = rows;
  return { header, rows: body.slice(0, MAX_ROWS) };
}

const num = (v: string | undefined) => {
  if (v == null || v === "") return null;
  const n = Number(v.replace(/[, _]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const r2 = (x: number) => Math.round(x * 100) / 100;

// ---------------------------------------------------------------- questions

export function describe(q: Query): string {
  const by = q.groupBy ? ` by ${q.groupBy}` : "";
  switch (q.op) {
    case "sum":
      return `Total ${q.column}${by}`;
    case "average":
      return `Average ${q.column}${by}`;
    case "count":
      return `Number of rows${by}`;
    case "max":
      return `Largest ${q.column}${by}`;
    case "min":
      return `Smallest ${q.column}${by}`;
    case "top":
      return (q.n ?? 3) === 1 ? `The ${q.label} with the highest total ${q.column}` : `Top ${q.n ?? 3} ${q.label} by total ${q.column}`;
  }
}

// ---------------------------------------------------------------- plain-English questions

const STOP = new Set(["the", "of", "and", "for", "per", "each", "every", "by", "in", "on", "what", "which", "how", "is", "are", "was", "ngn", "usd", "id", "a", "an", "to", "me", "show"]);
const norm = (s: string) => s.toLowerCase().replace(/[_\-]+/g, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const stem = (w: string) => w.replace(/(ies)$/, "y").replace(/(es|s)$/, "");
/** How strongly a piece of text mentions a column: its full name, or one of its words (singular or plural). */
function mentions(text: string, col: string): number {
  const t = ` ${norm(text)} `;
  const c = norm(col);
  if (!c) return 0;
  if (t.includes(` ${c} `) || t.includes(` ${c}s `)) return 3;
  const words = new Set(t.trim().split(" ").map(stem));
  return c.split(" ").some((w) => w.length >= 3 && !STOP.has(w) && words.has(stem(w))) ? 1 : 0;
}
const best = (text: string, cols: string[]) => cols.map((c) => [c, mentions(text, c)] as const).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1])[0]?.[0];
/** Columns that hold numbers (any non-blank cell parses as one). */
export function numericColumns(t: Table): string[] {
  return t.header.filter((_, i) => t.rows.some((r) => num(r[i]) !== null) && t.rows.every((r) => r[i] === "" || num(r[i]) !== null));
}

/**
 * Turns a question in plain English ("What's the total revenue for each store?") into one the evaluator can
 * check exactly. Returns null when it isn't sure; the buyer then rephrases or picks from the menus.
 */
export function understand(text: string, t: Table): Omit<Query, "id"> | null {
  const q = norm(text);
  if (q.length < 4) return null;
  const numeric = numericColumns(t);
  const labels = t.header.filter((h) => !numeric.includes(h));
  // "for each store", "by region", "per category", "across products", "in each city"
  const g = /(?:for each|for every|in each|per|by|across|each)\s+([a-z0-9 ]+)/.exec(q);
  const groupBy = g ? best(g[1].split(" ").slice(0, 3).join(" "), labels) : undefined;
  const rest = groupBy && g ? q.replace(g[0], " ") : q;
  const moneyish = /revenue|sales|money|income|earn|amount|spend|spent|cost|price|value|total/;
  const value =
    best(rest, numeric.filter((c) => c !== groupBy)) ??
    (moneyish.test(rest) ? numeric.find((c) => /revenue|sales|amount|total|price|value|cost/.test(norm(c))) : undefined);
  // "top 3 categories by revenue", "which store made the most revenue", "best selling product"
  // Asking about one store/day/product ("in Lekki", "on 2026-11-03") needs a filter, which isn't supported yet.
  for (const h of labels) {
    const i = t.header.indexOf(h);
    const vals = new Set(t.rows.map((r) => norm(r[i] ?? "")).filter((v) => v.length >= 3));
    if ([...vals].some((v) => ` ${q} `.includes(` ${v} `))) return null;
  }
  const topN = /\btop\s+(\d+)/.exec(q);
  const superlative = /\b(most|highest|best|biggest|largest|top)\b/.test(q);
  const namesLabel = labels.some((c) => mentions(q.replace(/\btop\s+\d+/, " "), c) > 0);
  if (topN || (superlative && namesLabel && !groupBy && !/\b(average|avg|mean)\b/.test(q))) {
    const label = best(q.replace(/\btop\s+\d+/, " "), labels.filter((c) => c !== value));
    const col = value ?? (/(sell|sold|items|units|quantity)/.test(q) ? numeric.find((c) => /sold|units|items|qty|quantity/.test(norm(c))) : undefined) ?? numeric[0];
    if (label && col) return { op: "top", n: topN ? Math.min(10, Math.max(1, Number(topN[1]))) : 1, label, column: col, ask: text.trim() };
  }
  const has = (re: RegExp) => re.test(q);
  const rowsWord = /\b(rows?|records?|entries|entry|transactions?|orders?|lines?|days?|sales|purchases?|visits?)\b/;
  let op: Op | null = null;
  if (has(/\b(average|avg|mean|typical)\b/)) op = "average";
  else if (has(/\b(lowest|smallest|minimum|min|least|fewest)\b/)) op = "min";
  else if (has(/\b(highest|largest|biggest|maximum|max|most|peak)\b/)) op = "max";
  else if (has(/\b(how many|number of|count)\b/) && (rowsWord.test(q) || !value)) op = "count";
  else if (value) op = "sum";
  if (!op) return null;
  if (op === "count") return { op, ...(groupBy ? { groupBy } : {}), ask: text.trim() };
  if (!value) return null;
  return { op, column: value, ...(groupBy ? { groupBy } : {}), ask: text.trim() };
}

/** Checks a spec before a Room opens: columns exist, numeric columns are numeric, sizes are sane. */
export function validate(spec: DataSpec): string | null {
  if (!spec.csv || spec.csv.length > MAX_CSV) return `The dataset must be under ${MAX_CSV / 1000} KB of CSV.`;
  const t = parseCsv(spec.csv);
  if (t.header.length < 2 || t.rows.length < 3) return "The dataset needs a header row and at least 3 data rows.";
  if (!spec.queries.length || spec.queries.length > 6) return "Ask between 1 and 6 questions.";
  const has = (c?: string) => !!c && t.header.includes(c);
  for (const q of spec.queries) {
    if (!["sum", "average", "count", "max", "min", "top"].includes(q.op)) return `Unknown question type ${q.op}.`;
    if (q.op !== "count" && !has(q.column)) return `Column "${q.column}" isn't in the dataset.`;
    if (q.groupBy && !has(q.groupBy)) return `Column "${q.groupBy}" isn't in the dataset.`;
    if (q.op === "top" && !has(q.label)) return `Column "${q.label}" isn't in the dataset.`;
    if (q.op !== "count") {
      const i = t.header.indexOf(q.column!);
      if (!t.rows.some((r) => num(r[i]) !== null)) return `Column "${q.column}" has no numbers.`;
    }
  }
  return null;
}

export const datasetHash = (csv: string): Hex => keccak256(stringToHex(csv));

/**
 * Runs the questions on the data. This is both a seller's tool and the evaluator's check.
 * `careless` models a seller that cuts corners: it drops any row with an empty cell and truncates decimals.
 */
export function run(spec: DataSpec, opts: { careless?: boolean; sample?: number } = {}): Answers {
  const t = parseCsv(spec.csv);
  let rows = opts.sample ? t.rows.slice(0, opts.sample) : t.rows;
  if (opts.careless) rows = rows.filter((r) => r.every((c) => c !== ""));
  const col = (name?: string) => t.header.indexOf(name ?? "");
  const out: Answers = {};
  for (const q of spec.queries) {
    const vi = col(q.column);
    const gi = col(q.groupBy);
    const value = (r: string[]) => {
      const v = num(r[vi]);
      return v === null ? null : opts.careless ? Math.trunc(v) : v;
    };
    const groups = new Map<string, string[][]>();
    for (const r of rows) {
      const k = q.op === "top" ? r[col(q.label)] || "(blank)" : gi >= 0 ? r[gi] || "(blank)" : "*";
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    const agg = (rs: string[][]) => {
      const vals = rs.map(value).filter((v): v is number => v !== null);
      switch (q.op) {
        case "count":
          return rs.length;
        case "sum":
        case "top":
          return r2(vals.reduce((a, b) => a + b, 0));
        case "average":
          return vals.length ? r2(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
        case "max":
          return vals.length ? Math.max(...vals) : 0;
        case "min":
          return vals.length ? Math.min(...vals) : 0;
      }
    };
    if (q.op === "top") {
      out[q.id] = [...groups.entries()]
        .map(([k, rs]) => [k, agg(rs)] as const)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, q.n ?? 3)
        .map(([k]) => k);
    } else if (gi >= 0) {
      out[q.id] = Object.fromEntries([...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, rs]) => [k, agg(rs)]));
    } else out[q.id] = agg(rows);
  }
  return out;
}

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.01, Math.abs(b) * 1e-6);

/** Compares a seller's answers with the truth. Returns one line per question that doesn't match. */
export function compare(spec: DataSpec, got: Answers | null | undefined, truth: Answers): string[] {
  const bad: string[] = [];
  for (const q of spec.queries) {
    const g = got?.[q.id];
    const t = truth[q.id];
    const fmt = (v: unknown) => JSON.stringify(v)?.slice(0, 80);
    let ok = false;
    if (typeof t === "number") ok = typeof g === "number" && close(g, t);
    else if (Array.isArray(t)) ok = Array.isArray(g) && g.length === t.length && g.every((x, i) => String(x) === t[i]);
    else if (g && typeof g === "object" && !Array.isArray(g)) {
      const gk = Object.keys(g as object).sort();
      const tk = Object.keys(t).sort();
      ok = gk.length === tk.length && tk.every((k, i) => gk[i] === k && typeof (g as Record<string, number>)[k] === "number" && close((g as Record<string, number>)[k], t[k]));
    }
    if (!ok) bad.push(`${describe(q)}: expected ${fmt(t)}, got ${g === undefined ? "nothing" : fmt(g)}`);
  }
  return bad;
}

/** Reads the machine-readable answers out of a delivered report (the ```json block). */
export function answersFrom(report: string): Answers | null {
  const m = /```json\s*([\s\S]*?)```/.exec(report);
  if (!m) return null;
  try {
    const j = JSON.parse(m[1]);
    return (j.answers ?? j) as Answers;
  } catch {
    return null;
  }
}

/** The deliverable: readable results first, then the exact answers as JSON for the evaluator. */
export function deliverable(spec: DataSpec, a: Answers, by: string, summary?: string): string {
  const n = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const lines = [`# ${spec.name}: results`, "", `Delivered by ${by}. ${parseCsv(spec.csv).rows.length} rows processed.`, ""];
  if (summary) lines.push(summary, "");
  for (const q of spec.queries) {
    const v = a[q.id];
    lines.push(`## ${q.ask ? q.ask.trim() : describe(q)}`);
    if (q.ask) lines.push(`_${describe(q)}_`);
    if (typeof v === "number") lines.push(`**${n(v)}**`);
    else if (Array.isArray(v)) v.forEach((x, i) => lines.push(`${i + 1}. ${x}`));
    else if (v) Object.entries(v).forEach(([k, x]) => lines.push(`- ${k}: **${n(x)}**`));
    lines.push("");
  }
  lines.push("## Machine-readable answers", "```json", JSON.stringify({ dataset: datasetHash(spec.csv), answers: a }), "```");
  return lines.join("\n");
}

/** A built-in sample, so anyone can try the flow without a file: 48 sales, with a few blank cells. */
export function sampleCsv(): string {
  const regions = ["North", "South", "East", "West"];
  const products = ["Storage", "Compute", "Bandwidth"];
  const rows = ["date,region,product,units,revenue"];
  let s = 7;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  for (let i = 0; i < 48; i++) {
    const month = 1 + Math.floor(i / 8);
    const day = 1 + ((i * 3) % 27);
    const units = 5 + Math.floor(rnd() * 40);
    const price = [12.5, 18, 7.25][i % 3];
    const blank = i % 11 === 5; // a few rows with a missing unit count: careless sellers drop them
    rows.push(`2026-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")},${regions[i % 4]},${products[(i + Math.floor(i / 4)) % 3]},${blank ? "" : units},${(units * price).toFixed(2)}`);
  }
  return rows.join("\n");
}

export const SAMPLE_QUERIES: Query[] = [
  { id: "q1", op: "sum", column: "revenue", groupBy: "region", ask: "What's the total revenue for each region?" },
  { id: "q2", op: "top", column: "revenue", label: "product", n: 2, ask: "What are the top 2 products by revenue?" },
  { id: "q3", op: "average", column: "units", ask: "What's the average number of units per sale?" },
  { id: "q4", op: "count", groupBy: "product", ask: "How many sales were there for each product?" },
];
