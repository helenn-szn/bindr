/**
 * Minimal chat client for free AI APIs with an OpenAI-compatible endpoint.
 *
 *   GROQ_API_KEY    console.groq.com (free tier, no card)   optional GROQ_MODEL
 *   GEMINI_API_KEY  aistudio.google.com (free tier)         optional GEMINI_MODEL
 *
 * With neither key (or if the API keeps failing), `ai()` returns null and the agents use
 * their scripted behaviour, so a Room always completes.
 */
import "server-only";

const env = { ...process.env } as Record<string, string | undefined>;

interface Provider {
  name: string;
  base: string;
  key: string;
  prefer: string[];
  override?: string;
}

const clean = (v?: string) => v?.trim().replace(/^["']|["']$/g, "") || undefined;
env.GROQ_API_KEY = clean(env.GROQ_API_KEY)?.replace(/^GROQ_API_KEY\s*=\s*/, "");
env.GEMINI_API_KEY = clean(env.GEMINI_API_KEY)?.replace(/^GEMINI_API_KEY\s*=\s*/, "");

const PROVIDER: Provider | null = env.GROQ_API_KEY
  ? {
      name: "Groq",
      base: "https://api.groq.com/openai/v1",
      key: env.GROQ_API_KEY,
      override: env.GROQ_MODEL,
      prefer: ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "llama-3.1-8b-instant"],
    }
  : env.GEMINI_API_KEY
    ? {
        name: "Gemini",
        base: "https://generativelanguage.googleapis.com/v1beta/openai",
        key: env.GEMINI_API_KEY,
        override: env.GEMINI_MODEL,
        prefer: ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-flash-latest"],
      }
    : null;

let model: string | null | undefined;
let disabled = false;
let jsonMode = true; // some models fail the API's JSON validation; then we parse the text ourselves
let lastCall = 0;
const GAP_MS = Number(env.AI_GAP_MS ?? 1500); // free tiers allow only a few calls per minute: pace them

/** Picks the first preferred model the account can use (models get renamed over time). */
async function pickModel(p: Provider): Promise<string | null> {
  if (p.override) return p.override;
  try {
    const r = await fetch(`${p.base}/models`, { headers: { Authorization: `Bearer ${p.key}` } });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    const ids = ((await r.json()) as { data: { id: string }[] }).data.map((m) => m.id.replace(/^models\//, ""));
    return p.prefer.find((m) => ids.includes(m)) ?? ids.find((m) => !/whisper|tts|guard|embed|vision|image/i.test(m)) ?? null;
  } catch (e) {
    console.log(`   (${p.name}: could not list models: ${String(e).slice(0, 160)})`);
    return p.prefer[0];
  }
}

export async function aiInfo(): Promise<string> {
  if (!PROVIDER) return "no AI key: scripted agents";
  if (model === undefined) model = await pickModel(PROVIDER);
  return model ? `${PROVIDER.name} ${model}` : `${PROVIDER.name}: no model available, scripted agents`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One chat completion that must return a JSON object. Returns null when no AI is available
 * or the call keeps failing, so callers fall back to scripted behaviour.
 */
export async function ai<T = Record<string, unknown>>(system: string, user: string, maxTokens = 700): Promise<T | null> {
  if (!PROVIDER || disabled) return null;
  if (model === undefined) model = await pickModel(PROVIDER);
  if (!model) return null;

  // A Room step has a few minutes in total: one slow or rate-limited model call mustn't eat them all.
  const deadline = Date.now() + Number(env.AI_BUDGET_MS ?? 45_000);
  for (let attempt = 1; attempt <= 6; attempt++) {
    if (Date.now() > deadline) break;
    try {
      const wait = lastCall + GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      lastCall = Date.now();
      const reasoning = /gpt-oss/.test(model) ? { reasoning_effort: "low" } : {};
      const r = await fetch(`${PROVIDER.base}/chat/completions`, {
        signal: AbortSignal.timeout(Math.max(5_000, deadline - Date.now())),
        method: "POST",
        headers: { Authorization: `Bearer ${PROVIDER.key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          temperature: 0.4,
          max_tokens: maxTokens + (/gpt-oss/.test(model) ? 600 : 0),
          ...reasoning,
          ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
          messages: [
            { role: "system", content: `${system}\n\nAnswer with one JSON object only.` },
            { role: "user", content: user },
          ],
        }),
      });
      if (r.status === 429 || r.status >= 500) {
        const wait = Number(r.headers.get("retry-after")) * 1000 || 5000 * attempt;
        if (Date.now() + wait > deadline) {
          console.log(`   (${PROVIDER.name} busy: ${r.status}. Using the scripted answer.)`);
          return null;
        }
        console.log(`   (${PROVIDER.name} busy: ${r.status}, retrying in ${Math.round(wait / 1000)}s)`);
        await sleep(Math.min(wait, 30_000));
        continue;
      }
      if (r.status === 401 || r.status === 403) {
        console.log(`   (${PROVIDER.name} rejected the key: ${r.status}. Using scripted agents.)`);
        disabled = true;
        return null;
      }
      if (!r.ok) {
        const t = await r.text();
        if (r.status === 400 && /json_validate_failed|Failed to validate JSON/i.test(t) && jsonMode) {
          jsonMode = false; // ask for JSON in the prompt only, and parse it ourselves
          console.log(`   (${PROVIDER.name}: switching to plain-text JSON)`);
          continue;
        }
        throw new Error(`${r.status} ${t.slice(0, 200)}`);
      }
      const body = (await r.json()) as { choices: { message: { content: string } }[] };
      const text = body.choices?.[0]?.message?.content ?? "";
      const json = text.replace(/```(json)?/g, "").slice(text.replace(/```(json)?/g, "").indexOf("{"), text.replace(/```(json)?/g, "").lastIndexOf("}") + 1);
      return JSON.parse(json) as T;
    } catch (e) {
      if (attempt === 6) {
        console.log(`   (${PROVIDER.name} failed: ${String(e).slice(0, 160)}. Using the scripted answer.)`);
        return null;
      }
      await sleep(2000 * attempt);
    }
  }
  return null;
}
