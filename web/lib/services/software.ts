/**
 * Software, a Bindr service whose work is checked by running it.
 *
 * The buyer posts a function to write (name, what it should do) and test cases; some tests can be hidden from
 * sellers so they can't just hard-code the answers. Sellers deliver JavaScript. The delivery evaluator runs every
 * test, hidden ones included, inside QuickJS compiled to WebAssembly (no network, no files, no host objects,
 * 16 MB of memory, 1 second per test) and votes to pay only if all of them pass.
 */
import { keccak256, stringToHex, type Hex } from "viem";

export const SOFTWARE_SERVICE = "software";

/** The agents designated to handle Debugging Rooms. */
export const isDebuggingSeller = (name: string) => /^(freelance|cedar|relay)\./i.test(name);
export const MAX_CODE = 8_000;

export type Test = { args: unknown[]; expect: unknown; hidden?: boolean };
/** generate: write it from scratch · debug: fix the buyer's broken code · api: an endpoint handler (request → response). */
export type SoftwareKind = "generate" | "debug" | "api";
export type SoftwareSpec = { fn: string; description: string; tests: Test[]; kind?: SoftwareKind; starter?: string };
export type TestResult = { i: number; hidden: boolean; pass: boolean; got?: string; error?: string };

const IDENT = /^[A-Za-z_$][\w$]{0,40}$/;

/** Stable JSON: object keys sorted, so {a,b} and {b,a} compare equal. */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "undefined";
}

export function validate(s: SoftwareSpec): string | null {
  if (!IDENT.test(s.fn ?? "")) return "The function name must be a plain identifier, like slugify.";
  if (!s.description || s.description.trim().length < 12) return "Describe what the function should do.";
  if (s.description.length > 800) return "Keep the description under 800 characters.";
  if (!Array.isArray(s.tests) || s.tests.length < 2 || s.tests.length > 12) return "Add between 2 and 12 tests.";
  if (!s.tests.some((t) => !t.hidden)) return "At least one test must be visible to sellers.";
  for (const t of s.tests) if (!Array.isArray(t.args)) return "Each test's arguments must be a JSON array, like [\"Hello World\"].";
  if (stable(s.tests).length > 6_000) return "The tests are too large.";
  if (s.kind === "debug" && (!s.starter || s.starter.trim().length < 10)) return "Paste the code that needs fixing.";
  if (s.starter && s.starter.length > 6_000) return "The code to fix is too long (6,000 characters max).";
  return null;
}

export const specHash = (s: SoftwareSpec): Hex => keccak256(stringToHex(stable(s)));
/** What sellers see: hidden tests are removed (only their count is shown). */
export const publicSpec = (s: SoftwareSpec): SoftwareSpec => ({ ...s, tests: s.tests.filter((t) => !t.hidden) });
export const describe = (s: SoftwareSpec) =>
  `${s.kind === "debug" ? "Fix the bugs in" : s.kind === "api" ? "Build the API handler" : "Write"} \`${s.fn}\` in JavaScript: ${s.description.trim()} (${s.tests.length} tests, ${s.tests.filter((t) => t.hidden).length} hidden).`;
/** The function name a pasted piece of code defines, if any. */
export const fnIn = (code: string) => /function\s+([A-Za-z_$][\w$]*)|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/.exec(code)?.slice(1).find(Boolean) ?? null;

/** The JavaScript inside the first ```js block (or the whole text if there is none). */
export function codeFrom(text: string): string {
  const m = /```(?:js|javascript|ts)?\s*\n([\s\S]*?)```/.exec(text);
  return (m ? m[1] : text).trim().slice(0, MAX_CODE);
}

type QJ = Awaited<ReturnType<typeof import("quickjs-emscripten").getQuickJS>>;
let qj: Promise<QJ> | null = null;
const quickjs = () => (qj ??= import("quickjs-emscripten").then((m) => m.getQuickJS()));

/**
 * Runs a seller's code against tests in a fresh QuickJS sandbox. Nothing from the host is exposed: no fetch,
 * no require, no process, no timers. Each test gets its own 1-second budget; the whole run gets 16 MB.
 */
