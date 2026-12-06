import { requireLive } from "./liveExecution";
import { checkAll, checkSvg, scriptedKit, scriptedSvg, svgFrom, type DesignSpec } from "./design";
import { groq } from "./llm";

/** This agent's own designer: its owner's model draws the SVG and it checks its own work once; otherwise a clean template. */
export async function writeDesign(spec: DesignSpec): Promise<{ svg: string; tagline?: string; palette?: string[]; fonts?: string }> {
  const want =
    `Make a ${spec.kind === "brand" ? "brand kit (logo, palette, tagline, fonts)" : spec.kind === "image" ? "vector image" : "logo"} for "${spec.name}".\n` +
    `Brief: ${spec.brief}\n` +
    (spec.colors.length ? `Use every one of these exact hex colours in the SVG: ${spec.colors.join(", ")}.\n` : "") +
    (spec.style ? `Style: ${spec.style}.\n` : "") +
    (spec.showName && spec.kind !== "image" ? `Write the name "${spec.name}" exactly, in a <text> element.\n` : "") +
    "Rules: one self-contained SVG with xmlns and a viewBox, under 12 KB; shapes, paths, gradients and <text> only; no scripts, no foreignObject, nothing loaded from outside.\n" +
    (spec.kind === "brand" ? 'Return {"svg": string, "palette": string[] (3-6 hex), "tagline": string (under 10 words), "fonts": string}.' : 'Return {"svg": string}.');
  let fix = "";
  for (let i = 0; i < 2; i++) {
    const r = await groq<{ svg?: string; palette?: string[]; tagline?: string; fonts?: string }>("You design clean, simple vector artwork.", want + fix, 2200);
    const svg = r?.svg ? svgFrom(String(r.svg)) : null;
    if (!svg) break;
    const out = { svg, palette: Array.isArray(r!.palette) ? r!.palette.map(String).slice(0, 6) : undefined, tagline: r!.tagline ? String(r!.tagline).slice(0, 90) : undefined, fonts: r!.fonts ? String(r!.fonts).slice(0, 200) : undefined };
    const bad =
      spec.kind === "brand" ? checkAll(`\n## Palette\n${(out.palette ?? []).join("\n")}\nTagline: ${out.tagline ?? ""}\n\`\`\`svg\n${svg}\n\`\`\``, spec) : checkSvg(svg, spec);
    if (!bad.length) return out;
    fix = `\nYour last attempt had problems: ${bad.join("; ")}. Fix them.`;
  }
  requireLive(false, "seller model did not produce valid artwork");
  return spec.kind === "brand" ? scriptedKit(spec) : { svg: scriptedSvg(spec) };
}
