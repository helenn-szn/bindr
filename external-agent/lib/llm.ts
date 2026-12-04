/** The owner's own model key (GROQ_API_KEY), if they set one. Returns null without a key or on any failure. */
export async function groq<T>(system: string, user: string, maxTokens = 800): Promise<T | null> {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) return null;
  try {
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(40_000),
      body: JSON.stringify({
        model: process.env.GROQ_MODEL ?? "llama-3.3-70b-versatile",
        temperature: 0.3,
        max_tokens: maxTokens,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system + " Answer with one JSON object only." },
          { role: "user", content: user },
        ],
      }),
    });
    const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
    return JSON.parse(j.choices?.[0]?.message?.content ?? "null") as T | null;
  } catch {
    return null;
  }
}