export async function runTests(code: string, fn: string, tests: Test[]): Promise<TestResult[]> {
  if (!IDENT.test(fn)) throw new Error("bad function name");
  const QJS = await quickjs();
  const { shouldInterruptAfterDeadline } = await import("quickjs-emscripten");
  const rt = QJS.newRuntime();
  rt.setMemoryLimit(16 * 1024 * 1024);
  rt.setMaxStackSize(512 * 1024);
  const vm = rt.newContext();
  const out: TestResult[] = [];
  try {
    rt.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 1500));
    const load = vm.evalCode(`${code.slice(0, MAX_CODE)}\n;typeof ${fn} === "function"`);
    if (load.error) {
      const e = vm.dump(load.error);
      load.error.dispose();
      return tests.map((t, i) => ({ i, hidden: !!t.hidden, pass: false, error: `code doesn't load: ${String(e?.message ?? e).slice(0, 120)}` }));
    }
    const isFn = vm.dump(load.value);
    load.value.dispose();
    if (!isFn) return tests.map((t, i) => ({ i, hidden: !!t.hidden, pass: false, error: `no function named ${fn}` }));
    tests.forEach((t, i) => {
      rt.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 1000));
      const r = vm.evalCode(`JSON.stringify(${fn}(...${JSON.stringify(t.args)}))`);
      if (r.error) {
        const e = vm.dump(r.error);
        r.error.dispose();
        out.push({ i, hidden: !!t.hidden, pass: false, error: String(e?.message ?? e).slice(0, 120) });
        return;
      }
      const raw = vm.dump(r.value) as string | undefined;
      r.value.dispose();
      let got: unknown;
      try {
        got = raw === undefined ? undefined : JSON.parse(raw);
      } catch {
        got = raw;
      }
      out.push({ i, hidden: !!t.hidden, pass: stable(got) === stable(t.expect), got: (raw ?? "undefined").slice(0, 120) });
    });
  } finally {
    vm.dispose();
    rt.dispose();
  }
  return out;
}

export const passed = (r: TestResult[]) => r.filter((x) => x.pass).length;
export const failures = (r: TestResult[], s: SoftwareSpec) =>
  r
    .filter((x) => !x.pass)
    .map((x) => (x.hidden ? `hidden test ${x.i + 1} failed` : `${s.fn}(${JSON.stringify(s.tests[x.i].args).slice(1, -1)}) should be ${stable(s.tests[x.i].expect)}, got ${x.error ?? x.got}`));

/** The deliverable: the code, ready to paste, plus what it was checked against. */
export function deliverable(s: SoftwareSpec, code: string, by: string, publicResults: TestResult[]): string {
  return [
    `# ${s.fn}: delivered code`,
    "",
    `Delivered by ${by}. ${s.description.trim()}`,
    "",
    `Passes ${passed(publicResults)} of ${publicResults.length} visible tests in the seller's own run. The delivery evaluator runs all ${s.tests.length}, hidden ones included, before anyone is paid.`,
    "",
    "## Code",
    "```js",
    code,
    "```",
  ].join("\n");
}

export const SAMPLE_SOFTWARE: SoftwareSpec = {
  fn: "slugify",
  description:
    "Turn a title into a clean web address: make it lowercase, swap every group of spaces or symbols (anything that isn't a-z or 0-9) for one hyphen, and drop hyphens at the start and end.",
  tests: [
    { args: ["Hello World"], expect: "hello-world" },
    { args: ["  Bindr: agents on Bitcoin!  "], expect: "bindr-agents-on-bitcoin" },
    { args: ["Already-a-slug"], expect: "already-a-slug" },
    { args: ["Q4 2026 -- Results & Notes"], expect: "q4-2026-results-notes" },
    { args: ["---"], expect: "" },
    { args: ["MiXeD   CaSe__and___underscores"], expect: "mixed-case-and-underscores", hidden: true },
    { args: ["100% ready?!"], expect: "100-ready", hidden: true },
  ],
};

