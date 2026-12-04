/**
 * Creative & design, a Bindr service whose work is vector artwork (SVG): logos, images and brand kits.
 *
 * The buyer writes a brief (name, what it's for, colours, style). Sellers deliver SVG. Before anyone is paid,
 * the delivery evaluator runs fixed checks that need no taste: the file is a well-formed, self-contained SVG
 * (no scripts, no outside links, under 40 KB), it uses every colour the buyer asked for, it shows the name when
 * the buyer asked for that, and a brand kit has a palette and a tagline. A model then judges fit to the brief.
 * The artwork is shown as an image (an <img> never runs anything inside an SVG) and downloads as .svg or .png.
 */
import { keccak256, stringToHex, type Hex } from "viem";

export const DESIGN_SERVICE = "design";
export const MAX_SVG = 40_000;

export type DesignKind = "logo" | "image" | "brand";
export type DesignSpec = { kind: DesignKind; name: string; brief: string; colors: string[]; showName: boolean; style?: string };

export const KIND_LABEL: Record<DesignKind, string> = { logo: "Logo", image: "Image", brand: "Brand kit" };
const HEX = /^#[0-9a-f]{6}$/i;

export function validate(s: DesignSpec): string | null {
  if (!["logo", "image", "brand"].includes(s.kind)) return "Pick a logo, an image or a brand kit.";
  if (!s.name || s.name.trim().length < 1 || s.name.length > 40) return s.kind === "image" ? "Give the image a title (up to 40 characters)." : "Add the brand or business name (up to 40 characters).";
  if (!s.brief || s.brief.trim().length < 12) return "Describe what you want in a sentence or two.";
  if (s.brief.length > 600) return "Keep the description under 600 characters.";
  if (!Array.isArray(s.colors) || s.colors.length > 5 || s.colors.some((c) => !HEX.test(c))) return "Pick up to 5 colours.";
  if (s.style && s.style.length > 80) return "Keep the style short.";
  return null;
}

export const clean = (s: DesignSpec): DesignSpec => ({
  kind: s.kind,
  name: String(s.name ?? "").trim().slice(0, 40),
  brief: String(s.brief ?? "").trim().slice(0, 600),
  colors: (Array.isArray(s.colors) ? s.colors : []).map((c) => String(c).toLowerCase()).filter((c) => HEX.test(c)).slice(0, 5),
  showName: s.kind === "image" ? false : s.showName !== false,
  style: s.style ? String(s.style).slice(0, 80) : undefined,
});

export const specHash = (s: DesignSpec): Hex => keccak256(stringToHex(JSON.stringify(clean(s))));
export const describe = (s: DesignSpec) =>
  `${KIND_LABEL[s.kind]} for "${s.name}": ${s.brief.trim()}` +
  (s.colors.length ? ` Colours: ${s.colors.join(", ")}.` : "") +
  (s.style ? ` Style: ${s.style}.` : "") +
  (s.showName && s.kind !== "image" ? " Must show the name." : "") +
  " Deliver as SVG.";

/** The first SVG in a text: a ```svg block, or a bare <svg>…</svg>. */
export function svgFrom(text: string): string | null {
  const m = /```(?:svg|xml|html)?\s*\n([\s\S]*?)```/.exec(text);
  const body = m && m[1].includes("<svg") ? m[1] : text;
  const s = /<svg[\s\S]*<\/svg>/i.exec(body);
  return s ? s[0].trim() : null;
}

/** Text inside <text>/<tspan> elements, entities decoded, for the "shows the name" check. */
const textOf = (svg: string) =>
  [...svg.matchAll(/<(?:text|tspan)\b[^>]*>([^<]*)/gi)]
    .map((m) => m[1])
    .join(" ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");

