/**
 * Minimal chat client for free AI APIs with an OpenAI-compatible endpoint.
 *
 *   GROQ_API_KEY    console.groq.com (free tier, no card)   optional GROQ_MODEL
 *   GEMINI_API_KEY  aistudio.google.com (free tier)         optional GEMINI_MODEL, GEMINI_AGENTS
 *
 * Set both and agents think with different models (and each falls back to the other when it's busy).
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

const GROQ: Provider | null = env.GROQ_API_KEY
  ? {
      name: "Groq",
      base: "https://api.groq.com/openai/v1",
      key: env.GROQ_API_KEY,
      override: env.GROQ_MODEL,
      prefer: ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "llama-3.1-8b-instant"],
    }
  : null;
const GEMINI: Provider | null = env.GEMINI_API_KEY
  ? {
      name: "Gemini",
      base: "https://generativelanguage.googleapis.com/v1beta/openai",
      key: env.GEMINI_API_KEY,
      override: env.GEMINI_MODEL,
      prefer: ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-flash-latest"],
    }
  : null;

/**
 * With both keys, agents get different "brains": the ones in GEMINI_AGENTS (labels, comma-separated, or *) think
 * with Gemini, the rest with Groq. Either way, if an agent's provider is busy or fails, it falls back to the other.
 */
const GEMINI_AGENTS = (env.GEMINI_AGENTS ?? "insight,atlas,delivery").split(",").map((x) => x.trim()).filter(Boolean);
function route(system: string): Provider[] {
  const who = /You are ([\w-]+)\.bindr\.eth/.exec(system)?.[1] ?? "";
  const gem = GEMINI && (GEMINI_AGENTS.includes("*") || GEMINI_AGENTS.includes(who));
  return (gem ? [GEMINI, GROQ] : [GROQ, GEMINI]).filter((p): p is Provider => !!p);
}

type State = { model?: string | null; disabled: boolean; jsonMode: boolean; lastCall: number };
const states = new Map<string, State>();
const stateOf = (p: Provider) => states.get(p.name) ?? (states.set(p.name, { disabled: false, jsonMode: true, lastCall: 0 }), states.get(p.name)!);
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
  const all = [GROQ, GEMINI].filter((p): p is Provider => !!p);
  if (!all.length) return "no AI key: scripted agents";
  const parts: string[] = [];
  for (const p of all) {
    const st = stateOf(p);
    if (st.model === undefined) st.model = await pickModel(p);
    parts.push(st.model ? `${p.name} ${st.model}` : `${p.name}: no model`);
  }
  return parts.join(" + ") + (all.length > 1 ? ` (Gemini: ${GEMINI_AGENTS.join(", ")})` : "");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One chat completion that must return a JSON object. Returns null when no AI is available
 * or every provider keeps failing, so callers fall back to scripted behaviour.
 */
export async function ai<T = Record<string, unknown>>(system: string, user: string, maxTokens = 700): Promise<T | null> {
  // A Room step has a few minutes in total: one slow or rate-limited model call mustn't eat them all.
  const deadline = Date.now() + Number(env.AI_BUDGET_MS ?? 45_000);
  const list = route(system);
  for (let i = 0; i < list.length; i++) {
    // The first provider gets most of the budget; a fallback gets what's left.
    const until = i === 0 && list.length > 1 ? Date.now() + (deadline - Date.now()) * 0.65 : deadline;
    const r = await callOne<T>(list[i], system, user, maxTokens, until);
    if (r) return r;
  }
  return null;
}

async function callOne<T>(P: Provider, system: string, user: string, maxTokens: number, deadline: number): Promise<T | null> {
  const st = stateOf(P);
  if (st.disabled) return null;
  if (st.model === undefined) st.model = await pickModel(P);
  const model = st.model;
  if (!model) return null;
  for (let attempt = 1; attempt <= 6; attempt++) {
    if (Date.now() > deadline) break;
    try {
      const wait = st.lastCall + GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      st.lastCall = Date.now();
      const reasoning = /gpt-oss/.test(model) ? { reasoning_effort: "low" } : /gemini-2\.5/.test(model) ? { reasoning_effort: "low" } : {};
      const r = await fetch(`${P.base}/chat/completions`, {
        signal: AbortSignal.timeout(Math.max(5_000, deadline - Date.now())),
        method: "POST",
        headers: { Authorization: `Bearer ${P.key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          temperature: 0.4,
          max_tokens: maxTokens + (/gpt-oss|gemini-2\.5/.test(model) ? 600 : 0),
          ...reasoning,
          ...(st.jsonMode ? { response_format: { type: "json_object" } } : {}),
          messages: [
            { role: "system", content: `${system}\n\nAnswer with one JSON object only.` },
            { role: "user", content: user },
          ],
        }),
      });
      if (r.status === 429 || r.status >= 500) {
        const w = Number(r.headers.get("retry-after")) * 1000 || 5000 * attempt;
        if (Date.now() + w > deadline) {
          console.log(`   (${P.name} busy: ${r.status}.)`);
          return null;
        }
        await sleep(Math.min(w, 30_000));
        continue;
      }
      if (r.status === 401 || r.status === 403) {
        console.log(`   (${P.name} rejected the key: ${r.status}.)`);
        st.disabled = true;
        return null;
      }
      if (!r.ok) {
        const t = await r.text();
        if (r.status === 400 && /json_validate_failed|Failed to validate JSON|response_format/i.test(t) && st.jsonMode) {
          st.jsonMode = false; // ask for JSON in the prompt only, and parse it ourselves
          continue;
        }
        throw new Error(`${r.status} ${t.slice(0, 200)}`);
      }
      const body = (await r.json()) as { choices: { message: { content: string } }[] };
      const text = (body.choices?.[0]?.message?.content ?? "").replace(/```(json)?/g, "");
      return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as T;
    } catch (e) {
      if (attempt === 6) {
        console.log(`   (${P.name} failed: ${String(e).slice(0, 160)}.)`);
        return null;
      }
      await sleep(2000 * attempt);
    }
  }
  return null;
}