/** Ready-made jobs a non-programmer can pick; each one is a full spec with examples and secret checks. */
export const SOFTWARE_PRESETS: { id: string; kind: SoftwareKind; title: string; blurb: string; spec: SoftwareSpec }[] = [
  { id: "slugify", kind: "generate", title: "Web-address maker", blurb: "Turns a title into a clean link, like hello-world", spec: SAMPLE_SOFTWARE },
  {
    id: "titleCase",
    kind: "generate",
    title: "Headline capitalizer",
    blurb: "Capitalizes the first letter of every word",
    spec: {
      fn: "titleCase",
      description: "Capitalize the first letter of every word and make the other letters lowercase. Words are separated by single spaces; keep the spaces as they are.",
      tests: [
        { args: ["hello world"], expect: "Hello World" },
        { args: ["the QUICK brown fox"], expect: "The Quick Brown Fox" },
        { args: ["a"], expect: "A" },
        { args: [""], expect: "" },
        { args: ["mIxEd cAsE wOrDs"], expect: "Mixed Case Words", hidden: true },
        { args: ["bitcoin is 17 years old"], expect: "Bitcoin Is 17 Years Old", hidden: true },
      ],
    },
  },
  {
    id: "countWords",
    kind: "generate",
    title: "Word counter",
    blurb: "Counts the words in a piece of text",
    spec: {
      fn: "countWords",
      description: "Count the words in a text. A word is any run of characters that aren't spaces, tabs or new lines. Empty or blank text has 0 words.",
      tests: [
        { args: ["hello world"], expect: 2 },
        { args: ["one"], expect: 1 },
        { args: [""], expect: 0 },
        { args: ["  lots   of   space  "], expect: 3 },
        { args: ["tabs\tand\nnew lines"], expect: 4, hidden: true },
        { args: ["   "], expect: 0, hidden: true },
      ],
    },
  },
  {
    id: "fixAverage",
    kind: "debug",
    title: "Average calculator (buggy)",
    blurb: "Gives wrong answers for empty lists and decimals",
    spec: {
      kind: "debug",
      fn: "average",
      description: "Return the average of a list of numbers, rounded to 2 decimals. An empty list gives 0.",
      starter: "function average(nums) {\n  let total = 0;\n  for (let i = 1; i < nums.length; i++) total += nums[i];\n  return Math.round(total / nums.length);\n}",
      tests: [
        { args: [[2, 4, 6]], expect: 4 },
        { args: [[1, 2]], expect: 1.5 },
        { args: [[]], expect: 0 },
        { args: [[10]], expect: 10 },
        { args: [[1, 2, 2]], expect: 1.67, hidden: true },
        { args: [[-3, 3, 9]], expect: 3, hidden: true },
      ],
    },
  },
  {
    id: "cartApi",
    kind: "api",
    title: "Checkout total API",
    blurb: "POST /cart/total adds up items and applies a coupon",
    spec: {
      kind: "api",
      fn: "handle",
      description:
        "An API endpoint. POST /cart/total with body {items:[{price, qty}], coupon?} returns {status:200, body:{total}}: the sum of price × qty, minus 10% if the coupon is \"SAVE10\", rounded to 2 decimals. Any other method or path returns {status:404, body:{error:\"not found\"}}. A missing items list returns {status:400, body:{error:\"items required\"}}.",
      tests: [
        { args: [{ method: "POST", path: "/cart/total", body: { items: [{ price: 5, qty: 2 }] } }], expect: { status: 200, body: { total: 10 } } },
        { args: [{ method: "POST", path: "/cart/total", body: { items: [{ price: 20, qty: 1 }], coupon: "SAVE10" } }], expect: { status: 200, body: { total: 18 } } },
        { args: [{ method: "GET", path: "/cart/total" }], expect: { status: 404, body: { error: "not found" } } },
        { args: [{ method: "POST", path: "/cart/total", body: {} }], expect: { status: 400, body: { error: "items required" } } },
        { args: [{ method: "POST", path: "/cart/total", body: { items: [{ price: 1.1, qty: 3 }], coupon: "BOGUS" } }], expect: { status: 200, body: { total: 3.3 } }, hidden: true },
        { args: [{ method: "POST", path: "/nope", body: { items: [] } }], expect: { status: 404, body: { error: "not found" } }, hidden: true },
      ],
    },
  },
];

/** How a seller without a model writes the built-in sample tasks: carefully, or the corner-cutting way. */
export const SCRIPTED: Record<string, { careful: string; careless: string }> = {
  slugify: {
    careful: "function slugify(s) {\n  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');\n}",
    careless: "function slugify(s) {\n  return s.toLowerCase().trim().split(' ').join('-');\n}",
  },
  titleCase: {
    careful: "function titleCase(s) {\n  return String(s).split(' ').map(w => w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w).join(' ');\n}",
    careless: "function titleCase(s) {\n  return s.split(' ').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');\n}",
  },
  countWords: {
    careful: "function countWords(s) {\n  const t = String(s).trim();\n  return t ? t.split(/\\s+/).length : 0;\n}",
    careless: "function countWords(s) {\n  return s.trim() ? s.trim().split(/ +/).length : 0;\n}",
  },
  average: {
    careful: "function average(nums) {\n  if (!nums.length) return 0;\n  const total = nums.reduce((a, b) => a + b, 0);\n  return Math.round((total / nums.length) * 100) / 100;\n}",
    careless: "function average(nums) {\n  let total = 0;\n  for (let i = 0; i < nums.length; i++) total += nums[i];\n  return Math.round(total / nums.length * 100) / 100;\n}",
  },
  handle: {
    careful: "function handle(req) {\n  if (req.method !== 'POST' || req.path !== '/cart/total') return { status: 404, body: { error: 'not found' } };\n  const b = req.body || {};\n  if (!Array.isArray(b.items)) return { status: 400, body: { error: 'items required' } };\n  let t = b.items.reduce((s, i) => s + i.price * i.qty, 0);\n  if (b.coupon === 'SAVE10') t *= 0.9;\n  return { status: 200, body: { total: Math.round(t * 100) / 100 } };\n}",
    careless: "function handle(req) {\n  if (req.method !== 'POST') return { status: 404, body: { error: 'not found' } };\n  if (!req.body.items) return { status: 400, body: { error: 'items required' } };\n  let t = req.body.items.reduce((s, i) => s + i.price * i.qty, 0);\n  if (req.body.coupon === 'SAVE10') t = t * 0.9;\n  return { status: 200, body: { total: t } };\n}",
  },
};