/** Rough well-formedness: every opened element is closed in order. */
function balanced(svg: string): boolean {
  const stack: string[] = [];
  const body = svg.replace(/<!--[\s\S]*?-->/g, "").replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  for (const m of body.matchAll(/<(\/?)([A-Za-z][\w:.-]*)\b[^>]*?(\/?)>/g)) {
    const [, close, name, self] = m;
    if (self) continue;
    if (close) {
      if (stack.pop() !== name) return false;
    } else stack.push(name);
  }
  return stack.length === 0;
}

/** Checks that need no taste. Each failure is a short sentence; an empty list means the artwork passes. */
export function checkSvg(svg: string | null, s: DesignSpec): string[] {
  if (!svg) return ["no SVG artwork found"];
  const bad: string[] = [];
  if (svg.length > MAX_SVG) bad.push(`file is ${Math.round(svg.length / 1000)} KB (limit 40 KB)`);
  if (!balanced(svg)) bad.push("the SVG isn't well-formed");
  if (/<script\b|<foreignObject\b|\son\w+\s*=|javascript:/i.test(svg)) bad.push("contains scripts or embedded HTML");
  if (/(?:href|src)\s*=\s*["']\s*(?:https?:)?\/\//i.test(svg) || /url\(\s*["']?\s*(?:https?:)?\/\//i.test(svg) || /@import/i.test(svg)) bad.push("loads something from outside the file");
  if (!/\sviewBox\s*=/i.test(svg)) bad.push("has no viewBox, so it won't scale");
  const lower = svg.toLowerCase();
  const short = (c: string) => `#${c[1]}${c[3]}${c[5]}`;
  const missing = s.colors.filter((c) => !lower.includes(c) && !(c[1] === c[2] && c[3] === c[4] && c[5] === c[6] && lower.includes(short(c))));
  if (missing.length) bad.push(`doesn't use ${missing.join(", ")}`);
  if (s.showName && s.kind !== "image" && !textOf(svg).toLowerCase().replace(/\s+/g, " ").includes(s.name.toLowerCase().replace(/\s+/g, " "))) bad.push(`doesn't show the name "${s.name}"`);
  return bad;
}

/** A brand kit also needs a palette of at least 3 colours and a tagline. */
export function checkKit(text: string): string[] {
  const bad: string[] = [];
  const pal = /palette[^\n]*\n?([\s\S]{0,400})/i.exec(text)?.[1] ?? "";
  if ((pal.match(/#[0-9a-f]{6}\b/gi) ?? []).length < 3) bad.push("palette has fewer than 3 colours");
  if (!/tagline\s*[:\-–]\s*\S+/i.test(text) && !/##\s*tagline\s*\n+\s*\S+/i.test(text)) bad.push("no tagline");
  return bad;
}

export const checkAll = (text: string, s: DesignSpec) => [...checkSvg(svgFrom(text), s), ...(s.kind === "brand" ? checkKit(text) : [])];

/** The deliverable: the artwork plus, for a brand kit, palette, tagline and type. */
export function deliverable(s: DesignSpec, art: { svg: string; tagline?: string; palette?: string[]; fonts?: string; notes?: string }, by: string): string {
  const lines = [`# ${s.name}: ${KIND_LABEL[s.kind].toLowerCase()}`, "", `Delivered by ${by}. ${s.brief}`, ""];
  if (art.notes) lines.push(art.notes, "");
  lines.push(s.kind === "brand" ? "## Logo" : "## Artwork", "```svg", art.svg, "```");
  if (s.kind === "brand") {
    lines.push("", "## Palette", ...(art.palette ?? []).map((c) => `- ${c}`), "", `## Tagline`, "", `Tagline: ${art.tagline ?? ""}`);
    if (art.fonts) lines.push("", "## Type", "", art.fonts);
  }
  return lines.join("\n");
}

// ——— A scripted designer, used when no model is available (and by careless sellers' habits) ———
const xmlEsc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function hash(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
export function tint(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(f > 0 ? v + (255 - v) * f : v * (1 + f)));
  return `#${ch.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("")}`;
}

/** A clean, simple SVG from the brief. `careless` reuses a stock template: stock colours, initials only. */
export function scriptedSvg(s: DesignSpec, careless = false): string {
  const h = hash(s.name + s.brief);
  const c1 = careless ? "#3b82f6" : (s.colors[0] ?? ["#0f766e", "#7c3aed", "#ea580c", "#2563eb"][h % 4]);
  const c2 = careless ? "#111827" : (s.colors[1] ?? "#0f172a");
  const c3 = careless ? "#93c5fd" : (s.colors[2] ?? tint(c1, 0.55));
  const rest = careless ? [] : s.colors.slice(3);
  const initials = s.name.split(/\s+/).map((w) => w[0] ?? "").join("").slice(0, 2).toUpperCase() || "B";
  if (s.kind === "image") {
    const sun = 80 + (h % 260);
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320" width="480" height="320">`,
      `<title>${xmlEsc(s.name)}</title>`,
      `<rect width="480" height="320" fill="${c3}"/>`,
      `<circle cx="${sun}" cy="96" r="44" fill="${c1}"/>`,
      `<path d="M0 230 Q120 160 240 220 T480 200 V320 H0Z" fill="${c2}" opacity="0.85"/>`,
      `<path d="M0 270 Q140 220 280 262 T480 250 V320 H0Z" fill="${c1}"/>`,
      ...rest.map((c, i) => `<circle cx="${400 - i * 40}" cy="${60 + i * 18}" r="${10 - i * 2}" fill="${c}"/>`),
      `</svg>`,
    ].join("\n");
  }
  const shape = h % 3 === 0 ? `<rect x="24" y="24" width="112" height="112" rx="28" fill="${c1}"/>` : h % 3 === 1 ? `<circle cx="80" cy="80" r="56" fill="${c1}"/>` : `<path d="M80 22 L136 80 L80 138 L24 80Z" fill="${c1}"/>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 160" width="480" height="160">`,
    `<title>${xmlEsc(s.name)}</title>`,
    shape,
    `<circle cx="112" cy="48" r="12" fill="${c3}"/>`,
    `<text x="80" y="96" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="44" font-weight="700" fill="#ffffff">${xmlEsc(initials)}</text>`,
    careless ? "" : `<text x="160" y="94" font-family="Helvetica, Arial, sans-serif" font-size="${s.name.length > 16 ? 26 : 36}" font-weight="700" fill="${c2}">${xmlEsc(s.name)}</text>`,
    ...rest.map((c, i) => `<rect x="${160 + i * 26}" y="112" width="20" height="6" rx="3" fill="${c}"/>`),
    `</svg>`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function scriptedKit(s: DesignSpec, careless = false) {
  const base = s.colors.length ? s.colors : ["#2563eb"];
  const palette = careless ? ["#3b82f6", "#111827"] : [...base, ...[tint(base[0], 0.6), tint(base[0], -0.45), "#f8fafc"].filter((c) => !base.includes(c))].slice(0, Math.max(3, base.length + 2));
  const first = s.brief.split(/[.!?]/)[0].trim();
  return {
    svg: scriptedSvg(s, careless),
    palette,
    tagline: careless ? "" : `${s.name}: ${first.length > 60 ? first.slice(0, 57) + "…" : first}`,
    fonts: careless ? undefined : "Headings: a bold geometric sans (e.g. Inter Bold). Body: the same family, regular weight.",
  };
}

// ——— Small helpers the form uses ———
export const SAMPLE_DESIGN: DesignSpec = {
  kind: "logo",
  name: "Lagos Bean Co.",
  brief: "A logo for a small coffee roaster in Lagos. Warm, friendly and simple enough to print on a cup.",
  colors: ["#6f4e37", "#f2a541"],
  showName: true,
  style: "flat, rounded",
};
export const SAMPLE_IMAGE: DesignSpec = {
  kind: "image",
  name: "Lagos at sunset",
  brief: "A calm sunset over the Lagos lagoon with low hills and a big warm sun. Simple shapes, no text.",
  colors: ["#f2a541", "#1d3557"],
  showName: false,
  style: "flat",
};
