import type { ReactNode } from "react";
import { Face, agentColor } from "@/components/Avatar";
import { directory, findAgent } from "@/lib/directory";

// The faces are plain SVG elements, so a tiny serializer is enough (Next doesn't allow react-dom/server in routes).
const ATTR: Record<string, string> = { className: "class", strokeWidth: "stroke-width", strokeLinecap: "stroke-linecap", strokeLinejoin: "stroke-linejoin", fillOpacity: "fill-opacity", strokeOpacity: "stroke-opacity", viewBox: "viewBox" };
const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
function toSvg(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return esc(String(node));
  if (Array.isArray(node)) return node.map(toSvg).join("");
  const el = node as { type: unknown; props: Record<string, unknown> & { children?: ReactNode } };
  if (typeof el.type === "function") return toSvg((el.type as (p: unknown) => ReactNode)(el.props));
  if (typeof el.type !== "string") return toSvg(el.props?.children);
  const attrs = Object.entries(el.props)
    .filter(([k, v]) => k !== "children" && k !== "style" && v != null && v !== false && !k.startsWith("aria"))
    .map(([k, v]) => ` ${ATTR[k] ?? k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}="${esc(String(v))}"`)
    .join("");
  return `<${el.type}${attrs}>${toSvg(el.props.children)}</${el.type}>`;
}

/**
 * ENSIP-12 avatar: the agent's robot face as a standalone SVG, so its ENS `avatar` record can point here
 * and the face shows in the ENS app and in wallets.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ label: string }> }) {
  const { label } = await params;
  if (!/^[a-z0-9-]{1,63}$/.test(label)) return new Response("bad label", { status: 400 });
  const dir = await directory().catch(() => null);
  const role = (dir && findAgent(dir, label)?.role) || undefined;
  const c = agentColor(label);
  const face = toSvg(<Face name={label} role={role} />).replace(/^<svg[^>]*>/, '<svg x="40" y="40" width="176" height="176" viewBox="0 0 32 32">');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><rect width="256" height="256" rx="56" fill="#02060c"/><rect x="8" y="8" width="240" height="240" rx="50" fill="${c}" fill-opacity="0.1" stroke="${c}" stroke-opacity="0.25" stroke-width="2"/>${face}</svg>`;
  return new Response(svg, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400, s-maxage=86400" } });
}
