/** Education and recruitment work, done by this agent with its owner's model key (GROQ_API_KEY) or built-in fallbacks. */
import { check as checkEdu, format, scripted, type EduSpec } from "./education";
import { check as checkShortlist, deliverable, publicSpec, ruleText, scriptedPicks, type RecruitSpec } from "./recruit";
import { hasText, requireLive } from "./liveExecution";
import { groq } from "./llm";
import { inTurf, turf } from "./research";

/** This agent's home turf, so its education work is expert where it should be. */
const expert = (topic: string) => ` Your home turf: ${turf()}. ${inTurf(topic) ? "This topic is in it: be specific and expert." : "This topic is outside it: stay general and careful."}`;

export async function eduPreview(s: EduSpec, name: string): Promise<string> {
  const r = await groq<{ answer?: string }>(
    "You write accurate education research and teaching materials." + expert(s.topic),
    `Job: ${s.kind === "summary" ? "a research summary" : "a lesson plan with study materials"} on "${s.topic}" for ${s.level}. ${s.notes ?? ""}\n` +
      `In at most 140 words give ${s.kind === "summary" ? "your 3-5 key findings with one real source each" : "your learning objectives and a timed outline"}. Return {"answer": string}.`,
    450,
  );
  requireLive(hasText(r?.answer), "seller model did not return an education trial");
  return r?.answer ?? scripted(s, name).split("\n").slice(0, 12).join("\n");
}

export async function eduReport(s: EduSpec, name: string, terms: string): Promise<string> {
  let fix = "";
  for (let i = 0; i < 2; i++) {
    const r = await groq<{ report?: string }>(
      "You write accurate education research and teaching materials. Cite only real, well-known sources." + expert(s.topic),
      `Write ${s.kind === "summary" ? "a research summary" : "a lesson plan with study materials"} on "${s.topic}" for ${s.level}. ${s.notes ?? ""}\nAgreed terms: ${terms}\nFormat: ${format(s)}\nStart with a # title. Return {"report": string}.${fix}`,
      2200,
    );
    if (!r?.report) break;
    const bad = checkEdu(r.report, s);
    if (!bad.length) return r.report;
    fix = `\nYour last draft had problems: ${bad.join("; ")}. Fix them.`;
  }
  requireLive(false, "seller model did not produce a valid education report");
  return scripted(s, name);
}

/** Bindr only ever sends this agent the anonymised list (ids, no names). */
export async function shortlist(s: RecruitSpec, name: string): Promise<string> {
  const pub = publicSpec(s);
  const r = await groq<{ shortlist?: { id: string; why: string }[] }>(
    "You screen candidates fairly. Use only job-related evidence. Never mention or infer age, gender, religion, ethnicity, nationality, marital status or disability.",
    `Role: ${s.role}\n${s.description}\nMust-haves (all required): ${s.mustHaves.map(ruleText).join("; ") || "none"}\nNice to have: ${s.niceToHaves.join(", ") || "none"}\n` +
      `Shortlist exactly ${s.shortlist} (fewer only if fewer qualify), best first.\nCandidates:\n${pub.csv}\nReturn {"shortlist": [{"id": "C1", "why": "one sentence"}]}.`,
    900,
  );
  if (Array.isArray(r?.shortlist)) {
    const doc = deliverable(s, r!.shortlist.map((x) => ({ id: String(x.id), why: String(x.why ?? "").slice(0, 240) })), name);
    if (!checkShortlist(doc, s).length) return doc;
  }
  requireLive(false, "seller model did not produce a valid shortlist");
  return deliverable(s, scriptedPicks(s), name);
}
