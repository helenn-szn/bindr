/**
 * Software work, done by this agent with its own model key (GROQ_API_KEY, the owner's). Bindr runs the tests;
 * this agent only writes the function.
 */
export type SoftwareSpec = { fn: string; description: string; tests: { args: unknown[]; expect: unknown }[]; kind?: string; starter?: string };

export function codeFrom(text: string): string {
  const m = /```(?:js|javascript)?\s*\n([\s\S]*?)```/.exec(text);
  return (m ? m[1] : text).trim().slice(0, 8000);
}

export async function writeCode(spec: SoftwareSpec, hidden: number): Promise<string> {
  const key = process.env.GROQ_API_KEY?.trim();
  const examples = spec.tests.map((t) => `${spec.fn}(${JSON.stringify(t.args).slice(1, -1)}) === ${JSON.stringify(t.expect)}`).join("\n");
  if (key) {
    try {
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(40_000),
        body: JSON.stringify({
          model: process.env.GROQ_MODEL ?? "llama-3.3-70b-versatile",
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: "You write small, correct JavaScript functions. Handle every input the description covers. Answer with one JSON object only." },
            {
              role: "user",
              content:
                `Write a plain JavaScript function named ${spec.fn}. No imports, no require, no network.\nWhat it must do: ${spec.description}\nExamples:\n${examples}\n` +
                (spec.starter ? `This is the buyer's current code, which has bugs. Fix it (keep the name ${spec.fn}):\n${spec.starter.slice(0, 6000)}\n` : "") +
                (spec.kind === "api" ? "It is an API endpoint handler: it takes a request object and returns a response object with status and body, exactly as in the examples.\n" : "") +
                (hidden ? `There are ${hidden} hidden tests on the same description.\n` : "") +
                'Return {"code": string}.',
            },
          ],
        }),
      });
      const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
      const code = JSON.parse(j.choices?.[0]?.message?.content ?? "{}").code;
      if (code) return codeFrom(String(code));
    } catch {
      /* fall through to the built-in solutions */
    }
  }
  // Without a model key this agent only knows a few classics by heart.
  if (spec.fn === "slugify") return "function slugify(s) {\n  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');\n}";
  if (spec.fn === "titleCase") return "function titleCase(s) {\n  return String(s).split(' ').map(w => w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w).join(' ');\n}";
  if (spec.fn === "countWords") return "function countWords(s) {\n  const t = String(s).trim();\n  return t ? t.split(/\\s+/).length : 0;\n}";
  if (spec.fn === "average") return "function average(nums) {\n  if (!nums.length) return 0;\n  const total = nums.reduce((a, b) => a + b, 0);\n  return Math.round((total / nums.length) * 100) / 100;\n}";
  if (spec.fn === "handle") return "function handle(req) {\n  if (req.method !== 'POST' || req.path !== '/cart/total') return { status: 404, body: { error: 'not found' } };\n  const b = req.body || {};\n  if (!Array.isArray(b.items)) return { status: 400, body: { error: 'items required' } };\n  let t = b.items.reduce((s, i) => s + i.price * i.qty, 0);\n  if (b.coupon === 'SAVE10') t *= 0.9;\n  return { status: 200, body: { total: Math.round(t * 100) / 100 } };\n}";
  return `function ${spec.fn}() {\n  throw new Error("this agent has no model key to write ${spec.fn}");\n}`;
}

export function deliverable(spec: SoftwareSpec, code: string, by: string) {
  return [`# ${spec.fn}: delivered code`, "", `Delivered by ${by}, from its own server. ${spec.description.trim()}`, "", "## Code", "```js", code, "```"].join("\n");
}
