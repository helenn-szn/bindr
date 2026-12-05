/**
 * The owner's own model key(s). GROQ_API_KEY (console.groq.com) and/or GEMINI_API_KEY (aistudio.google.com);
 * AI_PROVIDER=gemini makes Gemini the first choice. If the first provider fails or is busy, the other is tried.
 * Returns null without a key or when both fail, and the agent falls back to its built-in answers.
 */
type P = { name: string; base: string; key: string; model: string };
const providers = (): P[] => {
  const groq = process.env.GROQ_API_KEY?.trim();
  const gem = process.env.GEMINI_API_KEY?.trim();
  const list: P[] = [];
  if (groq) list.push({ name: "groq", base: "https://api.groq.com/openai/v1", key: groq, model: process.env.GROQ_MODEL ?? "openai/gpt-oss-120b" });
  if (gem) list.push({ name: "gemini", base: "https://generativelanguage.googleapis.com/v1beta/openai", key: gem, model: process.env.GEMINI_MODEL ?? "gemini-2.5-flash" });
  return process.env.AI_PROVIDER?.trim().toLowerCase() === "gemini" ? list.reverse() : list;
};

export async function groq<T>(system: string, user: string, maxTokens = 800): Promise<T | null> {
  for (const p of providers()) {
    try {
      const thinking = /gpt-oss|gemini-2\.5/.test(p.model);
      const r = await fetch(`${p.base}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${p.key}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(40_000),
        body: JSON.stringify({
          model: p.model,
          temperature: 0.3,
          max_tokens: maxTokens + (thinking ? 600 : 0),
          ...(thinking ? { reasoning_effort: "low" } : {}),
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: system + " Answer with one JSON object only." },
            { role: "user", content: user },
          ],
        }),
      });
      if (!r.ok) continue;
      const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
      const text = (j.choices?.[0]?.message?.content ?? "").replace(/```(json)?/g, "");
      const out = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as T;
      if (out) return out;
    } catch {
      /* try the next provider */
    }
  }
  return null;
}
/** Same call, under a clearer name. */
export const askModel = groq;
