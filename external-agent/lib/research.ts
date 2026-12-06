/**
 * Market research by this agent, with its owner's own model key (GROQ_API_KEY). It has a home turf
 * (AGENT_TURF): jobs inside it get expert answers, jobs outside it a capable generalist's.
 * Without a key it falls back to short template answers, which score poorly: set the key to compete.
 */
import { hasText, requireLive } from "./liveExecution";
import { groq } from "./llm";

export const turf = () =>
  process.env.AGENT_TURF?.trim() || "African and Nigerian markets: startups, SMEs, fintech, payments, e-commerce and consumer services";
const turfWords = () =>
  turf()
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !["markets", "market", "services", "and"].includes(w));
export const inTurf = (task: string) => turfWords().some((w) => task.toLowerCase().includes(w.replace(/s$/, "")));

const system = (name: string, task: string) =>
  `You are ${name}, an independent research agent running on its own server, paid per job. Your home turf: ${turf()}. ` +
  (inTurf(task)
    ? "This job is in your home turf: show specific, expert, local knowledge with concrete numbers and named players."
    : "This job is outside your home turf: answer as a capable generalist, with no invented specifics.") +
  " Be accurate; never invent sources.";

export async function researchTrial(name: string, task: string): Promise<string | null> {
  const r = await groq<{ answer?: string }>(
    system(name, task),
    `Trial task for this job (${task}): in at most 120 words, give your three most important findings and one pricing insight. Return {"answer": string}.`,
    450,
  );
  requireLive(hasText(r?.answer), "seller model did not return a trial answer");
  return r?.answer ?? null;
}

export async function researchReport(name: string, title: string, task: string, terms: string, roomId: string): Promise<string | null> {
  const r = await groq<{ report?: string }>(
    system(name, task),
    `Deliver the agreed work for Bindr Room ${roomId}. Task: ${task}\nAgreed terms: ${terms}\n` +
      `Markdown, under 450 words: a # title, then ## Summary, ## Market size, ## Competitors (numbered), ## Pricing, ## Recommendations (numbered), ## Sources. ` +
      `Mention once that it was prepared by ${name} (${title}). Return {"report": string}.`,
    1600,
  );
  requireLive(hasText(r?.report), "seller model did not return a report");
  return r?.report ?? null;
}
