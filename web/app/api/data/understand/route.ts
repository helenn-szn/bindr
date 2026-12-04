import { ai } from "@/lib/engine/llm";
import { MAX_CSV, describe, numericColumns, parseCsv, understand, validate, type Query } from "@/lib/services/data";

/**
 * Turns a buyer's question about their spreadsheet into one the evaluator can check exactly.
 * Plain rules first (instant, no model); if they aren't sure, a model maps it, and the result must still pass
 * the same validation as a hand-built question. Answers { query } or { unclear: reason }.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { question?: string; csv?: string };
  const question = String(body.question ?? "").trim().slice(0, 240);
  const csv = String(body.csv ?? "").slice(0, MAX_CSV);
  if (question.length < 4) return Response.json({ unclear: "Type a question about your data." });
  const t = parseCsv(csv);
  if (t.header.length < 2) return Response.json({ unclear: "Upload a spreadsheet first." });

  const ok = (q: Omit<Query, "id"> | null) => q && validate({ name: "data.csv", csv, queries: [{ ...q, id: "q1" }] }) === null;
  const ruled = understand(question, t);
  if (ok(ruled)) return Response.json({ query: ruled, how: "rules", reads: describe({ ...ruled!, id: "q1" }) });

  const numeric = numericColumns(t);
  const r = await ai<{ op?: string; column?: string; groupBy?: string; n?: number; label?: string; unclear?: string }>(
    "You turn a question about a spreadsheet into one exact calculation. Answer with one JSON object only.",
    `Columns with numbers: ${numeric.join(", ") || "(none)"}\nOther columns: ${t.header.filter((h) => !numeric.includes(h)).join(", ")}\n` +
      `First rows:\n${csv.split(/\r?\n/).slice(0, 6).join("\n")}\n\n` +
      `Question: ${question}\n\n` +
      "Allowed calculations: sum, average, max, min (of a number column, optionally per group), count (rows, optionally per group), " +
      "top (the top n values of a label column, ranked by the total of a number column).\n" +
      'Return {"op", "column"?, "groupBy"?, "n"?, "label"?} using exact column names, or {"unclear": "why, in one short sentence"} if the question ' +
      "needs anything else (filters like 'in Lekki', dates, ratios, percentages).",
    200,
  );
  if (r && !r.unclear && r.op) {
    const q = {
      op: r.op as Query["op"],
      ...(r.column ? { column: r.column } : {}),
      ...(r.groupBy ? { groupBy: r.groupBy } : {}),
      ...(r.op === "top" ? { n: Math.min(10, Math.max(1, Number(r.n) || 3)), label: r.label } : {}),
      ask: question,
    };
    if (ok(q)) return Response.json({ query: q, how: "model", reads: describe({ ...q, id: "q1" }) });
  }
  return Response.json({
    unclear:
      r?.unclear ??
      "I can't check that one exactly yet. Ask for a total, average, biggest, smallest, count or top list, optionally for each group (like “total revenue for each store”).",
  });
}
